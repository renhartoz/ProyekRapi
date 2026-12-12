import asyncio
import logging
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Protocol

from inngest import Inngest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.exceptions import AppError, ErrorCode
from app.db.models import DocumentChunk
from app.db.repositories import JobEventRepository, JobRepository, ProjectRepository
from app.schemas.project import TemplateType
from app.schemas.projects import JobStep
from app.services.pipeline import ProjectPipeline

logger = logging.getLogger(__name__)

JOB_REQUESTED_EVENT = "proyekrapi/job.requested"


class FreshJobRunningError(RuntimeError):
    def __init__(self, job_id: uuid.UUID) -> None:
        self.job_id = job_id
        super().__init__(f"Job {job_id} is still running and cannot be reclaimed yet.")


class JobDispatcher(Protocol):
    async def dispatch(self, job_id: uuid.UUID) -> None: ...


class InngestDispatcher:
    def __init__(self, client: Inngest) -> None:
        self._client = client

    async def dispatch(self, job_id: uuid.UUID) -> None:
        await self._client.send(
            {
                "id": f"job-{job_id}",
                "name": JOB_REQUESTED_EVENT,
                "data": {"job_id": str(job_id)},
            }
        )


class InlineDispatcher:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] | None,
        pipeline: ProjectPipeline,
        stale_seconds: int = 300,
    ) -> None:
        self._session_factory = session_factory
        self._pipeline = pipeline
        self._stale_seconds = stale_seconds
        self._tasks: set[asyncio.Task[None]] = set()

    async def dispatch(self, job_id: uuid.UUID) -> None:
        if self._session_factory is None:
            logger.warning("Inline job dispatch skipped without a database session factory")
            return
        task = asyncio.create_task(self._run(job_id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _run(self, job_id: uuid.UUID) -> None:
        try:
            await run_job(
                job_id,
                session_factory=self._session_factory,
                pipeline=self._pipeline,
                stale_seconds=self._stale_seconds,
            )
        except Exception:
            logger.exception("Inline job failed for job_id=%s", job_id)

    async def wait_for_completion(self) -> None:
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)


async def run_job(
    job_id: uuid.UUID,
    *,
    session_factory: async_sessionmaker[AsyncSession],
    pipeline: ProjectPipeline,
    stale_seconds: int = 300,
) -> None:
    stale_before = datetime.now(UTC) - timedelta(seconds=max(0, stale_seconds))
    async with session_factory() as session:
        job, reason = await JobRepository(session).claim(job_id, stale_before)
        if reason == "fresh_running":
            raise FreshJobRunningError(job_id)
        if job is None:
            return
        if job.project_id is None:
            await JobRepository(session).fail(
                job_id,
                ErrorCode.INTERNAL_SERVER_ERROR.value,
                "Job has no project.",
            )
            return
        project_id = job.project_id
        repo_url = job.repo_url or ""
        template_type = TemplateType(job.template_type or TemplateType.GEMASTIK.value)
        payload = job.payload or {}
        await ProjectRepository(session).set_status(project_id, "RUNNING")
        await JobEventRepository(session).record(job_id, "job.started", {"status": "RUNNING"})

    started_at = time.monotonic()
    progress_queue: asyncio.Queue[tuple[JobStep, int] | None] = asyncio.Queue()

    async def apply_progress() -> None:
        while True:
            item = await progress_queue.get()
            try:
                if item is None:
                    return
                step, progress = item
                async with session_factory() as progress_session:
                    await JobRepository(progress_session).update_progress(
                        job_id, step.value, progress
                    )
                    await JobEventRepository(progress_session).record(
                        job_id,
                        "job.progress",
                        {"step": step.value, "progress": progress},
                    )
            except Exception:
                logger.exception("Failed to persist job progress for job_id=%s", job_id)
            finally:
                progress_queue.task_done()

    def report(step: JobStep, progress: int) -> None:
        progress_queue.put_nowait((step, progress))

    consumer = asyncio.create_task(apply_progress())
    try:
        try:
            result = await pipeline.generate(
                repo_url=repo_url,
                template_type=template_type,
                text_notes=str(payload.get("text_notes") or ""),
                allowed_folders=str(payload.get("allowed_folders") or ""),
                progress_callback=report,
                project_id=project_id,
                job_id=job_id,
            )
        finally:
            await progress_queue.join()
            progress_queue.put_nowait(None)
            await consumer
    except Exception as exc:
        await _mark_failed(job_id, project_id, exc, session_factory)
        raise

    metrics: dict[str, object] = {
        "overall_confidence": result.overall_confidence,
        "autonomy_mode": result.autonomy_mode.value,
        "duration_ms": int((time.monotonic() - started_at) * 1000),
    }
    result_payload = result.model_dump(mode="json")
    result_payload["job_id"] = str(job_id)

    async with session_factory() as session:
        project_repo = ProjectRepository(session)
        await project_repo.set_result(project_id, result_payload, metrics, "COMPLETED")
        await project_repo.replace_generated_sections(
            project_id,
            [section.model_dump(mode="json") for section in result.outputs.business_sections],
        )
        await session.execute(delete(DocumentChunk).where(DocumentChunk.job_id == job_id))
        await session.commit()
        await JobRepository(session).complete(job_id, result_payload, metrics)
        await JobEventRepository(session).record(
            job_id,
            "job.completed",
            {"status": "COMPLETED", "progress": 100},
        )


async def _mark_failed(
    job_id: uuid.UUID,
    project_id: uuid.UUID,
    exc: Exception,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    retryable = True
    if isinstance(exc, AppError):
        error_code = exc.error_code.value
        message = exc.message
        retryable = exc.status_code >= 500
    else:
        logger.exception("Job failed with an unexpected error for job_id=%s", job_id)
        error_code = ErrorCode.INTERNAL_SERVER_ERROR.value
        message = "Job failed while generating the project."
    async with session_factory() as session:
        await JobRepository(session).fail(
            job_id,
            error_code,
            message,
            retryable=retryable,
        )
        await ProjectRepository(session).set_status(project_id, "FAILED")
        await JobEventRepository(session).record(
            job_id,
            "job.failed",
            {"status": "FAILED", "error_code": error_code},
        )
