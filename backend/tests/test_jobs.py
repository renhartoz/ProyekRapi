import asyncio
import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.exceptions import AppError, ErrorCode
from app.db.base import Base
from app.db.models import DocumentChunk, JobEvent, ProjectSection
from app.db.repositories import JobRepository, ProjectRepository, UserRepository
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
)
from app.schemas.projects import JobStep
from app.services.jobs import InlineDispatcher, InngestDispatcher, run_job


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

    async def generate(self, **kwargs) -> GenerateProjectResponse:
        self.calls += 1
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
    await run_job(job_id, session_factory=session_factory, pipeline=pipeline)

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
async def test_run_job_marks_failure_and_is_idempotent_after_completion(session_factory) -> None:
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
        assert project.status == "FAILED"

    with pytest.raises(AppError):
        await run_job(job_id, session_factory=session_factory, pipeline=failing)
    assert failing.calls == 2

    success = _Pipeline()
    await run_job(job_id, session_factory=session_factory, pipeline=success)
    await run_job(job_id, session_factory=session_factory, pipeline=success)
    assert success.calls == 1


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
    sent: list[dict[str, object]] = []

    class _Client:
        async def send(self, event: dict[str, object]) -> list[str]:
            sent.append(event)
            return ["evt_1"]

    job_id = uuid.uuid4()
    await InngestDispatcher(_Client()).dispatch(job_id)
    assert sent == [
        {
            "id": f"job-{job_id}",
            "name": "proyekrapi/job.requested",
            "data": {"job_id": str(job_id)},
        }
    ]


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
        assert "secret token" not in (job.message or "")
