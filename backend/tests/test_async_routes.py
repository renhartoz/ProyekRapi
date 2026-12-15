import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.auth import DEV_USER_ID, CurrentUser
from app.core.config import Settings
from app.db.base import Base
from app.db.repositories import JobRepository, ProjectRepository, UserRepository
from app.main import create_app
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    DownloadUrls,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
)
from app.services.entitlements import EntitlementService


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        auth_mode="dev",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'app.db'}",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        rate_limit_enabled=False,
    )


async def _make_app(tmp_path: Path) -> tuple[FastAPI, AsyncEngine]:
    app = create_app(settings=_settings(tmp_path))
    engine: AsyncEngine = app.state.engine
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


def _generate_result(job_id: str) -> GenerateProjectResponse:
    return GenerateProjectResponse(
        job_id=job_id,
        status="COMPLETED",
        overall_confidence=90.0,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(scanned_files_count=1),
        audio_transcript="",
        outputs=ProjectOutputs(
            technical_readme="# Demo",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1",
                    content="Isi",
                    confidence_score=90.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note=None,
                )
            ],
        ),
    )


class _Dispatcher:
    def __init__(self) -> None:
        self.jobs: list[uuid.UUID] = []

    async def dispatch(self, job_id: uuid.UUID) -> None:
        self.jobs.append(job_id)


async def _seed_project(
    app: FastAPI,
    *,
    clerk_user_id: str = "dev_user",
    with_result: bool = False,
    business_metrics: dict[str, object] | None = None,
) -> tuple[uuid.UUID, uuid.UUID]:
    async with app.state.session_factory() as session:
        if clerk_user_id == "dev_user":
            user = await UserRepository(session).upsert_dev_user(uuid.UUID(DEV_USER_ID), "dev_user")
        else:
            user = await UserRepository(session).upsert_by_clerk_id(clerk_user_id)
        repo = ProjectRepository(session)
        project = await repo.create(
            user.id,
            "acme/demo",
            repo_url="https://github.com/acme/demo",
            template_type="GEMASTIK",
            business_metrics=business_metrics,
        )
        job = await JobRepository(session).create(
            user.id,
            project_id=project.id,
            template_type="GEMASTIK",
            repo_url="https://github.com/acme/demo",
            payload={"text_notes": "Catatan", "allowed_folders": ""},
        )
        if with_result:
            result = _generate_result(str(job.id)).model_dump(mode="json")
            await JobRepository(session).complete(job.id, result, {"duration_ms": 10})
            await repo.set_result(project.id, result, {"duration_ms": 10}, "COMPLETED")
            await repo.replace_generated_sections(
                project.id,
                [
                    section.model_dump(mode="json")
                    for section in _generate_result(str(job.id)).outputs.business_sections
                ],
            )
        return project.id, job.id


