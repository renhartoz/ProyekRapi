import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_session
from app.core.auth import CurrentUser, get_current_user
from app.core.exceptions import AppError, ErrorCode
from app.db.repositories import JobRepository
from app.schemas.projects import JobStatus, JobStatusResponse, JobStep

logger = logging.getLogger(__name__)

router = APIRouter()


def _job_status(value: str) -> JobStatus:
    try:
        return JobStatus(value)
    except ValueError:
        logger.warning("Coercing unknown job status to QUEUED: %r", value)
        return JobStatus.QUEUED


def _job_step(value: str) -> JobStep:
    try:
        return JobStep(value)
    except ValueError:
        logger.warning("Coercing unknown job step to QUEUED: %r", value)
        return JobStep.QUEUED


@router.get("/jobs/{job_id}")
async def get_job_status(
    job_id: uuid.UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> JobStatusResponse:
    job = await JobRepository(session).get_for_user(job_id, uuid.UUID(current_user.id))
    if job is None or job.project_id is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Job not found.")
    return JobStatusResponse(
        job_id=str(job.id),
        project_id=str(job.project_id),
        status=_job_status(job.status),
        step=_job_step(job.step),
        progress=max(0, min(job.progress, 100)),
        error_code=job.error_code,
        message=job.message,
        result_available=job.result_available,
    )
