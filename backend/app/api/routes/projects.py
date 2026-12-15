import logging
import re
import unicodedata
import uuid
from pathlib import Path
from typing import Annotated
from urllib.parse import quote, urlsplit

import httpx
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, Response

from app.api.deps import (
    enforce_export_rate_limit,
    enforce_generate_rate_limit,
    get_entitlements,
    require_export_quota,
    require_project_quota,
)
from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.repositories import JobRepository, ProjectRepository
from app.schemas.project import (
    ExportProjectRequest,
    ExportProjectResponse,
    GenerateProjectResponse,
    TemplateType,
)
from app.services.entitlements import EntitlementService
from app.services.pipeline import ProjectPipeline
from app.services.section_audit import format_section_ref, is_audit_fresh
from app.services.storage import ExportStorage

DOWNLOAD_FILENAME_PATTERN: re.Pattern[str] = re.compile(
    r"^[a-zA-Z0-9_-]{1,64}_(proposal\.pdf|README\.md)$"
)

router = APIRouter()

logger = logging.getLogger(__name__)


@router.post("/projects/generate")
async def generate_project(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_generate_rate_limit)],
    _quota: Annotated[None, Depends(require_project_quota)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    repo_url: Annotated[str, Form()],
    template_type: Annotated[TemplateType, Form()],
    text_notes: Annotated[str | None, Form()] = None,
    allowed_folders: Annotated[str | None, Form()] = None,
    audio_file: Annotated[UploadFile | None, File()] = None,
) -> GenerateProjectResponse:
    settings: Settings = request.app.state.settings
    pipeline: ProjectPipeline = request.app.state.pipeline

    audio_filename: str | None = None
    audio_bytes: bytes | None = None
    if audio_file is not None:
        try:
            raw_audio = await audio_file.read(settings.max_audio_bytes + 1)
        finally:
            await audio_file.close()
        if len(raw_audio) > settings.max_audio_bytes:
            raise AppError(
                400,
                ErrorCode.INVALID_INPUT,
                f"Audio file exceeds maximum allowed size of {settings.max_audio_bytes} bytes.",
            )
        if raw_audio:
            audio_filename = audio_file.filename
            audio_bytes = raw_audio

    response = await pipeline.generate(
        repo_url=repo_url,
        template_type=template_type,
        audio_filename=audio_filename,
        audio_bytes=audio_bytes,
        text_notes=text_notes,
        allowed_folders=allowed_folders,
    )
    await entitlements.consume_project(current_user)
    return response


async def _enforce_legacy_audit_gate(
    request: Request,
    payload: ExportProjectRequest,
    current_user: CurrentUser,
    acknowledge_unverified: bool,
) -> None:
    session_factory = getattr(request.app.state, "session_factory", None)
    settings = getattr(request.app.state, "settings", None)
    if session_factory is None:
        if settings is not None and settings.environment == "production":
            raise AppError(
                409,
                ErrorCode.AUDIT_REQUIRED,
                "Audit tidak dapat diverifikasi karena penyimpanan tidak tersedia.",
            )
        return
    try:
        job_id = uuid.UUID(payload.job_id)
        user_id = uuid.UUID(current_user.id)
    except ValueError as exc:
        raise AppError(
            409,
            ErrorCode.AUDIT_REQUIRED,
            "Audit diperlukan sebelum ekspor.",
        ) from exc
    async with session_factory() as session:
        job = await JobRepository(session).get_for_user(job_id, user_id)
        if job is None:
            raise AppError(
                409,
                ErrorCode.AUDIT_REQUIRED,
                "Audit diperlukan sebelum ekspor.",
            )
        if job.project_id is None:
            return
        sections = await ProjectRepository(session).list_sections(job.project_id)
        if not sections:
            raise AppError(
                409,
                ErrorCode.AUDIT_REQUIRED,
                "Proyek tidak memiliki bagian yang dapat diaudit.",
            )
        stored = {section.section_id: section for section in sections}
        submitted = {section.section_id: section for section in payload.business_sections}
        hard_failures: list[str] = []
        unverified: list[str] = []
        for section_id, section in submitted.items():
            stored_section = stored.get(section_id)
            if stored_section is None or stored_section.audit_result is None:
                hard_failures.append(section_id)
                continue
            if not is_audit_fresh(stored_section.audit_result, section.content):
                hard_failures.append(section_id)
                continue
            if stored_section.audit_result.get("status") != "PASSED":
                unverified.append(section_id)
        hard_failures.extend(section_id for section_id in stored if section_id not in submitted)
        if hard_failures or (unverified and not acknowledge_unverified):
            labels = ", ".join(
                format_section_ref(section_id) for section_id in [*hard_failures, *unverified]
            )
            raise AppError(
                409,
                ErrorCode.AUDIT_REQUIRED,
                f"Audit diperlukan sebelum ekspor untuk bagian: {labels}.",
            )


