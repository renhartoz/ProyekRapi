import logging
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    enforce_audit_rate_limit,
    enforce_export_rate_limit,
    enforce_generate_rate_limit,
    enforce_rewrite_rate_limit,
    get_entitlements,
    get_session,
    require_export_quota,
)
from app.core.auth import CurrentUser, get_current_user
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import get_template_spec
from app.db.models import Job, Project, ProjectSection
from app.db.repositories import ExportRepository, JobRepository, ProjectRepository
from app.mcp_server.github_api import parse_github_url
from app.schemas.audit import ProjectAuditRequest, ProjectAuditResponse, SectionAudit
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ProjectMetrics, metrics_to_markdown
from app.schemas.project import (
    DownloadUrls,
    ExportBusinessSection,
    ExportProjectRequest,
    ExportProjectResponse,
    ProjectResult,
    TemplateType,
)
from app.schemas.projects import (
    CreateProjectRequest,
    CreateProjectResponse,
    JobStatus,
    ProjectDetail,
    ProjectListResponse,
    ProjectSummary,
    ReadmeDraftResponse,
    RewriteSectionResponse,
    SectionContextResponse,
    SectionDraftResponse,
    UpdateReadmeDraftRequest,
    UpdateSectionContextRequest,
    UpdateSectionDraftRequest,
)
from app.services.entitlements import EntitlementService
from app.services.fact_pack import facts_to_markdown
from app.services.jobs import JobDispatcher
from app.services.section_audit import (
    audit_gate_failures,
    build_section_audit,
    deterministic_findings,
    format_section_ref,
    is_audit_fresh,
)
from app.services.storage import ExportStorage

logger = logging.getLogger(__name__)

router = APIRouter()


def _job_status(value: str) -> JobStatus:
    try:
        return JobStatus(value)
    except ValueError:
        logger.warning("Coercing unknown project status to QUEUED: %r", value)
        return JobStatus.QUEUED


def _template_type(value: str | None) -> TemplateType:
    try:
        return TemplateType(value) if value else TemplateType.GEMASTIK
    except ValueError:
        return TemplateType.GEMASTIK


def _summary(project: Project, job_id: uuid.UUID | None = None) -> ProjectSummary:
    return ProjectSummary(
        id=str(project.id),
        title=project.title,
        repo_url=project.repo_url or "",
        template_type=_template_type(project.template_type),
        status=_job_status(project.status),
        updated_at=project.updated_at,
        job_id=job_id,
    )


def _user_id(current_user: CurrentUser) -> uuid.UUID:
    return uuid.UUID(current_user.id)


def _stored_business_metrics(project: Project) -> ProjectMetrics | None:
    if project.business_metrics is None:
        return None
    try:
        return ProjectMetrics.model_validate(project.business_metrics)
    except ValidationError:
        logger.warning("Ignoring malformed business metrics for project_id=%s", project.id)
        return None


def _section_audit_map(sections: list[ProjectSection]) -> dict[str, SectionAudit]:
    audits: dict[str, SectionAudit] = {}
    for section in sections:
        if section.audit_result is None:
            continue
        try:
            audits[section.section_id] = SectionAudit.model_validate(
                {
                    **section.audit_result,
                    "fresh": is_audit_fresh(section.audit_result, section.content),
                }
            )
        except ValidationError:
            logger.warning("Ignoring malformed audit for project_section=%s", section.section_id)
    return audits


def _usage_event_id(job: Job) -> uuid.UUID | None:
    raw = (job.payload or {}).get("usage_event_id")
    if not isinstance(raw, str):
        return None
    try:
        return uuid.UUID(raw)
    except ValueError:
        return None


async def _dispatch_or_fail(
    job_id: uuid.UUID,
    project_id: uuid.UUID,
    request: Request,
    job_repo: JobRepository,
    project_repo: ProjectRepository,
    entitlements: EntitlementService,
    current_user: CurrentUser,
    *,
    refund_event_id: uuid.UUID | None,
) -> None:
    dispatcher: JobDispatcher = request.app.state.job_dispatcher
    try:
        await dispatcher.dispatch(job_id)
    except Exception as exc:
        logger.exception("Failed to dispatch job_id=%s", job_id)
        await entitlements.refund_project(current_user, refund_event_id)
        await job_repo.fail(
            job_id,
            ErrorCode.INTERNAL_SERVER_ERROR.value,
            "Job dispatch failed.",
            retryable=False,
        )
        await project_repo.set_status(project_id, JobStatus.FAILED.value)
        raise AppError(
            503,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Job dispatch failed. Please retry.",
        ) from exc
    await job_repo.mark_dispatched(job_id)


