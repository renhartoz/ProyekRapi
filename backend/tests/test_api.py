import asyncio
import threading
import time
from pathlib import Path
from types import TracebackType
from typing import Self
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from vercel._internal.core.session import get_active_session
from vercel.blob import BlobServiceOptions, PutResult

from app.core.auth import DEV_USER_ID, CurrentUser
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.main import create_app
from app.mcp_server.github_api import CommitSummary, RepoTreePayload
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    ExportBusinessSection,
    ExportProjectRequest,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
    TemplateType,
)
from app.services.exporter import DocumentExporter
from app.services.pipeline import ProjectPipeline
from app.services.rag import RetrievedChunk
from app.services.storage import ExportStorage
from app.services.vector_store import VectorHealth


@pytest.mark.asyncio
async def test_cors_and_docs_and_generate_contract(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fake_response = GenerateProjectResponse(
        job_id="job_test1234",
        status="COMPLETED",
        overall_confidence=88.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(
            scanned_files_count=12,
            blocked_sensitive_files=[".env"],
        ),
        audio_transcript="",
        outputs=ProjectOutputs(
            technical_readme="# Sample Repo",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Judul & Ringkasan Eksekutif",
                    content="Ringkasan proyek.",
                    confidence_score=95.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
                BusinessSectionOutput(
                    section_id="sec_2",
                    title="Bab 2: Latar Belakang & Rumusan Masalah",
                    content="Masalah utama.",
                    confidence_score=82.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note="Tambahkan data kuantitatif.",
                ),
            ],
        ),
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(return_value=fake_response)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        preflight = await client.options(
            "/api/v1/projects/generate",
            headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"},
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "http://localhost:3000"

        docs = await client.get("/docs")
        assert docs.status_code == 200

        gen = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "Proposal lomba GEMASTIK",
            },
        )
        assert gen.status_code == 200
        body = gen.json()
        assert body["job_id"] == "job_test1234"
        assert body["autonomy_mode"] == "AUGMENT"
        assert body["security_report"]["blocked_sensitive_files"] == [".env"]

        exp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": "job_test1234",
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1: Judul & Ringkasan Eksekutif",
                        "content": "Teks final",
                    }
                ],
            },
        )
        assert exp.status_code == 200
        urls = exp.json()["download_urls"]
        assert urls["pdf_url"] == "http://localhost:8000/api/v1/downloads/job_test1234_proposal.pdf"
        assert urls["readme_url"] == "http://localhost:8000/api/v1/downloads/job_test1234_README.md"

        pdf_resp = await client.get("/api/v1/downloads/job_test1234_proposal.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"].startswith("application/pdf")
        assert pdf_resp.content.startswith(b"%PDF-")

        md_resp = await client.get("/api/v1/downloads/job_test1234_README.md")
        assert md_resp.status_code == 200
        assert "# ProyekRapi AI" in md_resp.text


@pytest.mark.asyncio
async def test_generate_rejects_missing_context_with_standard_error(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "   ",
            },
        )
        assert resp.status_code == 400
        assert resp.json()["error_code"] == "MISSING_CONTEXT"
        assert "message" in resp.json()


@pytest.mark.asyncio
async def test_download_rejects_path_traversal_and_missing_file(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        bad = await client.get("/api/v1/downloads/..%2F.env")
        assert bad.status_code in {400, 404}
        assert "error_code" in bad.json()

        missing = await client.get("/api/v1/downloads/job_missing_proposal.pdf")
        assert missing.status_code == 404
        assert missing.json()["error_code"] == "NOT_FOUND"


@pytest.mark.asyncio
async def test_app_error_handler_preserves_invalid_repo_error(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(
        side_effect=AppError(400, ErrorCode.INVALID_REPO_URL, "Repositori tidak ditemukan.")
    )
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/nope/nope",
                "template_type": "GEMASTIK",
                "text_notes": "context",
            },
        )
        assert resp.status_code == 400
        assert resp.json() == {
            "error_code": "INVALID_REPO_URL",
            "message": "Repositori tidak ditemukan.",
        }


