import re
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import FileResponse

from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import (
    ExportProjectRequest,
    ExportProjectResponse,
    GenerateProjectResponse,
    TemplateType,
)
from app.services.pipeline import ProjectPipeline
from app.services.storage import ExportStorage

DOWNLOAD_FILENAME_PATTERN: re.Pattern[str] = re.compile(
    r"^[a-zA-Z0-9_-]{1,64}_(proposal\.pdf|README\.md)$"
)

router = APIRouter()


@router.post("/projects/generate")
async def generate_project(
    request: Request,
    _current_user: Annotated[CurrentUser, Depends(get_current_user)],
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

    return await pipeline.generate(
        repo_url=repo_url,
        template_type=template_type,
        audio_filename=audio_filename,
        audio_bytes=audio_bytes,
        text_notes=text_notes,
        allowed_folders=allowed_folders,
    )


@router.post("/projects/export")
async def export_project(
    request: Request,
    payload: ExportProjectRequest,
    _current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> ExportProjectResponse:
    export_storage: ExportStorage = request.app.state.export_storage
    download_urls = await export_storage.publish(payload, _current_user)
    return ExportProjectResponse(download_urls=download_urls)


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