async def _replay_response(
    existing: Job,
    request: Request,
    job_repo: JobRepository,
    project_repo: ProjectRepository,
    entitlements: EntitlementService,
    current_user: CurrentUser,
    user_id: uuid.UUID,
) -> CreateProjectResponse:
    if existing.project_id is None:
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Job project is not available.",
        )
    existing_project = await project_repo.get_for_user(existing.project_id, user_id)
    if existing_project is None:
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Job project is not available.",
        )
    if existing.status == "QUEUED" and existing.dispatched_at is None:
        await _dispatch_or_fail(
            existing.id,
            existing.project_id,
            request,
            job_repo,
            project_repo,
            entitlements,
            current_user,
            refund_event_id=_usage_event_id(existing),
        )
    return CreateProjectResponse(
        job_id=str(existing.id),
        project_id=str(existing_project.id),
        status=_job_status(existing.status),
    )


@router.post("/projects", status_code=202)
async def create_project(
    payload: CreateProjectRequest,
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_generate_rate_limit)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    session: Annotated[AsyncSession, Depends(get_session)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> CreateProjectResponse:
    coordinates = parse_github_url(payload.repo_url)
    user_id = _user_id(current_user)
    repo_url = payload.repo_url.strip()
    template_type = payload.template_type.value
    normalized_key = idempotency_key.strip() if idempotency_key else None

    job_repo = JobRepository(session)
    project_repo = ProjectRepository(session)

    if normalized_key:
        existing = await job_repo.get_by_idempotency_key(user_id, normalized_key)
        if existing is not None:
            return await _replay_response(
                existing,
                request,
                job_repo,
                project_repo,
                entitlements,
                current_user,
                user_id,
            )

    if not await entitlements.can_create_project(current_user):
        raise AppError(
            429,
            ErrorCode.RATE_LIMIT_EXCEEDED,
            "Monthly project quota exhausted.",
        )

    project = await project_repo.create(
        user_id,
        title=f"{coordinates.owner}/{coordinates.repo}",
        repo_url=repo_url,
        template_type=template_type,
        status=JobStatus.QUEUED.value,
        business_metrics=(
            payload.metrics.model_dump(mode="json") if payload.metrics is not None else None
        ),
    )
    project_id = project.id
    try:
        job = await job_repo.create(
            user_id,
            project_id=project_id,
            status=JobStatus.QUEUED.value,
            template_type=template_type,
            repo_url=repo_url,
            payload={
                "text_notes": payload.text_notes,
                "allowed_folders": payload.allowed_folders,
                "metrics": (
                    payload.metrics.model_dump(mode="json") if payload.metrics is not None else None
                ),
            },
            idempotency_key=normalized_key,
        )
    except IntegrityError:
        await session.rollback()
        orphan = await session.get(Project, project_id)
        if orphan is not None:
            await session.delete(orphan)
            await session.commit()
        existing = (
            await job_repo.get_by_idempotency_key(user_id, normalized_key)
            if normalized_key
            else None
        )
        if existing is None:
            raise
        return await _replay_response(
            existing,
            request,
            job_repo,
            project_repo,
            entitlements,
            current_user,
            user_id,
        )

    usage_event_id = await entitlements.consume_project(current_user)
    if usage_event_id is not None:
        await job_repo.attach_usage_event(job.id, usage_event_id)
    await _dispatch_or_fail(
        job.id,
        project_id,
        request,
        job_repo,
        project_repo,
        entitlements,
        current_user,
        refund_event_id=usage_event_id,
    )
    return CreateProjectResponse(
        job_id=str(job.id),
        project_id=str(project.id),
        status=JobStatus.QUEUED,
    )


@router.get("/projects")
async def list_projects(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ProjectListResponse:
    repo = ProjectRepository(session)
    user_id = _user_id(current_user)
    projects = await repo.list_for_user(
        user_id,
        limit=page_size,
        offset=(page - 1) * page_size,
    )
    latest_job_ids = await repo.latest_job_ids([project.id for project in projects])
    return ProjectListResponse(
        items=[_summary(project, latest_job_ids.get(project.id)) for project in projects],
        total=await repo.count_for_user(user_id),
    )


@router.get("/projects/{project_id}")
async def get_project(
    project_id: uuid.UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ProjectDetail:
    repo = ProjectRepository(session)
    project = await repo.get_for_user(project_id, _user_id(current_user))
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    if project.result is None:
        raise AppError(409, ErrorCode.CONFLICT, "Project result is not available yet.")

    result = ProjectResult.model_validate(project.result)
    await repo.ensure_section_rows(
        project.id,
        [section.model_dump(mode="json") for section in result.outputs.business_sections],
    )
    sections = await repo.list_sections(project.id)
    latest_job_ids = await repo.latest_job_ids([project.id])
    return ProjectDetail(
        summary=_summary(project, latest_job_ids.get(project.id)),
        result=result,
        section_drafts={section.section_id: section.content for section in sections},
        section_versions={section.section_id: section.version for section in sections},
        section_audits=_section_audit_map(sections),
        section_contexts={
            section.section_id: section.extra_context or ""
            for section in sections
            if section.extra_context
        },
        readme_draft=(
            project.readme_draft
            if project.readme_draft is not None
            else result.outputs.technical_readme
        ),
        readme_version=project.readme_version,
        metrics=project.metrics,
        business_metrics=_stored_business_metrics(project),
    )


@router.post("/projects/{project_id}/audit")
async def audit_project_sections(
    project_id: uuid.UUID,
    payload: ProjectAuditRequest,
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_audit_rate_limit)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ProjectAuditResponse:
    repo = ProjectRepository(session)
    project = await repo.get_for_user(project_id, _user_id(current_user))
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    if project.result is None:
        raise AppError(409, ErrorCode.CONFLICT, "Project result is not available yet.")

    result = ProjectResult.model_validate(project.result)
    await repo.ensure_section_rows(
        project.id,
        [section.model_dump(mode="json") for section in result.outputs.business_sections],
    )
    sections = await repo.list_sections(project.id)
    by_id = {section.section_id: section for section in sections}

    requested = payload.section_ids or []
    if requested:
        unique_ids = list(dict.fromkeys(requested))
        if len(unique_ids) > 6:
            raise AppError(
                400,
                ErrorCode.INVALID_INPUT,
                "Maksimal enam bagian dapat diaudit dalam satu permintaan.",
            )
        missing = [section_id for section_id in unique_ids if section_id not in by_id]
        if missing:
            raise AppError(404, ErrorCode.NOT_FOUND, "Section not found.")
        selected = [by_id[section_id] for section_id in unique_ids]
    else:
        selected = sections

    if not selected:
        raise AppError(400, ErrorCode.INVALID_INPUT, "Tidak ada bagian untuk diaudit.")
    if len(selected) > 6:
        raise AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Maksimal enam bagian dapat diaudit dalam satu permintaan.",
        )

    spec = get_template_spec(_template_type(project.template_type))
    requirements = {section.section_id: section.required_artifacts for section in spec.sections}
    facts: RepoFacts | None = None
    if project.facts is not None:
        try:
            facts = RepoFacts.model_validate(project.facts)
        except ValidationError:
            logger.warning("Ignoring malformed facts for project_id=%s", project.id)
    metrics = _stored_business_metrics(project)

    latest_job_id = (await repo.latest_job_ids([project.id])).get(project.id)
    notes = ""
    if latest_job_id is not None:
        job = await JobRepository(session).get_by_id(latest_job_id)
        if job is not None and isinstance(job.payload, dict):
            raw_notes = job.payload.get("text_notes")
            if isinstance(raw_notes, str):
                notes = raw_notes
    business_context = "\n\n".join(
        part.strip() for part in (result.audio_transcript, notes) if part.strip()
    )

    existing_audits: dict[str, SectionAudit] = {}
    for section in selected:
        if section.audit_result is None:
            continue
        if not is_audit_fresh(section.audit_result, section.content):
            continue
        try:
            existing_audits[section.section_id] = SectionAudit.model_validate(
                {**section.audit_result, "fresh": True}
            )
        except ValidationError:
            logger.warning("Ignoring malformed audit for project_section=%s", section.section_id)

    pending = [section for section in selected if section.section_id not in existing_audits]
    if not pending:
        return ProjectAuditResponse(
            sections=[existing_audits[section.section_id] for section in selected]
        )

    drafts = {section.section_id: section.content for section in pending}
    deterministic = {
        section.section_id: deterministic_findings(
            section.section_id,
            section.content,
            requirements.get(section.section_id, ()),
            metrics,
            facts is not None,
        )
        for section in pending
    }

    evaluations = await request.app.state.llm.audit_sections(
        spec=spec,
        facts_markdown=facts_to_markdown(facts) if facts is not None else "",
        business_context=business_context,
        metrics_markdown=metrics_to_markdown(metrics),
        drafts=drafts,
        deterministic=deterministic,
        contexts={section.section_id: section.extra_context or "" for section in pending},
    )

    now = datetime.now(UTC)
    audits_by_id = dict(existing_audits)
    persisted: dict[str, dict[str, object]] = {}
    for section in pending:
        evaluation = evaluations.get(section.section_id)
        if evaluation is None:
            raise AppError(
                502,
                ErrorCode.AUDIT_UNAVAILABLE,
                "Audit model omitted a requested section.",
            )
        score, note = evaluation
        findings = deterministic[section.section_id]
        if not note:
            note = next(
                (finding["message"] for finding in findings if finding.get("severity") == "error"),
                "",
            )
        audit = build_section_audit(
            section.section_id,
            section.content,
            score,
            note,
            findings,
            now,
        )
        persisted[section.section_id] = audit.model_dump(mode="json")
        audits_by_id[section.section_id] = audit

    await repo.set_section_audits(project.id, persisted)
    return ProjectAuditResponse(sections=[audits_by_id[section.section_id] for section in selected])


@router.patch("/projects/{project_id}/sections/{section_id}")
async def update_section_draft(
    project_id: uuid.UUID,
    section_id: str,
    payload: UpdateSectionDraftRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SectionDraftResponse:
    repo = ProjectRepository(session)
    user_id = _user_id(current_user)
    project = await repo.get_for_user(project_id, user_id)
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    if await repo.get_section(project_id, section_id) is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Section not found.")

    saved = await repo.update_section_draft(
        project_id,
        user_id,
        section_id,
        payload.content,
        payload.version,
    )
    if saved is None:
        raise AppError(
            409,
            ErrorCode.CONFLICT,
            "Draft version conflict. Reload the latest draft.",
        )
    return SectionDraftResponse(
        section_id=saved.section_id,
        content=saved.content,
        version=saved.version,
    )


@router.patch("/projects/{project_id}/sections/{section_id}/context")
async def update_section_context(
    project_id: uuid.UUID,
    section_id: str,
    payload: UpdateSectionContextRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SectionContextResponse:
    repo = ProjectRepository(session)
    user_id = _user_id(current_user)
    project = await repo.get_for_user(project_id, user_id)
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    saved = await repo.update_section_context(
        project_id,
        user_id,
        section_id,
        payload.context,
    )
    if saved is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Section not found.")
    return SectionContextResponse(
        section_id=saved.section_id,
        context=saved.extra_context or "",
    )


@router.post("/projects/{project_id}/sections/{section_id}/rewrite")
async def rewrite_section(
    project_id: uuid.UUID,
    section_id: str,
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_rewrite_rate_limit)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> RewriteSectionResponse:
    repo = ProjectRepository(session)
    user_id = _user_id(current_user)
    project = await repo.get_for_user(project_id, user_id)
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    section = await repo.get_section(project_id, section_id)
    if section is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Section not found.")
    if not section.content.strip():
        raise AppError(400, ErrorCode.INVALID_INPUT, "Bagian masih kosong.")
    if project.result is None:
        raise AppError(409, ErrorCode.CONFLICT, "Project result is not available yet.")

    spec = get_template_spec(_template_type(project.template_type))
    section_spec = next(
        (item for item in spec.sections if item.section_id == section_id),
        None,
    )
    if section_spec is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Section not found.")

    facts: RepoFacts | None = None
    if project.facts is not None:
        try:
            facts = RepoFacts.model_validate(project.facts)
        except ValidationError:
            logger.warning("Ignoring malformed facts for project_id=%s", project.id)
    metrics = _stored_business_metrics(project)
    review_note = section.review_note or ""
    if not review_note and section.audit_result is not None:
        audit_note = section.audit_result.get("review_note")
        if isinstance(audit_note, str):
            review_note = audit_note

    content = await request.app.state.llm.rewrite_section(
        section_title=section_spec.title,
        guidance=section_spec.guidance,
        draft=section.content,
        context=section.extra_context or "",
        facts_markdown=facts_to_markdown(facts) if facts is not None else "",
        metrics_markdown=metrics_to_markdown(metrics),
        review_note=review_note,
        language=spec.language,
    )
    return RewriteSectionResponse(section_id=section_id, content=content)


@router.patch("/projects/{project_id}/readme")
async def update_readme_draft(
    project_id: uuid.UUID,
    payload: UpdateReadmeDraftRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ReadmeDraftResponse:
    repo = ProjectRepository(session)
    user_id = _user_id(current_user)
    project = await repo.get_for_user(project_id, user_id)
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")

    saved = await repo.update_readme_draft(
        project_id,
        user_id,
        payload.content,
        payload.version,
    )
    if saved is None:
        raise AppError(
            409,
            ErrorCode.CONFLICT,
            "README version conflict. Reload the latest draft.",
        )
    return ReadmeDraftResponse(
        content=saved.readme_draft or "",
        version=saved.readme_version,
    )


@router.post("/projects/{project_id}/exports")
async def export_project(
    project_id: uuid.UUID,
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_export_rate_limit)],
    _quota: Annotated[None, Depends(require_export_quota)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    session: Annotated[AsyncSession, Depends(get_session)],
    acknowledge_unverified: bool = False,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> ExportProjectResponse:
    user_id = _user_id(current_user)
    normalized_key = idempotency_key.strip() if idempotency_key else None
    if normalized_key is not None and len(normalized_key) > 255:
        raise AppError(400, ErrorCode.INVALID_INPUT, "Idempotency-Key terlalu panjang.")
    repo = ProjectRepository(session)
    project = await repo.get_for_user(project_id, user_id)
    if project is None:
        raise AppError(404, ErrorCode.NOT_FOUND, "Project not found.")
    if project.result is None:
        raise AppError(409, ErrorCode.CONFLICT, "Project result is not available yet.")
    export_repo = ExportRepository(session)
    if normalized_key:
        existing_export = await export_repo.get_by_idempotency_key(user_id, normalized_key)
        if existing_export is not None:
            if existing_export.project_id is not None and existing_export.project_id != project.id:
                raise AppError(
                    409,
                    ErrorCode.CONFLICT,
                    "Idempotency-Key sudah dipakai untuk ekspor proyek lain.",
                )
            if existing_export.download_urls is not None:
                return ExportProjectResponse(
                    download_urls=DownloadUrls.model_validate(existing_export.download_urls)
                )

    result = ProjectResult.model_validate(project.result)
    await repo.ensure_section_rows(
        project.id,
        [section.model_dump(mode="json") for section in result.outputs.business_sections],
    )
    sections = await repo.list_sections(project.id)
    if not sections:
        raise AppError(
            409,
            ErrorCode.AUDIT_REQUIRED,
            "Proyek tidak memiliki bagian yang dapat diaudit.",
        )
    failures = audit_gate_failures(
        [(section.section_id, section.content, section.audit_result) for section in sections]
    )
    if failures and not acknowledge_unverified:
        labels = ", ".join(format_section_ref(section_id) for section_id in failures)
        raise AppError(
            409,
            ErrorCode.AUDIT_REQUIRED,
            f"Audit diperlukan sebelum ekspor untuk bagian: {labels}.",
        )
    export_sections = [
        ExportBusinessSection(
            section_id=section.section_id,
            title=section.title,
            content=section.content,
        )
        for section in sections
    ]
    export_request = ExportProjectRequest(
        job_id=result.job_id,
        template_type=_template_type(project.template_type),
        project_title=project.title,
        technical_readme=(
            project.readme_draft
            if project.readme_draft is not None
            else result.outputs.technical_readme
        ),
        business_sections=export_sections,
    )

    export_storage: ExportStorage = request.app.state.export_storage
    download_urls = await export_storage.publish(export_request, current_user)
    if normalized_key:
        try:
            await export_repo.create(
                user_id=user_id,
                project_id=project.id,
                template_type=project.template_type,
                idempotency_key=normalized_key,
                download_urls=download_urls.model_dump(mode="json"),
            )
        except IntegrityError:
            await session.rollback()
            existing_export = await export_repo.get_by_idempotency_key(user_id, normalized_key)
            if existing_export is None or existing_export.download_urls is None:
                raise
            return ExportProjectResponse(
                download_urls=DownloadUrls.model_validate(existing_export.download_urls)
            )
    try:
        await entitlements.consume_export(current_user)
    except Exception:
        logger.exception("Failed to record export usage for project_id=%s", project.id)
    return ExportProjectResponse(download_urls=download_urls)