class _FakeVectorStore:
    def __init__(self) -> None:
        self.indexed: list[dict[str, object]] = []
        self.queried: list[tuple[UUID, UUID, str, int, list[str] | None]] = []
        self.cleaned: list[UUID] = []

    async def index_project(
        self,
        project_id: UUID,
        job_id: UUID,
        safe_files: dict[str, str],
        repo_summary: str,
        business_context: str,
    ) -> int:
        self.indexed.append(
            {
                "project_id": project_id,
                "job_id": job_id,
                "safe_files": dict(safe_files),
                "repo_summary": repo_summary,
                "business_context": business_context,
            }
        )
        return len(safe_files)

    async def query(
        self,
        project_id: UUID,
        job_id: UUID,
        query_text: str,
        top_k: int = 6,
        kinds: list[str] | None = None,
    ) -> list[RetrievedChunk]:
        self.queried.append((project_id, job_id, query_text, top_k, kinds))
        return [
            RetrievedChunk(
                source="src/app.py",
                kind="code",
                content='APP = "ok"',
                distance=0.1,
            )
        ]

    async def cleanup_job(self, job_id: UUID) -> None:
        self.cleaned.append(job_id)

    async def health(self) -> VectorHealth:
        return VectorHealth(backend="postgres", dimension=768, chunk_count=0, latency_ms=0)


class _FakeMCPClient:
    fetched_batches: list[list[str]]

    def __init__(self, fetched_batches: list[list[str]]) -> None:
        self.fetched_batches = fetched_batches

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        return None

    async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload:
        return RepoTreePayload(
            owner=owner,
            repo=repo,
            default_branch="main",
            description="Automated generator",
            language="Python",
            topics=["fastapi"],
            files=[
                {"path": ".env", "type": "blob", "size": 45},
                {"path": ".gitignore", "type": "blob", "size": 20},
                {"path": "secrets/private.key", "type": "blob", "size": 128},
                {"path": "logs/secret_dump.txt", "type": "blob", "size": 64},
                {"path": "src/app.py", "type": "blob", "size": 120},
                {"path": "src/embedded_key.txt", "type": "blob", "size": 150},
            ],
        )

    async def get_recent_commits(
        self,
        owner: str,
        repo: str,
        limit: int = 10,
    ) -> list[CommitSummary]:
        return [
            CommitSummary(
                sha="1234567890abcdef",
                message="Initial app setup",
                author="Dev",
                date="2026-12-10T00:00:00Z",
            )
        ]

    async def get_file_contents(
        self,
        owner: str,
        repo: str,
        paths: list[str],
        ref: str = "",
    ) -> dict[str, str]:
        self.fetched_batches.append(list(paths))
        if paths == [".gitignore"]:
            return {".gitignore": "logs/\n"}
        return {
            "src/app.py": 'GROQ_KEY = "gsk_1234567890abcdef1234567890abcdef"\nAPP = "ok"\n',
            "src/embedded_key.txt": (
                "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----\n"
            ),
        }


