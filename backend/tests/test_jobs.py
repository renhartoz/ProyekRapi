import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import pytest
from inngest import Event
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.base import Base
from app.db.models import DocumentChunk, Job, JobEvent, ProjectSection
from app.db.repositories import (
    JobRepository,
    ProjectRepository,
    UsageEventRepository,
    UserRepository,
)
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ProjectMetrics
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
)
from app.schemas.projects import JobStep
from app.services.jobs import (
    FreshJobRunningError,
    InlineDispatcher,
    InngestDispatcher,
    JobTimeoutError,
    run_job,
)
from app.worker.inngest_functions import build_inngest_bundle


@pytest.fixture
async def session_factory():
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory
    await engine.dispose()


def _result(job_id: str = "job_pipeline1") -> GenerateProjectResponse:
    return GenerateProjectResponse(
        job_id=job_id,
        status="COMPLETED",
        overall_confidence=91.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(scanned_files_count=2, safe_files=["src/app.py"]),
        audio_transcript="",
        outputs=ProjectOutputs(
            technical_readme="# Demo",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1",
                    content="Isi bab satu",
                    confidence_score=92.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note=None,
                )
            ],
        ),
    )


class _Pipeline:
    def __init__(
        self,
        result: GenerateProjectResponse | None = None,
        error: Exception | None = None,
        delay: float = 0.0,
    ) -> None:
        self.result = result or _result()
        self.error = error
        self.delay = delay
        self.calls = 0
        self.progress: list[tuple[JobStep, int]] = []
        self.kwargs: dict[str, object] = {}
        self.facts: RepoFacts | None = None
        self.taken: list[uuid.UUID] = []

    def take_facts(self, job_id: uuid.UUID) -> RepoFacts | None:
        self.taken.append(job_id)
        facts = self.facts
        self.facts = None
        return facts

    async def generate(self, **kwargs) -> GenerateProjectResponse:
        self.calls += 1
        self.kwargs = dict(kwargs)
        callback = kwargs.get("progress_callback")
        if callback is not None:
            for step, progress in (
                (JobStep.SCANNING, 5),
                (JobStep.EMBEDDING, 45),
                (JobStep.GENERATING_SECTIONS, 80),
                (JobStep.PERSISTING, 97),
            ):
                callback(step, progress)
                self.progress.append((step, progress))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error is not None:
            raise self.error
        return self.result


async def _seed(session_factory, *, queued: bool = True):
    async with session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id("user_1")
        project = await ProjectRepository(session).create(
            user.id,
            "acme/demo",
            repo_url="https://github.com/acme/demo",
            template_type="GEMASTIK",
        )
        job = await JobRepository(session).create(
            user.id,
            project_id=project.id,
            template_type="GEMASTIK",
            repo_url="https://github.com/acme/demo",
            payload={"text_notes": "Catatan", "allowed_folders": ""},
        )
        return user.id, project.id, job.id


@pytest.mark.asyncio
async def test_run_job_parses_business_metrics_from_payload(session_factory) -> None:
    async with session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id("user_metrics")
        project = await ProjectRepository(session).create(
            user.id,
            "acme/metrics",
            repo_url="https://github.com/acme/metrics",
            template_type="GEMASTIK",
        )
        job = await JobRepository(session).create(
            user.id,
            project_id=project.id,
            template_type="GEMASTIK",
            repo_url="https://github.com/acme/metrics",
            payload={
                "text_notes": "Catatan",
                "metrics": {
                    "target_users": "UMKM",
                    "problem": "Manual",
                    "solution": "Otomatis",
                    "impact_metrics": [
                        {"value": 12.5, "unit": "%", "source": "survei"},
                    ],
                    "competitors": ["Contoh"],
                    "assumptions": ["Belum divalidasi"],
                },
            },
        )

    pipeline = _Pipeline()
    await run_job(job.id, session_factory=session_factory, pipeline=pipeline)

    business_metrics = pipeline.kwargs["business_metrics"]
    assert isinstance(business_metrics, ProjectMetrics)
    assert business_metrics.target_users == "UMKM"
    assert business_metrics.impact_metrics[0].value == 12.5


