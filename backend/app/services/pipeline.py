import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from types import TracebackType
from typing import Protocol, Self
from uuid import uuid4

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import TemplateSpec, get_template_spec
from app.mcp_server.client import GitHubMCPClient
from app.mcp_server.github_api import CommitSummary, RepoTreePayload, parse_github_url
from app.schemas.project import GenerateProjectResponse, SecurityReport, TemplateType
from app.schemas.projects import JobStep
from app.services.llm import LLMOrchestrator
from app.services.rag import RAGEngine, RetrievedChunk
from app.services.security import SecurityFilter
from app.services.stt import STTService

logger = logging.getLogger(__name__)


class GitHubMCPClientProtocol(Protocol):
    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None: ...

    async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload: ...

    async def get_recent_commits(
        self,
        owner: str,
        repo: str,
        limit: int = 10,
    ) -> list[CommitSummary]: ...

    async def get_file_contents(
        self,
        owner: str,
        repo: str,
        paths: list[str],
        ref: str = "",
    ) -> dict[str, str]: ...


@dataclass(frozen=True)
class _ExtractedRepo:
    safe_files: dict[str, str]
    blocked_sensitive_files: list[str]
    repo_summary: str


def _prioritize_app_error(errors: Sequence[AppError]) -> AppError:
    for err in errors:
        if err.error_code == ErrorCode.RATE_LIMIT_EXCEEDED:
            return err
    for err in errors:
        if 400 <= err.status_code < 500:
            return err
    return errors[0]


def _find_gitignore_path(repo_paths: Sequence[str]) -> str | None:
    for path in repo_paths:
        normalized = PurePosixPath(path.strip().replace("\\", "/").lstrip("/")).as_posix()
        if normalized == ".gitignore":
            return path
    return None


def _build_repo_summary(
    tree: RepoTreePayload,
    commits: Sequence[CommitSummary],
    safe_paths: Sequence[str],
) -> str:
    topics_text = ", ".join(tree.topics) if tree.topics else "None"
    files_text = ", ".join(sorted(safe_paths)) if safe_paths else "None"
    commit_lines: list[str] = []
    for commit in commits[:10]:
        headline = commit.message.splitlines()[0].strip() if commit.message else ""
        short_sha = commit.sha[:7] if commit.sha else "unknown"
        author = commit.author or "unknown"
        date = commit.date or "unknown"
        commit_lines.append(f"- {short_sha}: {headline} ({author}, {date})")
    commits_text = "\n".join(commit_lines) if commit_lines else "- None"
    return (
        f"Repository: {tree.owner}/{tree.repo}\n"
        f"Default Branch: {tree.default_branch}\n"
        f"Primary Language: {tree.language or 'Unknown'}\n"
        f"Description: {tree.description or 'No description provided.'}\n"
        f"Topics: {topics_text}\n"
        f"Scanned Safe Files ({len(safe_paths)}): {files_text}\n"
        f"Recent Commits:\n{commits_text}"
    )


def _build_business_context(audio_transcript: str, text_notes: str) -> str:
    parts: list[str] = []
    if audio_transcript:
        parts.append(f"Audio Transcript:\n{audio_transcript}")
    if text_notes:
        parts.append(f"Text Notes:\n{text_notes}")
    return "\n\n".join(parts)