@pytest.mark.asyncio
async def test_pipeline_security_gate_blocks_env_before_fetch_and_sanitizes_before_rag(
    tmp_path: Path,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fetched_batches: list[list[str]] = []

    mock_stt = MagicMock()
    mock_stt.transcribe = AsyncMock(return_value="Transkrip wawancara pengguna.")
    fake_store = _FakeVectorStore()
    project_id = uuid4()
    job_id = uuid4()

    fake_outputs = ProjectOutputs(
        technical_readme="# Demo",
        business_sections=[
            BusinessSectionOutput(
                section_id="sec_1",
                title="Bab 1: Judul & Ringkasan Eksekutif",
                content="Ringkasan.",
                confidence_score=94.0,
                mode=AutonomyMode.AUTOMATE,
                review_note=None,
            )
        ],
    )
    mock_llm = MagicMock()
    mock_llm.generate_outputs = AsyncMock(return_value=(fake_outputs, 94.0, AutonomyMode.AUTOMATE))

    pipeline = ProjectPipeline(
        settings=settings,
        stt_service=mock_stt,
        vector_store=fake_store,
        llm_orchestrator=mock_llm,
        mcp_client_factory=lambda _token: _FakeMCPClient(fetched_batches),
    )

    response = await pipeline.generate(
        repo_url="https://github.com/acme/demo",
        template_type=TemplateType.GEMASTIK,
        audio_filename="voice.mp3",
        audio_bytes=b"fake-audio",
        text_notes="Catatan tambahan",
        allowed_folders=None,
        project_id=project_id,
        job_id=job_id,
    )

    all_fetched = [path for batch in fetched_batches for path in batch]
    assert ".env" not in all_fetched
    assert "secrets/private.key" not in all_fetched
    assert "logs/secret_dump.txt" not in all_fetched
    assert fetched_batches == [[".gitignore"], ["src/app.py", "src/embedded_key.txt"]]

    assert len(fake_store.indexed) == 1
    indexed_call = fake_store.indexed[0]
    assert indexed_call["project_id"] == project_id
    assert indexed_call["job_id"] == job_id
    safe_files_indexed = indexed_call["safe_files"]
    assert isinstance(safe_files_indexed, dict)
    assert ".gitignore" not in safe_files_indexed
    assert "src/embedded_key.txt" not in safe_files_indexed
    assert "src/app.py" in safe_files_indexed
    assert "gsk_1234567890" not in safe_files_indexed["src/app.py"]
    assert "[REDACTED_SECRET]" in safe_files_indexed["src/app.py"]

    assert response.audio_transcript == "Transkrip wawancara pengguna."
    assert response.security_report.scanned_files_count == 1
    assert response.security_report.safe_files == ["src/app.py"]
    assert ".env" not in response.security_report.safe_files
    assert response.security_report.blocked_sensitive_files == [
        ".env",
        ".gitignore",
        "logs/secret_dump.txt",
        "secrets/private.key",
        "src/embedded_key.txt",
    ]
    assert fake_store.queried[0][2] and fake_store.queried[0][3] == 12
    assert all(call[3] == 6 for call in fake_store.queried[1:])
    assert all(call[0] == project_id and call[1] == job_id for call in fake_store.queried)
    assert fake_store.cleaned == [job_id]


@pytest.mark.asyncio
async def test_pipeline_cleanup_runs_on_llm_failure_and_prioritizes_rate_limit(
    tmp_path: Path,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fake_store = _FakeVectorStore()
    project_id = uuid4()
    job_id = uuid4()
    mock_llm = MagicMock()
    mock_llm.generate_outputs = AsyncMock(
        side_effect=AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED, "Groq rate limit")
    )

    pipeline = ProjectPipeline(
        settings=settings,
        vector_store=fake_store,
        llm_orchestrator=mock_llm,
        mcp_client_factory=lambda _token: _FakeMCPClient([]),
    )

    with pytest.raises(AppError) as llm_exc:
        await pipeline.generate(
            repo_url="https://github.com/acme/demo",
            template_type=TemplateType.NASA_SPACE_APPS,
            text_notes="Pitch notes",
            project_id=project_id,
            job_id=job_id,
        )
    assert llm_exc.value.status_code == 429
    assert llm_exc.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED
    assert fake_store.cleaned == [job_id]

    mock_stt = MagicMock()
    mock_stt.transcribe = AsyncMock(
        side_effect=AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED, "STT rate limit")
    )

    class _FailingMCPClient(_FakeMCPClient):
        async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload:
            raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "MCP transient")

    failing_pipeline = ProjectPipeline(
        settings=settings,
        stt_service=mock_stt,
        vector_store=fake_store,
        llm_orchestrator=mock_llm,
        mcp_client_factory=lambda _token: _FailingMCPClient([]),
    )
    with pytest.raises(AppError) as parallel_exc:
        await failing_pipeline.generate(
            repo_url="https://github.com/acme/demo",
            template_type=TemplateType.CLIENT_HANDOVER,
            audio_filename="note.mp3",
            audio_bytes=b"abc",
            project_id=project_id,
            job_id=job_id,
        )
    assert parallel_exc.value.status_code == 429
    assert parallel_exc.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_pipeline_without_project_ids_skips_vector_store(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fake_store = _FakeVectorStore()
    fake_outputs = ProjectOutputs(technical_readme="# Demo", business_sections=[])
    mock_llm = MagicMock()
    mock_llm.generate_outputs = AsyncMock(return_value=(fake_outputs, 88.0, AutonomyMode.AUGMENT))
    pipeline = ProjectPipeline(
        settings=settings,
        vector_store=fake_store,
        llm_orchestrator=mock_llm,
        mcp_client_factory=lambda _token: _FakeMCPClient([]),
    )

    response = await pipeline.generate(
        repo_url="https://github.com/acme/demo",
        template_type=TemplateType.GEMASTIK,
        text_notes="Legacy context",
    )

    assert response.job_id.startswith("job_")
    assert fake_store.indexed == []
    assert fake_store.queried == []
    assert fake_store.cleaned == []


@pytest.mark.asyncio
async def test_health_validation_oversized_audio_and_unhandled_error_responses(
    tmp_path: Path,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        max_audio_bytes=16,
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        health = await client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json() == {
            "status": "degraded",
            "checks": {
                "config": "missing",
                "database": "not_configured",
                "storage": "local",
                "auth": "dev",
            },
        }

        bad_template = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "UNKNOWN_TEMPLATE",
                "text_notes": "context",
            },
        )
        assert bad_template.status_code == 400
        assert bad_template.json()["error_code"] == "INVALID_INPUT"
        assert "message" in bad_template.json()

        oversized = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
            },
            files={"audio_file": ("voice.mp3", b"x" * 17, "audio/mpeg")},
        )
        assert oversized.status_code == 400
        assert oversized.json()["error_code"] == "INVALID_INPUT"

        bad_download = await client.get("/api/v1/downloads/not_allowed.txt")
        assert bad_download.status_code == 400
        assert bad_download.json()["error_code"] == "INVALID_INPUT"

        forwarded_response = GenerateProjectResponse(
            job_id="job_audio123",
            status="COMPLETED",
            overall_confidence=95.0,
            autonomy_mode=AutonomyMode.AUTOMATE,
            security_report=SecurityReport(scanned_files_count=2, blocked_sensitive_files=[]),
            audio_transcript="Audio pitch",
            outputs=ProjectOutputs(technical_readme="# OK", business_sections=[]),
        )
        mock_generate = AsyncMock(return_value=forwarded_response)
        app.state.pipeline.generate = mock_generate
        with_audio = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "NASA_SPACE_APPS",
                "allowed_folders": "src,app",
            },
            files={"audio_file": ("pitch.wav", b"12345678", "audio/wav")},
        )
        assert with_audio.status_code == 200
        mock_generate.assert_awaited_once_with(
            repo_url="https://github.com/octocat/Hello-World",
            template_type=TemplateType.NASA_SPACE_APPS,
            audio_filename="pitch.wav",
            audio_bytes=b"12345678",
            text_notes=None,
            allowed_folders="src,app",
        )

    app.state.pipeline.generate = AsyncMock(side_effect=RuntimeError("db password leaked"))
    safe_transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(
        transport=safe_transport,
        base_url="http://localhost:8000",
    ) as client:
        unhandled = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "context",
            },
        )
        assert unhandled.status_code == 500
        assert unhandled.json()["error_code"] == "INTERNAL_SERVER_ERROR"
        assert "db password leaked" not in unhandled.json()["message"]