@pytest.mark.asyncio
async def test_run_job_persists_result_sections_events_and_progress(session_factory) -> None:
    _, project_id, job_id = await _seed(session_factory)
    async with session_factory() as session:
        session.add(
            DocumentChunk(
                project_id=project_id,
                job_id=job_id,
                source="src/app.py",
                kind="code",
                content="APP = 1",
                embedding=[0.0] * 768,
            )
        )
        await session.commit()

    pipeline = _Pipeline()
    pipeline.facts = RepoFacts(repo="acme/demo", language="Python", tech_stack=["FastAPI"])
    await run_job(job_id, session_factory=session_factory, pipeline=pipeline)
    assert pipeline.kwargs["project_id"] == project_id
    assert pipeline.kwargs["job_id"] == job_id

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        project = await ProjectRepository(session).get_by_id(project_id)
        assert job is not None and project is not None
        assert job.status == "COMPLETED"
        assert job.step == "COMPLETED"
        assert job.progress == 100
        assert job.result_available is True
        assert job.result is not None
        assert job.result["job_id"] == str(job_id)
        assert job.metrics is not None
        assert job.metrics["autonomy_mode"] == "AUGMENT"
        assert project.status == "COMPLETED"
        assert project.result is not None
        assert project.metrics is not None
        assert project.facts is not None
        assert project.facts["repo"] == "acme/demo"
        assert project.facts["tech_stack"] == ["FastAPI"]

        sections = list(
            (
                await session.execute(
                    select(ProjectSection).where(ProjectSection.project_id == project_id)
                )
            )
            .scalars()
            .all()
        )
        assert [(section.section_id, section.content) for section in sections] == [
            ("sec_1", "Isi bab satu")
        ]

        events = list(
            (
                await session.execute(
                    select(JobEvent).where(JobEvent.job_id == job_id).order_by(JobEvent.created_at)
                )
            )
            .scalars()
            .all()
        )
        assert [event.event_type for event in events] == [
            "job.started",
            "job.progress",
            "job.progress",
            "job.progress",
            "job.progress",
            "job.completed",
        ]
        assert events[1].payload == {"step": "SCANNING", "progress": 5}

        chunks = list(
            (await session.execute(select(DocumentChunk).where(DocumentChunk.job_id == job_id)))
            .scalars()
            .all()
        )
        assert chunks == []


@pytest.mark.asyncio
async def test_run_job_failure_drops_pending_facts(session_factory) -> None:
    _, project_id, job_id = await _seed(session_factory)
    failing = _Pipeline(error=AppError(503, ErrorCode.INTERNAL_SERVER_ERROR, "Sementara."))
    failing.facts = RepoFacts(repo="acme/demo", language="Python", tech_stack=["FastAPI"])

    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    assert failing.taken == [job_id]
    assert failing.take_facts(job_id) is None

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        project = await ProjectRepository(session).get_by_id(project_id)
        assert job is not None and project is not None
        assert job.status == "FAILED"
        assert job.retryable is True
        assert project.facts is None


@pytest.mark.asyncio
async def test_run_job_drops_facts_when_generation_fails(session_factory) -> None:
    _, _, job_id = await _seed(session_factory)
    failing = _Pipeline(error=AppError(400, ErrorCode.MISSING_CONTEXT, "Konteks kosong."))
    failing.facts = RepoFacts(repo="acme/demo", language="Python")

    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    assert failing.taken == [job_id]


@pytest.mark.asyncio
async def test_run_job_does_not_retry_deterministic_4xx_failure(session_factory) -> None:
    _, project_id, job_id = await _seed(session_factory)
    failing = _Pipeline(error=AppError(400, ErrorCode.MISSING_CONTEXT, "Konteks kosong."))
    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        project = await ProjectRepository(session).get_by_id(project_id)
        assert job is not None and project is not None
        assert job.status == "FAILED"
        assert job.step == "FAILED"
        assert job.error_code == "MISSING_CONTEXT"
        assert job.message == "Konteks kosong."
        assert job.result_available is False
        assert job.retryable is False
        assert project.status == "FAILED"

    await run_job(job_id, session_factory=session_factory, pipeline=failing)
    assert failing.calls == 1


@pytest.mark.asyncio
async def test_run_job_retries_transient_5xx_failure(session_factory) -> None:
    _, _, job_id = await _seed(session_factory)
    failing = _Pipeline(error=AppError(503, ErrorCode.INTERNAL_SERVER_ERROR, "Sementara."))
    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "FAILED"
        assert job.retryable is True

    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)
    assert failing.calls == 2

    success = _Pipeline()
    await run_job(job_id, session_factory=session_factory, pipeline=success)
    await run_job(job_id, session_factory=session_factory, pipeline=success)
    assert success.calls == 1


