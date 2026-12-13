import logging
import uuid
from datetime import timedelta

from inngest import Concurrency, Context, Function, Inngest, Timeouts, TriggerEvent
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.services.jobs import JOB_REQUESTED_EVENT, FreshJobRunningError, run_job
from app.services.pipeline import ProjectPipeline

logger = logging.getLogger(__name__)


def build_inngest_bundle(
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession] | None,
    pipeline: ProjectPipeline,
) -> tuple[Inngest, list[Function[None]]]:
    client = Inngest(
        app_id="proyekrapi",
        event_key=settings.inngest_event_key or None,
        signing_key=settings.inngest_signing_key or None,
        is_production=settings.environment == "production",
    )

    @client.create_function(
        fn_id="project-job-requested",
        name="Project job requested",
        trigger=TriggerEvent(event=JOB_REQUESTED_EVENT),
        concurrency=[Concurrency(limit=settings.job_concurrency, scope="fn")],
        retries=3,
        timeouts=Timeouts(finish=timedelta(seconds=settings.job_max_seconds + 30)),
    )
    async def job_requested(ctx: Context) -> None:
        raw_job_id = ctx.event.data.get("job_id")
        if not isinstance(raw_job_id, str):
            raise ValueError("job_id is required")
        if session_factory is None:
            raise RuntimeError("Database is not configured for the Inngest worker")
        job_id = uuid.UUID(raw_job_id)
        try:
            await run_job(
                job_id,
                session_factory=session_factory,
                pipeline=pipeline,
                stale_seconds=settings.job_stale_seconds,
                max_seconds=settings.job_max_seconds,
            )
        except FreshJobRunningError:
            await ctx.step.sleep(
                f"wait-for-stale-job-{ctx.attempt}",
                settings.job_stale_seconds * 1000,
            )
            await run_job(
                job_id,
                session_factory=session_factory,
                pipeline=pipeline,
                stale_seconds=settings.job_stale_seconds,
                max_seconds=settings.job_max_seconds,
            )

    return client, [job_requested]
