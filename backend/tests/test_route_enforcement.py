import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.auth import DEV_USER_ID, CurrentUser
from app.core.config import Settings
from app.db.base import Base
from app.db.repositories import JobRepository, ProjectRepository, UserRepository
from app.main import create_app
from app.schemas.project import (
    AutonomyMode,
    DownloadUrls,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
)
from app.services.rate_limit import RateLimitResult
from app.services.section_audit import build_section_audit


class _RateLimiterStub:
    def __init__(self, allowed: bool) -> None:
        self.allowed = allowed
        self.calls: list[tuple[str, str, int, int]] = []

    async def check(
        self,
        user_id: str,
        bucket: str,
        limit: int,
        window_seconds: int,
    ) -> RateLimitResult:
        self.calls.append((user_id, bucket, limit, window_seconds))
        return RateLimitResult(
            allowed=self.allowed,
            remaining=max(0, limit - 1),
            reset_at=datetime.now(UTC) + timedelta(seconds=window_seconds),
        )


class _EntitlementStub:
    def __init__(
        self,
        can_create_project: bool = True,
        can_export: bool = True,
    ) -> None:
        self.allow_create_project = can_create_project
        self.allow_export = can_export
        self.consumed: list[str] = []

    async def can_create_project(self, _user: CurrentUser) -> bool:
        return self.allow_create_project

    async def can_export(self, _user: CurrentUser) -> bool:
        return self.allow_export

    async def consume_project(self, _user: CurrentUser) -> None:
        self.consumed.append("project")

    async def consume_export(self, _user: CurrentUser) -> None:
        self.consumed.append("export")


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        auth_mode="dev",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'app.db'}",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        rate_limit_enabled=True,
    )


def _enable_sqlite_foreign_keys(engine: AsyncEngine) -> None:
    @event.listens_for(engine.sync_engine, "connect")
    def _set_pragma(dbapi_connection, _record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


async def _make_app(tmp_path: Path) -> tuple[FastAPI, AsyncEngine]:
    app = create_app(settings=_settings(tmp_path))
    engine: AsyncEngine = app.state.engine
    _enable_sqlite_foreign_keys(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    return app, engine


def _dev_user() -> CurrentUser:
    return CurrentUser(
        id=DEV_USER_ID,
        clerk_user_id="dev_user",
        email="dev@proyekrapi.local",
        name="Pengguna Lokal",
        plan="free",
    )


def _generate_response() -> GenerateProjectResponse:
    return GenerateProjectResponse(
        job_id="job_enforced1",
        status="COMPLETED",
        overall_confidence=91.0,
        autonomy_mode=AutonomyMode.AUTOMATE,
        security_report=SecurityReport(scanned_files_count=1),
        outputs=ProjectOutputs(technical_readme="# App", business_sections=[]),
    )


async def _post_generate(app) -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        return await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "Konteks proposal",
            },
        )


async def _seed_audited_project(app) -> uuid.UUID:
    async with app.state.session_factory() as session:
        user = await UserRepository(session).upsert_dev_user(uuid.UUID(DEV_USER_ID), "dev_user")
        repo = ProjectRepository(session)
        project = await repo.create(user.id, "acme/demo", template_type="GEMASTIK")
        job = await JobRepository(session).create(
            user.id,
            project_id=project.id,
            template_type="GEMASTIK",
            repo_url="https://github.com/acme/demo",
            payload={"text_notes": "Catatan"},
        )
        result = {
            "job_id": str(job.id),
            "status": "COMPLETED",
            "overall_confidence": 90.0,
            "autonomy_mode": "AUGMENT",
            "security_report": {
                "scanned_files_count": 1,
                "safe_files": [],
                "blocked_sensitive_files": [],
            },
            "audio_transcript": "",
            "outputs": {
                "technical_readme": "# App",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1",
                        "content": "Isi",
                        "confidence_score": 90.0,
                        "mode": "AUGMENT",
                        "review_note": None,
                    }
                ],
            },
        }
        await repo.set_result(project.id, result, {"duration_ms": 1}, "COMPLETED")
        await repo.replace_generated_sections(project.id, result["outputs"]["business_sections"])
        audit = build_section_audit("sec_1", "Isi", 90.0, "", [], datetime.now(UTC))
        await repo.set_section_audit(project.id, "sec_1", audit.model_dump(mode="json"))
        return job.id


async def _post_export(app, job_id: str = "job_enforced1") -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        return await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": job_id,
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1",
                        "content": "Isi",
                    }
                ],
            },
        )


