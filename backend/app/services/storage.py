import asyncio
import logging
import os
from contextlib import AsyncExitStack

import vercel.api
import vercel.blob
from vercel.blob import (
    BlobCredentials,
    BlobCredentialsError,
    BlobServiceOptions,
    CredentialKind,
)
from vercel.oidc.aio import get_vercel_oidc_token

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import DownloadUrls, ExportProjectRequest
from app.services.exporter import CompiledExport, DocumentExporter

logger = logging.getLogger(__name__)


def _extract_store_id_from_rw_token(token: str) -> str:
    prefix = "vercel_blob_rw_"
    if not token.startswith(prefix):
        raise BlobCredentialsError("Blob read-write token has an invalid format")
    store_id, separator, secret = token[len(prefix) :].partition("_")
    if not separator or not store_id.strip() or not secret.strip().strip("_"):
        raise BlobCredentialsError("Blob read-write token has an invalid format")
    return store_id.removeprefix("store_").strip()


class ExportStorage:
    _settings: Settings
    _exporter: DocumentExporter

    def __init__(self, settings: Settings, exporter: DocumentExporter) -> None:
        self._settings = settings
        self._exporter = exporter

    def _validate_vercel_blob_credentials(self) -> None:
        token = (
            self._settings.blob_read_write_token.strip()
            or os.environ.get("BLOB_READ_WRITE_TOKEN", "").strip()
            or os.environ.get("VERCEL_BLOB_READ_WRITE_TOKEN", "").strip()
        )
        store_id = (
            self._settings.blob_store_id.strip() or os.environ.get("BLOB_STORE_ID", "").strip()
        )
        oidc_token = os.environ.get("VERCEL_OIDC_TOKEN", "").strip()
        if not token and not store_id and not oidc_token:
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Vercel Blob credentials are not configured.",
            )

    def _resolve_session_options(self) -> list[BlobServiceOptions] | None:
        token = self._settings.blob_read_write_token.strip()
        if token:

            def _read_write_credentials() -> BlobCredentials:
                return BlobCredentials(
                    token=token,
                    store_id=_extract_store_id_from_rw_token(token),
                    kind=CredentialKind.READ_WRITE,
                )

            return [BlobServiceOptions(credentials_factory=_read_write_credentials)]

        configured_store_id = self._settings.blob_store_id.strip()
        env_store_id = os.environ.get("BLOB_STORE_ID", "").strip()
        if configured_store_id and not env_store_id:
            store_id = configured_store_id.removeprefix("store_").strip()

            async def _oidc_credentials() -> BlobCredentials:
                oidc_token = await get_vercel_oidc_token()
                return BlobCredentials(
                    token=oidc_token,
                    store_id=store_id,
                    kind=CredentialKind.OIDC,
                )

            return [BlobServiceOptions(credentials_factory=_oidc_credentials)]

        return None

    async def _upload_to_vercel_blob(self, compiled: CompiledExport) -> DownloadUrls:
        session_options = self._resolve_session_options()
        async with AsyncExitStack() as stack:
            if session_options is not None:
                await stack.enter_async_context(vercel.api.session(service_options=session_options))
            pdf_result = await vercel.blob.put_blob(
                f"exports/{compiled.pdf_filename}",
                compiled.pdf_bytes,
                access="public",
                content_type="application/pdf",
                add_random_suffix=True,
            )
            readme_result = await vercel.blob.put_blob(
                f"exports/{compiled.readme_filename}",
                compiled.readme_bytes,
                access="public",
                content_type="text/markdown; charset=utf-8",
                add_random_suffix=True,
            )
        return DownloadUrls(
            pdf_url=pdf_result.url,
            readme_url=readme_result.url,
        )

    async def publish(self, request: ExportProjectRequest) -> DownloadUrls:
        if self._settings.export_storage == "local":
            artifacts = await asyncio.to_thread(self._exporter.export, request)
            base_url = self._settings.base_url.rstrip("/")
            return DownloadUrls(
                pdf_url=f"{base_url}/api/v1/downloads/{artifacts.pdf_filename}",
                readme_url=f"{base_url}/api/v1/downloads/{artifacts.readme_filename}",
            )

        if self._settings.export_storage != "vercel_blob":
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Unsupported export storage backend.",
            )

        self._validate_vercel_blob_credentials()
        compiled = await asyncio.to_thread(self._exporter.compile, request)

        try:
            return await self._upload_to_vercel_blob(compiled)
        except AppError:
            raise
        except Exception as exc:
            logger.exception(
                "Failed to upload exported documents to storage for job_id=%s",
                request.job_id,
            )
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Failed to upload exported documents to storage.",
            ) from exc