class ProjectPipeline:
    _settings: Settings
    _security: SecurityFilter
    _stt: STTService
    _rag: RAGEngine | None
    _rag_lock: asyncio.Lock
    _llm: LLMOrchestrator
    _mcp_client_factory: Callable[[str], GitHubMCPClientProtocol]

    def __init__(
        self,
        settings: Settings,
        security_filter: SecurityFilter | None = None,
        stt_service: STTService | None = None,
        rag_engine: RAGEngine | None = None,
        llm_orchestrator: LLMOrchestrator | None = None,
        mcp_client_factory: Callable[[str], GitHubMCPClientProtocol] | None = None,
    ) -> None:
        self._settings = settings
        self._security = security_filter if security_filter is not None else SecurityFilter()
        self._stt = stt_service if stt_service is not None else STTService(settings=settings)
        self._rag = rag_engine
        self._rag_lock = asyncio.Lock()
        self._llm = llm_orchestrator if llm_orchestrator is not None else LLMOrchestrator(settings)
        self._mcp_client_factory = (
            mcp_client_factory
            if mcp_client_factory is not None
            else lambda token: GitHubMCPClient(github_token=token)
        )

    async def _get_rag(self) -> RAGEngine:
        if self._rag is None:
            async with self._rag_lock:
                if self._rag is None:
                    self._rag = await asyncio.to_thread(RAGEngine, self._settings)
        return self._rag

    async def _extract_repo_context(
        self,
        owner: str,
        repo: str,
        allowed_folders: list[str],
    ) -> _ExtractedRepo:
        async with self._mcp_client_factory(self._settings.github_token) as mcp_client:
            try:
                async with asyncio.TaskGroup() as mcp_group:
                    tree_task = mcp_group.create_task(mcp_client.get_repo_tree(owner, repo))
                    commits_task = mcp_group.create_task(mcp_client.get_recent_commits(owner, repo))
            except* AppError as eg:
                raise _prioritize_app_error(eg.exceptions) from None

            tree = tree_task.result()
            commits = commits_task.result()

            repo_paths: list[str] = []
            file_sizes: dict[str, int] = {}
            for entry in tree.files:
                raw_path = entry.get("path")
                if not isinstance(raw_path, str) or not raw_path:
                    continue
                repo_paths.append(raw_path)
                raw_size = entry.get("size")
                if isinstance(raw_size, int):
                    file_sizes[raw_path] = raw_size

            gitignore_content: str | None = None
            gitignore_path = _find_gitignore_path(repo_paths)
            if gitignore_path is not None:
                gitignore_map = await mcp_client.get_file_contents(
                    owner,
                    repo,
                    [gitignore_path],
                    ref=tree.default_branch,
                )
                gitignore_content = gitignore_map.get(gitignore_path)

            path_result = self._security.filter_paths(
                repo_paths=repo_paths,
                gitignore_content=gitignore_content,
                allowed_folders=allowed_folders,
                file_sizes=file_sizes,
            )

            raw_files: dict[str, str] = {}
            if path_result.allowed_paths:
                raw_files = await mcp_client.get_file_contents(
                    owner,
                    repo,
                    path_result.allowed_paths,
                    ref=tree.default_branch,
                )

        sanitize_result = self._security.sanitize_files(raw_files)
        blocked_sensitive_files = sorted(
            set(path_result.blocked_sensitive_files) | set(sanitize_result.newly_blocked_files)
        )
        repo_summary = _build_repo_summary(
            tree=tree,
            commits=commits,
            safe_paths=list(sanitize_result.safe_files.keys()),
        )
        return _ExtractedRepo(
            safe_files=sanitize_result.safe_files,
            blocked_sensitive_files=blocked_sensitive_files,
            repo_summary=repo_summary,
        )

    def _retrieve_chunks(
        self,
        rag: RAGEngine,
        job_id: str,
        spec: TemplateSpec,
        repo_summary: str,
        business_context: str,
    ) -> tuple[list[RetrievedChunk], dict[str, list[RetrievedChunk]]]:
        readme_query = (
            f"architecture tech stack setup environment endpoints dependencies {repo_summary[:400]}"
        ).strip()
        readme_chunks = rag.query(job_id, readme_query, top_k=12)
        section_chunks: dict[str, list[RetrievedChunk]] = {}
        context_hint = business_context[:300]
        for section in spec.sections:
            section_query = f"{section.title} {section.guidance} {context_hint}".strip()
            section_chunks[section.section_id] = rag.query(job_id, section_query, top_k=6)
        return readme_chunks, section_chunks

    async def generate(
        self,
        repo_url: str,
        template_type: TemplateType,
        audio_filename: str | None = None,
        audio_bytes: bytes | None = None,
        text_notes: str | None = None,
        allowed_folders: str | None = None,
        progress_callback: Callable[[JobStep, int], None] | None = None,
    ) -> GenerateProjectResponse:
        def report(step: JobStep, progress: int) -> None:
            if progress_callback is not None:
                progress_callback(step, progress)

        coords = parse_github_url(repo_url)
        has_audio = bool(audio_bytes)
        cleaned_notes = text_notes.strip() if text_notes else ""
        if not has_audio and not cleaned_notes:
            raise AppError(
                400,
                ErrorCode.MISSING_CONTEXT,
                "Minimal satu sumber konteks (file audio atau catatan teks) harus diisi.",
            )

        job_id = f"job_{uuid4().hex[:8]}"
        parsed_folders = self._security.parse_allowed_folders(allowed_folders)
        spec = get_template_spec(template_type)

        report(JobStep.SCANNING, 5)
        if has_audio:
            report(JobStep.TRANSCRIBING, 10)
        try:
            async with asyncio.TaskGroup() as task_group:
                repo_task = task_group.create_task(
                    self._extract_repo_context(
                        owner=coords.owner,
                        repo=coords.repo,
                        allowed_folders=parsed_folders,
                    )
                )
                stt_task = (
                    task_group.create_task(
                        self._stt.transcribe(audio_filename or "audio", audio_bytes or b"")
                    )
                    if has_audio
                    else None
                )
        except* AppError as eg:
            raise _prioritize_app_error(eg.exceptions) from None

        extracted_repo = repo_task.result()
        audio_transcript = stt_task.result() if stt_task is not None else ""
        business_context = _build_business_context(audio_transcript, cleaned_notes)
        rag = await self._get_rag()
        report(JobStep.FILTERING, 30)

        try:
            report(JobStep.EMBEDDING, 45)
            await asyncio.to_thread(
                rag.index_project,
                job_id,
                extracted_repo.safe_files,
                extracted_repo.repo_summary,
                business_context,
            )
            report(JobStep.RETRIEVING, 60)
            readme_chunks, section_chunks = await asyncio.to_thread(
                self._retrieve_chunks,
                rag,
                job_id,
                spec,
                extracted_repo.repo_summary,
                business_context,
            )
            report(JobStep.GENERATING_README, 70)
            report(JobStep.GENERATING_SECTIONS, 80)
            outputs, overall_confidence, autonomy_mode = await self._llm.generate_outputs(
                template_type=template_type,
                repo_summary=extracted_repo.repo_summary,
                business_context=business_context,
                readme_chunks=readme_chunks,
                section_chunks=section_chunks,
            )
            report(JobStep.VERIFYING, 90)
        finally:
            try:
                await asyncio.to_thread(rag.cleanup_collection, job_id)
            except Exception:
                logger.warning("Failed to cleanup collection for job_id=%s", job_id, exc_info=True)

        report(JobStep.PERSISTING, 97)
        return GenerateProjectResponse(
            job_id=job_id,
            status="COMPLETED",
            overall_confidence=overall_confidence,
            autonomy_mode=autonomy_mode,
            security_report=SecurityReport(
                scanned_files_count=len(extracted_repo.safe_files),
                blocked_sensitive_files=extracted_repo.blocked_sensitive_files,
                safe_files=sorted(extracted_repo.safe_files.keys()),
            ),
            audio_transcript=audio_transcript,
            outputs=outputs,
        )