@pytest.mark.asyncio
async def test_create_project_returns_202_persists_and_consumes_quota(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    dispatcher = _Dispatcher()
    app.state.job_dispatcher = dispatcher

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects",
            json={
                "repo_url": "https://github.com/acme/demo",
                "template_type": "GEMASTIK",
                "text_notes": "Catatan",
                "allowed_folders": "src",
                "metrics": {
                    "target_users": "UMKM kuliner",
                    "problem": "Pencatatan stok manual",
                    "solution": "Aplikasi inventaris",
                    "impact_metrics": [
                        {"value": 25.0, "unit": "%", "source": "survei awal"},
                    ],
                    "competitors": ["Stokku"],
                    "assumptions": ["Biaya server belum divalidasi"],
                },
            },
        )

    assert resp.status_code == 202
    body = resp.json()
    assert body["status"] == "QUEUED"
    assert body["job_id"] and body["project_id"]

    async with app.state.session_factory() as session:
        job = await JobRepository(session).get_for_user(
            uuid.UUID(body["job_id"]), uuid.UUID(DEV_USER_ID)
        )
        project = await ProjectRepository(session).get_for_user(
            uuid.UUID(body["project_id"]), uuid.UUID(DEV_USER_ID)
        )
        assert job is not None and project is not None
        assert job.status == "QUEUED"
        assert job.step == "QUEUED"
        assert job.progress == 0
        assert job.payload is not None
        assert job.payload["text_notes"] == "Catatan"
        assert job.payload["allowed_folders"] == "src"
        assert job.payload["metrics"]["target_users"] == "UMKM kuliner"
        assert "usage_event_id" in job.payload
        assert job.project_id == project.id
        assert job.dispatched_at is not None
        assert project.status == "QUEUED"
        assert project.metrics is None
        assert project.business_metrics["target_users"] == "UMKM kuliner"

    assert dispatcher.jobs == [uuid.UUID(body["job_id"])]
    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.projects_used == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_idempotent_create_replays_existing_job_without_extra_quota(
    tmp_path: Path,
) -> None:
    app, engine = await _make_app(tmp_path)
    dispatcher = _Dispatcher()
    app.state.job_dispatcher = dispatcher
    headers = {"Idempotency-Key": "create-demo-1"}
    payload = {
        "repo_url": "https://github.com/acme/demo",
        "template_type": "GEMASTIK",
        "text_notes": "Catatan pertama",
    }

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        first = await client.post("/api/v1/projects", json=payload, headers=headers)
        second = await client.post(
            "/api/v1/projects",
            json={**payload, "text_notes": "Catatan berbeda"},
            headers=headers,
        )
        different_key = await client.post(
            "/api/v1/projects",
            json=payload,
            headers={"Idempotency-Key": "create-demo-2"},
        )

    assert first.status_code == 202
    assert second.status_code == 202
    assert second.json() == first.json()
    assert different_key.status_code == 202
    assert different_key.json()["job_id"] != first.json()["job_id"]
    assert len(dispatcher.jobs) == 2
    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.projects_used == 2
    await engine.dispose()


@pytest.mark.asyncio
async def test_empty_notes_is_allowed_and_dispatched(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    dispatcher = _Dispatcher()
    app.state.job_dispatcher = dispatcher

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects",
            json={
                "repo_url": "https://github.com/acme/demo",
                "template_type": "GEMASTIK",
                "text_notes": "   ",
            },
        )

    assert resp.status_code == 202
    assert len(dispatcher.jobs) == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_dispatch_failure_marks_job_failed_refunds_quota_and_returns_503(
    tmp_path: Path,
) -> None:
    app, engine = await _make_app(tmp_path)

    class _FailingDispatcher:
        async def dispatch(self, _job_id: uuid.UUID) -> None:
            raise RuntimeError("inngest unavailable")

    app.state.job_dispatcher = _FailingDispatcher()
    headers = {"Idempotency-Key": "dispatch-failure-1"}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects",
            json={
                "repo_url": "https://github.com/acme/demo",
                "template_type": "GEMASTIK",
                "text_notes": "Catatan",
            },
            headers=headers,
        )
        replay = await client.post(
            "/api/v1/projects",
            json={
                "repo_url": "https://github.com/acme/demo",
                "template_type": "GEMASTIK",
                "text_notes": "Catatan",
            },
            headers=headers,
        )

    assert resp.status_code == 503
    assert resp.json() == {
        "error_code": "INTERNAL_SERVER_ERROR",
        "message": "Job dispatch failed. Please retry.",
    }
    assert replay.status_code == 202
    assert replay.json()["status"] == "FAILED"

    async with app.state.session_factory() as session:
        job = await JobRepository(session).get_for_user(
            uuid.UUID(replay.json()["job_id"]), uuid.UUID(DEV_USER_ID)
        )
        assert job is not None
        assert job.status == "FAILED"
        assert job.retryable is False
        assert job.dispatched_at is None
        assert job.error_code == "INTERNAL_SERVER_ERROR"
        project = await ProjectRepository(session).get_for_user(
            uuid.UUID(replay.json()["project_id"]), uuid.UUID(DEV_USER_ID)
        )
        assert project is not None
        assert project.status == "FAILED"

    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.projects_used == 0
    await engine.dispose()