@pytest.mark.asyncio
async def test_idempotency_key_is_unique_per_user(session_factory) -> None:
    user_id, _, _ = await _seed(session_factory)
    async with session_factory() as session:
        repo = JobRepository(session)
        await repo.create(user_id, template_type="GEMASTIK", idempotency_key="same-key")
        with pytest.raises(IntegrityError):
            await repo.create(user_id, template_type="GEMASTIK", idempotency_key="same-key")
        await session.rollback()


@pytest.mark.asyncio
async def test_stale_running_job_is_reclaimed_and_fresh_running_job_is_not(
    session_factory,
) -> None:
    _, _, job_id = await _seed(session_factory)
    async with session_factory() as session:
        await session.execute(
            update(Job)
            .where(Job.id == job_id)
            .values(
                status="RUNNING",
                error_code="OLD",
                message="Old error",
                updated_at=datetime.now(UTC) - timedelta(minutes=10),
            )
        )
        await session.commit()

    pipeline = _Pipeline()
    await run_job(job_id, session_factory=session_factory, pipeline=pipeline, stale_seconds=300)
    assert pipeline.calls == 1

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "COMPLETED"
        assert job.error_code is None
        assert job.message is None

    _, _, fresh_job_id = await _seed(session_factory)
    async with session_factory() as session:
        await session.execute(
            update(Job)
            .where(Job.id == fresh_job_id)
            .values(status="RUNNING", updated_at=datetime.now(UTC))
        )
        await session.commit()

    fresh_pipeline = _Pipeline()
    with pytest.raises(FreshJobRunningError):
        await run_job(
            fresh_job_id,
            session_factory=session_factory,
            pipeline=fresh_pipeline,
            stale_seconds=300,
        )
    assert fresh_pipeline.calls == 0

    async with session_factory() as session:
        fresh_job = await JobRepository(session).get_by_id(fresh_job_id)
        assert fresh_job is not None
        assert fresh_job.status == "RUNNING"


@pytest.mark.asyncio
async def test_concurrent_dispatch_claims_job_once(session_factory) -> None:
    _, _, job_id = await _seed(session_factory)
    pipeline = _Pipeline(delay=0.05)
    await asyncio.gather(
        run_job(job_id, session_factory=session_factory, pipeline=pipeline),
        run_job(job_id, session_factory=session_factory, pipeline=pipeline),
    )
    assert pipeline.calls == 1


@pytest.mark.asyncio
async def test_inline_dispatcher_runs_job_to_completion(session_factory) -> None:
    _, _, job_id = await _seed(session_factory)
    dispatcher = InlineDispatcher(session_factory, _Pipeline())
    await dispatcher.dispatch(job_id)
    await dispatcher.wait_for_completion()

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "COMPLETED"


@pytest.mark.asyncio
async def test_inngest_dispatcher_sends_idempotent_event() -> None:
    sent: list[Event] = []

    class _Client:
        async def send(self, event: Event) -> list[str]:
            sent.append(event)
            return ["evt_1"]

    job_id = uuid.uuid4()
    await InngestDispatcher(_Client()).dispatch(job_id)
    assert len(sent) == 1
    assert sent[0].id == f"job-{job_id}"
    assert sent[0].name == "proyekrapi/job.requested"
    assert sent[0].data == {"job_id": str(job_id)}