@router.post("/projects/export")
async def export_project(
    request: Request,
    payload: ExportProjectRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    _rate_limit: Annotated[None, Depends(enforce_export_rate_limit)],
    _quota: Annotated[None, Depends(require_export_quota)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    acknowledge_unverified: bool = False,
) -> ExportProjectResponse:
    await _enforce_legacy_audit_gate(
        request,
        payload,
        current_user,
        acknowledge_unverified,
    )
    export_storage: ExportStorage = request.app.state.export_storage
    download_urls = await export_storage.publish(payload, current_user)
    try:
        await entitlements.consume_export(current_user)
    except Exception:
        logger.exception("Failed to record export usage for user_id=%s", current_user.id)
    return ExportProjectResponse(download_urls=download_urls)


async def _fetch_remote_export(url: str) -> httpx.Response:
    async with httpx.AsyncClient(follow_redirects=False, timeout=60.0) as client:
        return await client.get(url)


def _attachment_content_disposition(filename: str) -> str:
    try:
        filename.encode("ascii")
    except UnicodeEncodeError:
        ascii_name = (
            unicodedata.normalize("NFKD", filename).encode("ascii", "ignore").decode("ascii")
        )
        ascii_name = re.sub(r"[^A-Za-z0-9._ -]", "_", ascii_name).strip() or "download"
        encoded = quote(filename, safe="")
        return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded}"
    return f'attachment; filename="{filename}"'


@router.get("/exports/download")
async def download_export_artifact(
    request: Request,
    url: str,
    filename: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> Response:
    del current_user
    settings: Settings = request.app.state.settings
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host:
        raise AppError(400, ErrorCode.INVALID_INPUT, "URL unduhan tidak valid.")
    allowed = (
        host == "public.blob.vercel-storage.com"
        or host.endswith(".public.blob.vercel-storage.com")
        or host.endswith(".r2.cloudflarestorage.com")
    )
    if settings.r2_endpoint:
        r2_host = (urlsplit(settings.r2_endpoint).hostname or "").lower()
        allowed = allowed or (bool(r2_host) and host == r2_host)
    if not allowed:
        raise AppError(400, ErrorCode.INVALID_INPUT, "Host unduhan tidak diizinkan.")

    safe_name = filename.strip()
    if (
        not safe_name
        or len(safe_name) > 180
        or any(value in safe_name for value in ('"', "\r", "\n", "/", "\\"))
        or Path(safe_name).name != safe_name
    ):
        raise AppError(400, ErrorCode.INVALID_INPUT, "Nama berkas tidak valid.")

    try:
        remote = await _fetch_remote_export(url)
    except httpx.HTTPError as exc:
        raise AppError(502, ErrorCode.INTERNAL_SERVER_ERROR, "Berkas gagal diambil.") from exc
    if remote.status_code != 200:
        raise AppError(502, ErrorCode.INTERNAL_SERVER_ERROR, "Berkas gagal diambil.")
    return Response(
        content=remote.content,
        media_type=remote.headers.get("content-type", "application/octet-stream"),
        headers={"Content-Disposition": _attachment_content_disposition(safe_name)},
    )


@router.get("/downloads/{filename}")
async def download_artifact(
    request: Request,
    filename: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> FileResponse:
    if not DOWNLOAD_FILENAME_PATTERN.fullmatch(filename):
        raise AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Invalid download filename.",
        )

    settings: Settings = request.app.state.settings
    export_dir = Path(settings.export_dir).resolve()
    user_dir = (export_dir / str(current_user.id)).resolve()
    if not user_dir.is_relative_to(export_dir):
        raise AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Invalid download path.",
        )
    target = (user_dir / filename).resolve()
    if not target.is_relative_to(user_dir):
        raise AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Invalid download path.",
        )
    if not target.is_file():
        raise AppError(
            404,
            ErrorCode.NOT_FOUND,
            "Requested file not found.",
        )

    media_type = "application/pdf" if filename.endswith(".pdf") else "text/markdown; charset=utf-8"
    return FileResponse(path=target, media_type=media_type, filename=filename)