@pytest.mark.asyncio
async def test_idempotent_replay_redispatches_queued_undispatched_job(
    tmp_path: Path,
) -> None:
    app, engine = await _make_app(tmp_path)
    dispatcher = _Dispatcher()
    app.state.job_dispatcher = dispatcher
    project_id, job_id = await _seed_project(app)
    async with app.state.session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        job.idempotency_key = "queued-retry-1"
        await session.commit()
    await EntitlementService(app.state.settings, app.state.session_factory).consume_project(
        _dev_user()
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects",
            json={
                "repo_url": "https://github.com/acme/demo",
                "template_type": "GEMASTIK",
                "text_notes": "Catatan",
            },
            headers={"Idempotency-Key": "queued-retry-1"},
        )

    assert resp.status_code == 202
    assert resp.json()["project_id"] == str(project_id)
    assert resp.json()["job_id"] == str(job_id)
    assert dispatcher.jobs == [job_id]
    async with app.state.session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.dispatched_at is not None
    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.projects_used == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_projects_and_jobs_are_owner_scoped(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(app, clerk_user_id="other-user")

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        project_resp = await client.get(f"/api/v1/projects/{project_id}")
        job_resp = await client.get(f"/api/v1/jobs/{job_id}")
        patch_resp = await client.patch(
            f"/api/v1/projects/{project_id}/sections/sec_1",
            json={"content": "Hack", "version": 0},
        )
        readme_resp = await client.patch(
            f"/api/v1/projects/{project_id}/readme",
            json={"content": "# Hack", "version": 0},
        )
        export_resp = await client.post(f"/api/v1/projects/{project_id}/exports")

    assert project_resp.status_code == 404
    assert job_resp.status_code == 404
    assert patch_resp.status_code == 404
    assert readme_resp.status_code == 404
    assert export_resp.status_code == 404
    assert project_resp.json()["error_code"] == "NOT_FOUND"
    await engine.dispose()


@pytest.mark.asyncio
async def test_job_status_reports_progress_and_terminal_state(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(app)
    async with app.state.session_factory() as session:
        await JobRepository(session).update_progress(job_id, "GENERATING_SECTIONS", 60)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(f"/api/v1/jobs/{job_id}")

    assert resp.status_code == 200
    assert resp.json() == {
        "job_id": str(job_id),
        "project_id": str(project_id),
        "status": "RUNNING",
        "step": "GENERATING_SECTIONS",
        "progress": 60,
        "error_code": None,
        "message": None,
        "result_available": False,
    }
    await engine.dispose()


@pytest.mark.asyncio
async def test_list_and_detail_projects(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(
        app,
        with_result=True,
        business_metrics={
            "target_users": "UMKM",
            "problem": "Manual",
            "solution": "Otomatis",
            "impact_metrics": [{"value": 5.0, "unit": "%", "source": "survei"}],
            "competitors": [],
            "assumptions": [],
        },
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        list_resp = await client.get("/api/v1/projects?page=1&page_size=10")
        detail_resp = await client.get(f"/api/v1/projects/{project_id}")

    assert list_resp.status_code == 200
    listed = list_resp.json()
    assert listed["total"] == 1
    assert listed["items"][0]["id"] == str(project_id)
    assert listed["items"][0]["status"] == "COMPLETED"
    assert listed["items"][0]["job_id"] == str(job_id)

    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["summary"]["id"] == str(project_id)
    assert detail["summary"]["job_id"] == str(job_id)
    assert detail["result"]["job_id"] == str(job_id)
    assert detail["section_drafts"] == {"sec_1": "Isi"}
    assert detail["section_versions"] == {"sec_1": 0}
    assert detail["readme_draft"] == "# Demo"
    assert detail["readme_version"] == 0
    assert detail["metrics"] == {"duration_ms": 10}
    assert detail["business_metrics"]["target_users"] == "UMKM"
    assert detail["business_metrics"]["impact_metrics"][0]["value"] == 5.0
    await engine.dispose()


@pytest.mark.asyncio
async def test_detail_tolerates_malformed_stored_business_metrics(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(
        app,
        with_result=True,
        business_metrics={"target_users": 5, "impact_metrics": "not-a-list"},
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        detail_resp = await client.get(f"/api/v1/projects/{project_id}")

    assert detail_resp.status_code == 200
    assert detail_resp.json()["business_metrics"] is None
    await engine.dispose()


@pytest.mark.asyncio
async def test_list_projects_returns_latest_job_id_per_project(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, first_job_id = await _seed_project(app, with_result=True)
    async with app.state.session_factory() as session:
        first_job = await JobRepository(session).get_by_id(first_job_id)
        assert first_job is not None
        first_job.created_at = datetime.now(UTC) - timedelta(minutes=1)
        await session.commit()
        user = await UserRepository(session).upsert_dev_user(uuid.UUID(DEV_USER_ID), "dev_user")
        second_job = await JobRepository(session).create(
            user.id,
            project_id=project_id,
            template_type="GEMASTIK",
            repo_url="https://github.com/acme/demo",
            payload={"text_notes": "Catatan kedua", "allowed_folders": ""},
        )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        list_resp = await client.get("/api/v1/projects?page=1&page_size=10")

    assert list_resp.status_code == 200
    item = list_resp.json()["items"][0]
    assert item["job_id"] == str(second_job.id)
    assert item["job_id"] != str(first_job_id)
    await engine.dispose()


@pytest.mark.asyncio
async def test_readme_draft_persists_with_optimistic_versions(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        first = await client.patch(
            f"/api/v1/projects/{project_id}/readme",
            json={"content": "# README baru", "version": 0},
        )
        stale = await client.patch(
            f"/api/v1/projects/{project_id}/readme",
            json={"content": "# README basi", "version": 0},
        )
        detail = await client.get(f"/api/v1/projects/{project_id}")

    assert first.status_code == 200
    assert first.json() == {"content": "# README baru", "version": 1}
    assert stale.status_code == 409
    assert stale.json()["error_code"] == "CONFLICT"
    assert detail.status_code == 200
    assert detail.json()["readme_draft"] == "# README baru"
    assert detail.json()["readme_version"] == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_readme_draft_falls_back_to_generated_readme(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(f"/api/v1/projects/{project_id}")

    assert resp.status_code == 200
    assert resp.json()["readme_draft"] == "# Demo"
    assert resp.json()["readme_version"] == 0
    await engine.dispose()


@pytest.mark.asyncio
async def test_detail_conflicts_until_result_exists(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(f"/api/v1/projects/{project_id}")

    assert resp.status_code == 409
    assert resp.json()["error_code"] == "CONFLICT"
    await engine.dispose()


@pytest.mark.asyncio
async def test_section_draft_version_conflict(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        first = await client.patch(
            f"/api/v1/projects/{project_id}/sections/sec_1",
            json={"content": "Final", "version": 0},
        )
        stale = await client.patch(
            f"/api/v1/projects/{project_id}/sections/sec_1",
            json={"content": "Stale", "version": 0},
        )
        async with app.state.session_factory() as session:
            persisted = await ProjectRepository(session).get_section(project_id, "sec_1")
            assert persisted is not None
            assert persisted.content == "Final"
            assert persisted.version == 1
        second = await client.patch(
            f"/api/v1/projects/{project_id}/sections/sec_1",
            json={"content": "Final 2", "version": 1},
        )
        detail = await client.get(f"/api/v1/projects/{project_id}")

    assert first.status_code == 200
    assert first.json() == {"section_id": "sec_1", "content": "Final", "version": 1}
    assert stale.status_code == 409
    assert stale.json()["error_code"] == "CONFLICT"
    assert second.status_code == 200
    assert second.json()["version"] == 2
    assert detail.status_code == 200
    assert detail.json()["section_drafts"] == {"sec_1": "Final 2"}
    assert detail.json()["section_versions"] == {"sec_1": 2}
    await engine.dispose()


@pytest.mark.asyncio
async def test_missing_section_returns_not_found(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.patch(
            f"/api/v1/projects/{project_id}/sections/missing_section",
            json={"content": "Teks", "version": 0},
        )

    assert resp.status_code == 404
    assert resp.json()["error_code"] == "NOT_FOUND"
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_returns_signed_urls_and_consumes_quota(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)
    publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="https://storage.example.com/proposal.pdf?sig=1",
            readme_url="https://storage.example.com/README.md?sig=2",
        )
    )
    app.state.export_storage.publish = publish

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/exports")

    assert resp.status_code == 200
    assert resp.json() == {
        "download_urls": {
            "pdf_url": "https://storage.example.com/proposal.pdf?sig=1",
            "readme_url": "https://storage.example.com/README.md?sig=2",
            "pdf_filename": "",
            "readme_filename": "",
        }
    }
    request = publish.await_args.args[0]
    assert request.job_id == str(job_id)
    assert request.project_title == "acme/demo"
    assert request.business_sections[0].content == "Isi"
    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.exports_used == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_export_idempotency_key_replays_single_export(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)
    publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="https://storage.example.com/proposal.pdf?sig=1",
            readme_url="https://storage.example.com/README.md?sig=2",
            pdf_filename="Demo_GEMASTIK.pdf",
            readme_filename="Demo_GEMASTIK_README.md",
        )
    )
    app.state.export_storage.publish = publish
    headers = {"Idempotency-Key": "export-idem-1"}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        first = await client.post(f"/api/v1/projects/{project_id}/exports", headers=headers)
        second = await client.post(f"/api/v1/projects/{project_id}/exports", headers=headers)

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json() == second.json()
    assert first.json()["download_urls"]["pdf_filename"] == "Demo_GEMASTIK.pdf"
    assert publish.await_count == 1
    usage = await EntitlementService(app.state.settings, app.state.session_factory).usage(
        _dev_user()
    )
    assert usage.exports_used == 1
    await engine.dispose()


@pytest.mark.asyncio
async def test_inngest_serve_endpoint_responds(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/inngest")

    assert resp.status_code == 200
    assert resp.json()["function_count"] == 1
    await engine.dispose()


def _mock_audit(app: FastAPI) -> AsyncMock:
    mock = AsyncMock(return_value={"sec_1": (85.0, "Baik.")})
    app.state.llm = type("LLM", (), {"audit_sections": mock})()
    return mock


@pytest.mark.asyncio
async def test_audit_endpoint_persists_verdict(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    async with app.state.session_factory() as session:
        section = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert section is not None
        section.content = "Kalimat bukti proyek. " * 80
        await session.commit()
    _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert resp.status_code == 200
    body = resp.json()
    assert body["sections"][0]["section_id"] == "sec_1"
    assert body["sections"][0]["status"] == "PASSED"
    assert body["sections"][0]["score"] == 85.0
    assert body["sections"][0]["fresh"] is True

    async with app.state.session_factory() as session:
        section = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert section is not None
        assert section.audit_result is not None
        assert section.audit_result["status"] == "PASSED"


@pytest.mark.asyncio
async def test_audit_endpoint_materializes_missing_sections(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=False)
    async with app.state.session_factory() as session:
        repo = ProjectRepository(session)
        result = _generate_result(str(uuid.uuid4())).model_dump(mode="json")
        result["job_id"] = str(uuid.uuid4())
        await repo.set_result(project_id, result, {"duration_ms": 1}, "COMPLETED")
    _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert resp.status_code == 200
    async with app.state.session_factory() as session:
        assert await ProjectRepository(session).get_section(project_id, "sec_1") is not None


@pytest.mark.asyncio
async def test_audit_endpoint_rejects_more_than_six_sections(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            f"/api/v1/projects/{project_id}/audit",
            json={"section_ids": [f"sec_{index}" for index in range(7)]},
        )

    assert resp.status_code == 400
    assert resp.json()["error_code"] == "INVALID_INPUT"


@pytest.mark.asyncio
async def test_audit_endpoint_rejects_foreign_project(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, clerk_user_id="other_user", with_result=True)
    _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_audit_endpoint_keeps_prior_audit_on_llm_failure(tmp_path: Path) -> None:
    from app.core.exceptions import AppError, ErrorCode

    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    _mock_audit(app)
    app.state.llm.audit_sections.side_effect = AppError(
        502, ErrorCode.AUDIT_UNAVAILABLE, "Audit model unavailable."
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert resp.status_code == 502
    assert resp.json()["error_code"] == "AUDIT_UNAVAILABLE"
    async with app.state.session_factory() as session:
        section = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert section is not None
        assert section.audit_result is None


async def _seed_passing_audit(
    app: FastAPI, project_id: uuid.UUID, content: str | None = None
) -> str:
    from app.services.section_audit import build_section_audit

    async with app.state.session_factory() as session:
        repo = ProjectRepository(session)
        section = await repo.get_section(project_id, "sec_1")
        assert section is not None
        if content is not None:
            section.content = content
            await session.commit()
        audit = build_section_audit(
            "sec_1",
            section.content,
            88.0,
            "",
            [],
            datetime.now(UTC),
        )
        await repo.set_section_audit(project_id, "sec_1", audit.model_dump(mode="json"))
        return section.content


@pytest.mark.asyncio
async def test_export_blocks_when_audit_missing(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/exports")

    assert resp.status_code == 409
    assert resp.json()["error_code"] == "AUDIT_REQUIRED"
    assert "Bab 1" in resp.json()["message"]
    assert "sec_1" not in resp.json()["message"]


@pytest.mark.asyncio
async def test_export_blocks_when_audit_is_stale(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)
    async with app.state.session_factory() as session:
        repo = ProjectRepository(session)
        section = await repo.get_section(project_id, "sec_1")
        assert section is not None
        section.content = "Isi berubah."
        await session.commit()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/exports")

    assert resp.status_code == 409
    assert resp.json()["error_code"] == "AUDIT_REQUIRED"


@pytest.mark.asyncio
async def test_export_uses_saved_readme_draft(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)
    async with app.state.session_factory() as session:
        repo = ProjectRepository(session)
        project = await repo.get_for_user(project_id, uuid.UUID(DEV_USER_ID))
        assert project is not None
        await repo.update_readme_draft(project_id, project.user_id, "# README manual", 0)

    publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="https://storage.example.com/proposal.pdf",
            readme_url="https://storage.example.com/README.md",
        )
    )
    app.state.export_storage.publish = publish

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/exports")

    assert resp.status_code == 200
    assert publish.await_args.args[0].technical_readme == "# README manual"


@pytest.mark.asyncio
async def test_legacy_export_blocks_tampered_content(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/export",
            params={"acknowledge_unverified": "true"},
            json={
                "job_id": str(job_id),
                "template_type": "GEMASTIK",
                "project_title": "acme/demo",
                "technical_readme": "# Demo",
                "business_sections": [
                    {"section_id": "sec_1", "title": "Bab 1", "content": "Isi palsu."}
                ],
            },
        )

    assert resp.status_code == 409
    assert resp.json()["error_code"] == "AUDIT_REQUIRED"


@pytest.mark.asyncio
async def test_legacy_export_rejects_unknown_job_id(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": str(uuid.uuid4()),
                "template_type": "GEMASTIK",
                "project_title": "acme/demo",
                "technical_readme": "# Demo",
                "business_sections": [
                    {"section_id": "sec_1", "title": "Bab 1", "content": "Isi palsu."}
                ],
            },
        )

    assert resp.status_code == 409
    assert resp.json()["error_code"] == "AUDIT_REQUIRED"


@pytest.mark.asyncio
async def test_legacy_export_allows_matching_audited_content(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, job_id = await _seed_project(app, with_result=True)
    content = await _seed_passing_audit(app, project_id)
    publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="https://storage.example.com/proposal.pdf",
            readme_url="https://storage.example.com/README.md",
        )
    )
    app.state.export_storage.publish = publish

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": str(job_id),
                "template_type": "GEMASTIK",
                "project_title": "acme/demo",
                "technical_readme": "# Demo",
                "business_sections": [
                    {"section_id": "sec_1", "title": "Bab 1", "content": content}
                ],
            },
        )

    assert resp.status_code == 200
    assert resp.json()["download_urls"]["pdf_url"].endswith("proposal.pdf")


@pytest.mark.asyncio
async def test_audit_endpoint_rejects_unknown_section(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            f"/api/v1/projects/{project_id}/audit",
            json={"section_ids": ["missing_section"]},
        )

    assert resp.status_code == 404
    assert resp.json()["error_code"] == "NOT_FOUND"


@pytest.mark.asyncio
async def test_audit_failure_preserves_prior_passing_audit(tmp_path: Path) -> None:
    from app.core.exceptions import AppError, ErrorCode

    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    await _seed_passing_audit(app, project_id)
    async with app.state.session_factory() as session:
        before = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert before is not None
        prior = dict(before.audit_result or {})
        before.content = "Isi berubah sehingga audit lama kedaluwarsa."
        await session.commit()

    _mock_audit(app)
    app.state.llm.audit_sections.side_effect = AppError(
        502, ErrorCode.AUDIT_UNAVAILABLE, "Audit model unavailable."
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert resp.status_code == 502
    async with app.state.session_factory() as session:
        after = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert after is not None
        assert after.audit_result == prior


@pytest.mark.asyncio
async def test_audit_reuses_fresh_result_without_calling_llm(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    async with app.state.session_factory() as session:
        section = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert section is not None
        section.content = "Kalimat bukti proyek. " * 80
        await session.commit()
    mock = _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        first = await client.post(f"/api/v1/projects/{project_id}/audit", json={})
        second = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["sections"][0]["score"] == 85.0
    assert second.json()["sections"][0]["score"] == 85.0
    assert mock.await_count == 1


@pytest.mark.asyncio
async def test_export_allows_acknowledged_unverified_sections(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    publish = AsyncMock(
        return_value=DownloadUrls(
            pdf_url="https://storage.example.com/proposal.pdf",
            readme_url="https://storage.example.com/README.md",
        )
    )
    app.state.export_storage.publish = publish

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        blocked = await client.post(f"/api/v1/projects/{project_id}/exports")
        allowed = await client.post(
            f"/api/v1/projects/{project_id}/exports",
            params={"acknowledge_unverified": "true"},
        )

    assert blocked.status_code == 409
    assert "Bab 1" in blocked.json()["message"]
    assert allowed.status_code == 200
    assert publish.await_count == 1


@pytest.mark.asyncio
async def test_section_context_is_saved_and_used_by_audit(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    mock = _mock_audit(app)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        saved = await client.patch(
            f"/api/v1/projects/{project_id}/sections/sec_1/context",
            json={"context": "Referensi: laporan internal 2026."},
        )
        detail = await client.get(f"/api/v1/projects/{project_id}")
        audited = await client.post(f"/api/v1/projects/{project_id}/audit", json={})

    assert saved.status_code == 200
    assert saved.json()["context"] == "Referensi: laporan internal 2026."
    assert detail.json()["section_contexts"]["sec_1"] == "Referensi: laporan internal 2026."
    assert audited.status_code == 200
    assert mock.await_args.kwargs["contexts"]["sec_1"] == "Referensi: laporan internal 2026."


@pytest.mark.asyncio
async def test_rewrite_section_returns_new_markdown(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    app.state.llm = type(
        "LLM",
        (),
        {"rewrite_section": AsyncMock(return_value="Teks yang lebih runtut.")},
    )()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/sections/sec_1/rewrite")

    assert resp.status_code == 200
    assert resp.json() == {"section_id": "sec_1", "content": "Teks yang lebih runtut."}


@pytest.mark.asyncio
async def test_rewrite_section_rejects_empty_draft(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    async with app.state.session_factory() as session:
        section = await ProjectRepository(session).get_section(project_id, "sec_1")
        assert section is not None
        section.content = "   "
        await session.commit()
    app.state.llm = type("LLM", (), {"rewrite_section": AsyncMock()})()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/sections/sec_1/rewrite")

    assert resp.status_code == 400
    assert resp.json()["error_code"] == "INVALID_INPUT"


@pytest.mark.asyncio
async def test_rewrite_section_maps_llm_failure_to_502(tmp_path: Path) -> None:
    from app.core.exceptions import AppError, ErrorCode

    app, engine = await _make_app(tmp_path)
    project_id, _ = await _seed_project(app, with_result=True)
    app.state.llm = type(
        "LLM",
        (),
        {
            "rewrite_section": AsyncMock(
                side_effect=AppError(502, ErrorCode.REWRITE_UNAVAILABLE, "Rewrite unavailable.")
            )
        },
    )()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(f"/api/v1/projects/{project_id}/sections/sec_1/rewrite")

    assert resp.status_code == 502
    assert resp.json()["error_code"] == "REWRITE_UNAVAILABLE"


@pytest.mark.asyncio
async def test_export_proxy_rejects_untrusted_host(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(
            "/api/v1/exports/download",
            params={"url": "https://evil.example/file.pdf", "filename": "x.pdf"},
        )

    assert resp.status_code == 400
    assert resp.json()["error_code"] == "INVALID_INPUT"


@pytest.mark.asyncio
async def test_export_proxy_streams_with_attachment_filename(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app, engine = await _make_app(tmp_path)

    class _FakeResponse:
        status_code = 200
        content = b"%PDF-1.4"
        headers = {"content-type": "application/pdf"}

    async def _fake_fetch(url: str) -> _FakeResponse:
        del url
        return _FakeResponse()

    monkeypatch.setattr("app.api.routes.projects._fetch_remote_export", _fake_fetch)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(
            "/api/v1/exports/download",
            params={
                "url": "https://store.public.blob.vercel-storage.com/exports/file.pdf",
                "filename": "NewsBit_GEMASTIK.pdf",
            },
        )

    assert resp.status_code == 200
    assert resp.headers["content-disposition"] == 'attachment; filename="NewsBit_GEMASTIK.pdf"'
    assert resp.content == b"%PDF-1.4"


@pytest.mark.asyncio
async def test_export_proxy_encodes_unicode_attachment_filename(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app, engine = await _make_app(tmp_path)

    class _FakeResponse:
        status_code = 200
        content = b"%PDF-1.4"
        headers = {"content-type": "application/pdf"}

    async def _fake_fetch(url: str) -> _FakeResponse:
        del url
        return _FakeResponse()

    monkeypatch.setattr("app.api.routes.projects._fetch_remote_export", _fake_fetch)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(
            "/api/v1/exports/download",
            params={
                "url": "https://store.public.blob.vercel-storage.com/exports/file.pdf",
                "filename": "KupasKontrak – AI Legal Assistant_GEMASTIK.pdf",
            },
        )

    assert resp.status_code == 200
    disposition = resp.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="')
    assert "filename*=UTF-8''KupasKontrak%20%E2%80%93%20AI%20Legal%20Assistant_GEMASTIK.pdf" in (
        disposition
    )
    disposition.encode("latin-1")
    assert resp.content == b"%PDF-1.4"
