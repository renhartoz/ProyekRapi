import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from types import TracebackType
from typing import Protocol, Self
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import TemplateSpec, get_template_spec
from app.mcp_server.client import GitHubMCPClient
from app.mcp_server.github_api import CommitSummary, RepoTreePayload, parse_github_url
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ProjectMetrics, metrics_to_markdown
from app.schemas.project import GenerateProjectResponse, SecurityReport, TemplateType
from app.schemas.projects import JobStep
from app.services.artifacts import aggregate_autonomy_mode, apply_section_validation
from app.services.fact_pack import build_repo_facts, facts_to_markdown
from app.services.llm import LLMOrchestrator
from app.services.rag import RetrievedChunk
from app.services.security import SecurityFilter
from app.services.stt import STTService
from app.services.vector_store import VectorStore, build_vector_store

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
    facts: RepoFacts


_MAX_PENDING_FACTS: int = 32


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
    _vector_store: VectorStore | None
    _vector_store_lock: asyncio.Lock
    _session_factory: async_sessionmaker[AsyncSession] | None
    _llm: LLMOrchestrator
    _mcp_client_factory: Callable[[str], GitHubMCPClientProtocol]
    _pending_facts: dict[UUID, RepoFacts]

    def __init__(
        self,
        settings: Settings,
        security_filter: SecurityFilter | None = None,
        stt_service: STTService | None = None,
        vector_store: VectorStore | None = None,
        llm_orchestrator: LLMOrchestrator | None = None,
        mcp_client_factory: Callable[[str], GitHubMCPClientProtocol] | None = None,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
    ) -> None:
        self._settings = settings
        self._security = security_filter if security_filter is not None else SecurityFilter()
        self._stt = stt_service if stt_service is not None else STTService(settings=settings)
        self._vector_store = vector_store
        self._vector_store_lock = asyncio.Lock()
        self._session_factory = session_factory
        self._llm = llm_orchestrator if llm_orchestrator is not None else LLMOrchestrator(settings)
        self._mcp_client_factory = (
            mcp_client_factory
            if mcp_client_factory is not None
            else lambda token: GitHubMCPClient(github_token=token)
        )
        self._pending_facts = {}

    @property
    def llm(self) -> LLMOrchestrator:
        return self._llm

    def _remember_facts(self, job_id: UUID, facts: RepoFacts) -> None:
        self._pending_facts[job_id] = facts
        while len(self._pending_facts) > _MAX_PENDING_FACTS:
            self._pending_facts.pop(next(iter(self._pending_facts)))

    def take_facts(self, job_id: UUID) -> RepoFacts | None:
        return self._pending_facts.pop(job_id, None)

    async def _get_vector_store(self) -> VectorStore:
        if self._vector_store is None:
            async with self._vector_store_lock:
                if self._vector_store is None:
                    self._vector_store = await asyncio.to_thread(
                        build_vector_store,
                        self._settings,
                        self._session_factory,
                    )
        return self._vector_store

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
        facts = build_repo_facts(
            tree=tree,
            commits=commits,
            safe_files=sanitize_result.safe_files,
            blocked_files=blocked_sensitive_files,
        )
        return _ExtractedRepo(
            safe_files=sanitize_result.safe_files,
            blocked_sensitive_files=blocked_sensitive_files,
            repo_summary=repo_summary,
            facts=facts,
        )

    async def _retrieve_chunks(
        self,
        store: VectorStore,
        project_id: UUID,
        job_id: UUID,
        spec: TemplateSpec,
        repo_summary: str,
        business_context: str,
    ) -> tuple[list[RetrievedChunk], dict[str, list[RetrievedChunk]]]:
        readme_query = (
            f"architecture tech stack setup environment endpoints dependencies {repo_summary[:400]}"
        ).strip()
        readme_chunks = await store.query(project_id, job_id, readme_query, top_k=12)
        section_chunks: dict[str, list[RetrievedChunk]] = {}
        context_hint = business_context[:300]
        for section in spec.sections:
            section_query = f"{section.title} {section.guidance} {context_hint}".strip()
            section_chunks[section.section_id] = await store.query(
                project_id,
                job_id,
                section_query,
                top_k=6,
            )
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
        project_id: UUID | None = None,
        job_id: UUID | None = None,
        business_metrics: ProjectMetrics | None = None,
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

        job_ref = f"job_{uuid4().hex[:8]}"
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
        if job_id is not None:
            self._remember_facts(job_id, extracted_repo.facts)
        facts_markdown = facts_to_markdown(extracted_repo.facts)
        metrics_markdown = metrics_to_markdown(business_metrics)
        report(JobStep.FILTERING, 30)

        readme_chunks: list[RetrievedChunk] = []
        section_chunks: dict[str, list[RetrievedChunk]] = {}
        store: VectorStore | None = None
        vector_enabled = project_id is not None and job_id is not None

        if not vector_enabled:
            logger.warning("Vector retrieval skipped because project_id and job_id are absent")

        try:
            if vector_enabled and project_id is not None and job_id is not None:
                store = await self._get_vector_store()
                report(JobStep.EMBEDDING, 45)
                await store.index_project(
                    project_id,
                    job_id,
                    extracted_repo.safe_files,
                    extracted_repo.repo_summary,
                    business_context,
                )
                report(JobStep.RETRIEVING, 60)
                readme_chunks, section_chunks = await self._retrieve_chunks(
                    store,
                    project_id,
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
                facts_markdown=facts_markdown,
                metrics_markdown=metrics_markdown,
            )
            report(JobStep.VERIFYING, 90)
        finally:
            if store is not None and job_id is not None:
                try:
                    await store.cleanup_job(job_id)
                except Exception:
                    logger.warning(
                        "Failed to cleanup vector chunks for job_id=%s",
                        job_id,
                        exc_info=True,
                    )

        spec_sections = {section.section_id: section for section in spec.sections}
        validated_sections = [
            apply_section_validation(
                section,
                spec_sections[section.section_id].required_artifacts
                if section.section_id in spec_sections
                else (),
                extracted_repo.facts,
                business_metrics,
                spec.language,
            )
            for section in outputs.business_sections
        ]
        autonomy_mode = aggregate_autonomy_mode(validated_sections)
        outputs = outputs.model_copy(update={"business_sections": validated_sections})

        report(JobStep.PERSISTING, 97)
        return GenerateProjectResponse(
            job_id=job_ref,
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