@pytest.mark.asyncio
async def test_generate_rate_limit_denial_returns_429(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.pipeline.generate = AsyncMock(return_value=_generate_response())
    app.state.rate_limiter = _RateLimiterStub(allowed=False)

    resp = await _post_generate(app)

    assert resp.status_code == 429
    body = resp.json()
    assert body["error_code"] == "RATE_LIMIT_EXCEEDED"
    assert "message" in body
    app.state.pipeline.generate.assert_not_awaited()
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_rate_limit_denial_returns_429(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.export_storage.publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_enforced1_README.md",
        )
    )
    app.state.rate_limiter = _RateLimiterStub(allowed=False)

    resp = await _post_export(app)

    assert resp.status_code == 429
    assert resp.json()["error_code"] == "RATE_LIMIT_EXCEEDED"
    app.state.export_storage.publish.assert_not_awaited()
    await engine.dispose()


@pytest.mark.asyncio
async def test_generate_quota_denial_returns_429(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.pipeline.generate = AsyncMock(return_value=_generate_response())
    app.state.rate_limiter = _RateLimiterStub(allowed=True)
    app.state.entitlements = _EntitlementStub(can_create_project=False)

    resp = await _post_generate(app)

    assert resp.status_code == 429
    assert resp.json() == {
        "error_code": "RATE_LIMIT_EXCEEDED",
        "message": "Monthly project quota exhausted.",
    }
    app.state.pipeline.generate.assert_not_awaited()
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_quota_denial_returns_429(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.export_storage.publish = AsyncMock()
    app.state.rate_limiter = _RateLimiterStub(allowed=True)
    app.state.entitlements = _EntitlementStub(can_export=False)

    resp = await _post_export(app)

    assert resp.status_code == 429
    assert resp.json() == {
        "error_code": "RATE_LIMIT_EXCEEDED",
        "message": "Monthly export quota exhausted.",
    }
    app.state.export_storage.publish.assert_not_awaited()
    await engine.dispose()


@pytest.mark.asyncio
async def test_generate_consumes_project_after_success(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.pipeline.generate = AsyncMock(return_value=_generate_response())
    limiter = _RateLimiterStub(allowed=True)
    entitlements = _EntitlementStub()
    app.state.rate_limiter = limiter
    app.state.entitlements = entitlements

    resp = await _post_generate(app)

    assert resp.status_code == 200
    assert resp.json()["job_id"] == "job_enforced1"
    assert entitlements.consumed == ["project"]
    assert limiter.calls[0][1:3] == ("generate", 10)
    assert limiter.calls[0][3] == 60
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_consumes_export_after_success(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.export_storage.publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_enforced1_README.md",
        )
    )
    limiter = _RateLimiterStub(allowed=True)
    entitlements = _EntitlementStub()
    app.state.rate_limiter = limiter
    app.state.entitlements = entitlements

    job_id = await _seed_audited_project(app)
    resp = await _post_export(app, str(job_id))

    assert resp.status_code == 200
    assert (
        resp.json()["download_urls"]["pdf_url"]
        == "http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf"
    )
    assert entitlements.consumed == ["export"]
    assert limiter.calls[0][1:3] == ("export", 20)
    assert limiter.calls[0][3] == 60
    await engine.dispose()


@pytest.mark.asyncio
async def test_generate_dev_auth_with_db_records_usage_without_500(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.pipeline.generate = AsyncMock(return_value=_generate_response())
    app.state.rate_limiter = _RateLimiterStub(allowed=True)

    resp = await _post_generate(app)

    assert resp.status_code == 200
    summary = await app.state.entitlements.usage(_dev_user())
    assert summary.projects_used == 1
    async with app.state.session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id("dev_user")
        assert str(user.id) == DEV_USER_ID
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_dev_auth_with_db_records_usage_without_500(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.export_storage.publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_enforced1_README.md",
        )
    )
    app.state.rate_limiter = _RateLimiterStub(allowed=True)

    job_id = await _seed_audited_project(app)
    resp = await _post_export(app, str(job_id))

    assert resp.status_code == 200
    summary = await app.state.entitlements.usage(_dev_user())
    assert summary.exports_used == 1
    async with app.state.session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id("dev_user")
        assert str(user.id) == DEV_USER_ID
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_returns_urls_when_usage_recording_fails(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    app.state.export_storage.publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_enforced1_README.md",
        )
    )
    app.state.rate_limiter = _RateLimiterStub(allowed=True)
    app.state.entitlements.consume_export = AsyncMock(side_effect=RuntimeError("db unavailable"))

    job_id = await _seed_audited_project(app)
    resp = await _post_export(app, str(job_id))

    assert resp.status_code == 200
    assert (
        resp.json()["download_urls"]["pdf_url"]
        == "http://localhost:8000/api/v1/downloads/job_enforced1_proposal.pdf"
    )
    assert (
        resp.json()["download_urls"]["readme_url"]
        == "http://localhost:8000/api/v1/downloads/job_enforced1_README.md"
    )
    app.state.entitlements.consume_export.assert_awaited_once()
    await engine.dispose()