@pytest.mark.asyncio
async def test_generate_rejects_traversal_allowed_folders_with_400_invalid_input(
    tmp_path: Path,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "Proposal context",
                "allowed_folders": "../secret",
            },
        )
        assert resp.status_code == 400
        body = resp.json()
        assert body["error_code"] == "INVALID_INPUT"
        assert "message" in body


@pytest.mark.asyncio
async def test_pipeline_cold_vector_store_initializes_once_off_event_loop_under_concurrency(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    event_loop_thread_id = threading.get_ident()
    init_threads: list[int] = []
    created_instances: list[MagicMock] = []

    def fake_build_vector_store(cfg: Settings, session_factory: object) -> MagicMock:
        assert cfg is settings
        assert session_factory is None
        init_threads.append(threading.get_ident())
        time.sleep(0.05)
        instance = MagicMock()
        created_instances.append(instance)
        return instance

    monkeypatch.setattr(
        "app.services.pipeline.build_vector_store",
        fake_build_vector_store,
    )
    pipeline = ProjectPipeline(settings=settings)

    results = await asyncio.gather(*(pipeline._get_vector_store() for _ in range(5)))
    cached = await pipeline._get_vector_store()

    assert len(created_instances) == 1
    assert len(init_threads) == 1
    assert init_threads[0] != event_loop_thread_id
    assert all(result is created_instances[0] for result in results)
    assert cached is created_instances[0]


def test_root_probe_and_cors_origin_regex(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        cors_origins="https://proyekrapi.vercel.app",
        cors_origin_regex=r"^https://proyekrapi-[a-z0-9-]+\.vercel\.app$",
    )
    app = create_app(settings=settings)
    with TestClient(app) as client:
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert root_resp.json() == {"service": "proyekrapi-api", "status": "ok"}

        preview_resp = client.options(
            "/api/v1/projects/generate",
            headers={
                "Origin": "https://proyekrapi-git-main.vercel.app",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert preview_resp.status_code == 200
        assert (
            preview_resp.headers.get("access-control-allow-origin")
            == "https://proyekrapi-git-main.vercel.app"
        )

        blocked_resp = client.options(
            "/api/v1/projects/generate",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert blocked_resp.headers.get("access-control-allow-origin") is None


@pytest.mark.asyncio
async def test_export_storage_vercel_blob_uploads_and_returns_blob_urls(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    monkeypatch.delenv("VERCEL_OIDC_TOKEN", raising=False)

    export_dir = tmp_path / "exports"
    settings = Settings(
        _env_file=None,
        export_dir=str(export_dir),
        export_storage="vercel_blob",
        blob_read_write_token="vercel_blob_rw_store123_secret456",
    )

    recorded_calls: list[dict[str, object]] = []
    session_tokens: list[tuple[str, str]] = []

    async def fake_put_blob(
        pathname: str,
        body: bytes | bytearray | memoryview,
        *,
        access: str,
        content_length: int | None = None,
        content_type: str | None = None,
        add_random_suffix: bool = False,
        allow_overwrite: bool = False,
        cache_control_max_age: int | None = None,
    ) -> PutResult:
        raw_body = bytes(body)
        recorded_calls.append(
            {
                "pathname": pathname,
                "body": raw_body,
                "access": access,
                "content_length": content_length,
                "content_type": content_type,
                "add_random_suffix": add_random_suffix,
                "allow_overwrite": allow_overwrite,
                "cache_control_max_age": cache_control_max_age,
            }
        )
        options = get_active_session().get_service_option(BlobServiceOptions)
        assert options is not None
        creds = options.credentials_factory()
        assert not isinstance(creds, type(None))
        if hasattr(creds, "__await__"):
            resolved = await creds
        else:
            resolved = creds
        session_tokens.append((resolved.token, resolved.store_id))

        if pathname.endswith(".pdf"):
            return PutResult(
                url="https://store123.public.blob.vercel-storage.com/exports/job_blob123_proposal-abc.pdf",
                download_url="https://store123.public.blob.vercel-storage.com/exports/job_blob123_proposal-abc.pdf?download=1",
                pathname="exports/job_blob123_proposal-abc.pdf",
                content_type="application/pdf",
                content_disposition='inline; filename="job_blob123_proposal.pdf"',
                etag='"etag-pdf"',
            )
        return PutResult(
            url="https://store123.public.blob.vercel-storage.com/exports/job_blob123_README-xyz.md",
            download_url="https://store123.public.blob.vercel-storage.com/exports/job_blob123_README-xyz.md?download=1",
            pathname="exports/job_blob123_README-xyz.md",
            content_type="text/markdown; charset=utf-8",
            content_disposition='inline; filename="job_blob123_README.md"',
            etag='"etag-readme"',
        )

    monkeypatch.setattr("vercel.blob.put_blob", fake_put_blob)

    app = create_app(settings=settings)
    assert isinstance(app.state.export_storage, ExportStorage)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": "job_blob123",
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1: Judul & Ringkasan Eksekutif",
                        "content": "Teks final untuk Vercel Blob.",
                    }
                ],
            },
        )

    assert resp.status_code == 200
    assert resp.json() == {
        "download_urls": {
            "pdf_url": "https://store123.public.blob.vercel-storage.com/exports/job_blob123_proposal-abc.pdf",
            "readme_url": "https://store123.public.blob.vercel-storage.com/exports/job_blob123_README-xyz.md",
        }
    }
    assert not export_dir.exists()
    assert len(recorded_calls) == 2

    pdf_call = recorded_calls[0]
    assert pdf_call["pathname"] == "exports/job_blob123_proposal.pdf"
    assert isinstance(pdf_call["body"], bytes)
    assert pdf_call["body"].startswith(b"%PDF-")
    assert pdf_call["access"] == "public"
    assert pdf_call["content_type"] == "application/pdf"
    assert pdf_call["add_random_suffix"] is True

    readme_call = recorded_calls[1]
    assert readme_call["pathname"] == "exports/job_blob123_README.md"
    assert readme_call["body"] == b"# ProyekRapi AI\n"
    assert readme_call["access"] == "public"
    assert readme_call["content_type"] == "text/markdown; charset=utf-8"
    assert readme_call["add_random_suffix"] is True

    assert session_tokens == [
        ("vercel_blob_rw_store123_secret456", "store123"),
        ("vercel_blob_rw_store123_secret456", "store123"),
    ]


@pytest.mark.asyncio
async def test_export_storage_vercel_blob_allows_oidc_without_read_write_token(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.setenv("BLOB_STORE_ID", "store_oidc123")
    monkeypatch.setenv("VERCEL_OIDC_TOKEN", "oidc-jwt-token")

    export_dir = tmp_path / "exports"
    settings = Settings(
        _env_file=None,
        export_dir=str(export_dir),
        export_storage="vercel_blob",
    )
    session_options_seen: list[object] = []

    async def fake_put_blob(
        pathname: str,
        body: bytes | bytearray | memoryview,
        *,
        access: str,
        content_length: int | None = None,
        content_type: str | None = None,
        add_random_suffix: bool = False,
        allow_overwrite: bool = False,
        cache_control_max_age: int | None = None,
    ) -> PutResult:
        session_options_seen.append(get_active_session().get_service_option(BlobServiceOptions))
        return PutResult(
            url=f"https://oidc123.public.blob.vercel-storage.com/{pathname}",
            download_url=f"https://oidc123.public.blob.vercel-storage.com/{pathname}?download=1",
            pathname=pathname,
            content_type=content_type or "application/octet-stream",
            content_disposition="inline",
            etag='"etag"',
        )

    monkeypatch.setattr("vercel.blob.put_blob", fake_put_blob)

    storage = ExportStorage(settings=settings, exporter=DocumentExporter(settings=settings))
    urls = await storage.publish(
        ExportProjectRequest(
            job_id="job_oidc1",
            template_type=TemplateType.GEMASTIK,
            project_title="OIDC App",
            technical_readme="# OIDC App",
            business_sections=[
                ExportBusinessSection(
                    section_id="sec_1",
                    title="Bab 1",
                    content="OIDC body",
                )
            ],
        ),
        CurrentUser(id=DEV_USER_ID, clerk_user_id="dev_user"),
    )

    assert (
        urls.pdf_url
        == "https://oidc123.public.blob.vercel-storage.com/exports/job_oidc1_proposal.pdf"
    )
    assert (
        urls.readme_url
        == "https://oidc123.public.blob.vercel-storage.com/exports/job_oidc1_README.md"
    )
    assert session_options_seen == [None, None]
    assert not export_dir.exists()


@pytest.mark.asyncio
async def test_export_storage_vercel_blob_fails_fast_when_credentials_missing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    monkeypatch.delenv("VERCEL_OIDC_TOKEN", raising=False)

    export_dir = tmp_path / "exports"
    settings = Settings(
        _env_file=None,
        export_dir=str(export_dir),
        export_storage="vercel_blob",
        blob_read_write_token="",
        blob_store_id="",
    )
    put_mock = AsyncMock()
    monkeypatch.setattr("vercel.blob.put_blob", put_mock)

    storage = ExportStorage(settings=settings, exporter=DocumentExporter(settings=settings))
    req = ExportProjectRequest(
        job_id="job_missing_creds",
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Bab 1",
                content="Konten",
            )
        ],
    )
    with pytest.raises(AppError) as exc_info:
        await storage.publish(req, CurrentUser(id=DEV_USER_ID, clerk_user_id="dev_user"))
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert put_mock.await_count == 0

    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post("/api/v1/projects/export", json=req.model_dump(mode="json"))

    assert resp.status_code == 500
    assert resp.json() == {
        "error_code": "INTERNAL_SERVER_ERROR",
        "message": "Vercel Blob credentials are not configured.",
    }
    assert put_mock.await_count == 0
    assert not export_dir.exists()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "upstream_error",
    [
        RuntimeError("upstream rejected vercel_blob_rw_store123_secret999"),
        OSError("connection reset for vercel_blob_rw_store123_secret999"),
    ],
)
async def test_export_storage_vercel_blob_wraps_upstream_upload_error(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    upstream_error: Exception,
) -> None:
    export_dir = tmp_path / "exports"
    secret_token = "vercel_blob_rw_store123_secret999"
    settings = Settings(
        _env_file=None,
        export_dir=str(export_dir),
        export_storage="vercel_blob",
        blob_read_write_token=secret_token,
    )
    monkeypatch.setattr("vercel.blob.put_blob", AsyncMock(side_effect=upstream_error))

    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": "job_blob_err",
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1",
                        "content": "Konten",
                    }
                ],
            },
        )

    assert resp.status_code == 500
    body = resp.json()
    assert body["error_code"] == "INTERNAL_SERVER_ERROR"
    assert secret_token not in body["message"]
    assert "upstream rejected" not in body["message"]
    assert "connection reset" not in body["message"]
    assert not export_dir.exists()