@pytest.mark.asyncio
async def test_persistence_failure_leaves_job_non_completed(
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, _, job_id = await _seed(session_factory)

    async def failing_set_result(*_args, **_kwargs) -> None:
        raise RuntimeError("project persistence failed")

    monkeypatch.setattr(ProjectRepository, "set_result", failing_set_result)
    with pytest.raises(RuntimeError):
        await run_job(job_id, session_factory=session_factory, pipeline=_Pipeline())

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "RUNNING"
        assert job.status != "COMPLETED"
        assert job.retryable is True


@pytest.mark.asyncio
async def test_progress_persistence_error_does_not_hang_worker(
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, _, job_id = await _seed(session_factory)

    async def failing_update_progress(*_args, **_kwargs) -> None:
        raise RuntimeError("progress database unavailable")

    monkeypatch.setattr(JobRepository, "update_progress", failing_update_progress)
    await asyncio.wait_for(
        run_job(job_id, session_factory=session_factory, pipeline=_Pipeline()),
        timeout=5,
    )

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "COMPLETED"


async def _attach_usage(session_factory, user_id, job_id) -> uuid.UUID:
    async with session_factory() as session:
        event = await UsageEventRepository(session).record(user_id, "project")
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        job.payload = {**(job.payload or {}), "usage_event_id": str(event.id)}
        await session.commit()
        return event.id


@pytest.mark.asyncio
async def test_terminal_failure_refunds_exact_usage_event_idempotently(session_factory) -> None:
    user_id, _, job_id = await _seed(session_factory)
    refunded_event_id = await _attach_usage(session_factory, user_id, job_id)
    async with session_factory() as session:
        await UsageEventRepository(session).record(user_id, "project")

    failing = _Pipeline(error=AppError(400, ErrorCode.MISSING_CONTEXT, "Konteks kosong."))
    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    async with session_factory() as session:
        usage = await UsageEventRepository(session).count(user_id, "project")
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.retryable is False
        events = list(
            (
                await session.execute(
                    select(JobEvent).where(JobEvent.job_id == job_id).order_by(JobEvent.created_at)
                )
            )
            .scalars()
            .all()
        )
    assert usage == 1
    assert any(event.event_type == "job.refunded" for event in events)
    assert refunded_event_id is not None

    await run_job(job_id, session_factory=session_factory, pipeline=failing)
    async with session_factory() as session:
        assert await UsageEventRepository(session).count(user_id, "project") == 1


@pytest.mark.asyncio
async def test_retryable_failure_keeps_usage_for_retry(session_factory) -> None:
    user_id, _, job_id = await _seed(session_factory)
    await _attach_usage(session_factory, user_id, job_id)

    failing = _Pipeline(error=AppError(503, ErrorCode.INTERNAL_SERVER_ERROR, "Sementara."))
    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.retryable is True
        assert await UsageEventRepository(session).count(user_id, "project") == 1


@pytest.mark.asyncio
async def test_time_budget_marks_failed_non_retryable_and_refunds(session_factory) -> None:
    user_id, _, job_id = await _seed(session_factory)
    await _attach_usage(session_factory, user_id, job_id)
    ticks = iter([0.0, 999.0])

    with pytest.raises(JobTimeoutError):
        await run_job(
            job_id,
            session_factory=session_factory,
            pipeline=_Pipeline(),
            max_seconds=180,
            clock=lambda: next(ticks),
        )

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "FAILED"
        assert job.error_code == ErrorCode.JOB_TIMEOUT.value
        assert job.retryable is False
        assert await UsageEventRepository(session).count(user_id, "project") == 0


@pytest.mark.asyncio
async def test_run_job_marks_unexpected_failure_with_generic_message(session_factory) -> None:
    _, _, job_id = await _seed(session_factory)
    with pytest.raises(RuntimeError):
        await run_job(
            job_id,
            session_factory=session_factory,
            pipeline=_Pipeline(error=RuntimeError("secret token leaked")),
        )

    async with session_factory() as session:
        job = await JobRepository(session).get_by_id(job_id)
        assert job is not None
        assert job.status == "FAILED"
        assert job.error_code == ErrorCode.INTERNAL_SERVER_ERROR.value
        assert job.message == "Job failed while generating the project."
        assert job.retryable is True
        assert "secret token" not in (job.message or "")


def test_inngest_function_caps_concurrent_project_jobs() -> None:
    settings = Settings(_env_file=None, job_max_seconds=300)
    _, functions = build_inngest_bundle(settings, None, MagicMock())

    config = functions[0].get_config("https://api.example.com/api/inngest")

    assert config.main.concurrency is not None
    assert [(item.limit, item.scope) for item in config.main.concurrency] == [(5, "fn")]


def test_inngest_concurrency_is_configurable() -> None:
    settings = Settings(_env_file=None, job_concurrency=3)
    _, functions = build_inngest_bundle(settings, None, MagicMock())

    config = functions[0].get_config("https://api.example.com/api/inngest")

    assert config.main.concurrency is not None
    assert [item.limit for item in config.main.concurrency] == [3]
