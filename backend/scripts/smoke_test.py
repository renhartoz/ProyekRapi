import argparse
import asyncio
import logging
import sys
import time
from collections.abc import Sequence
from contextlib import asynccontextmanager
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import urlsplit

import httpx

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

    from app.schemas.project import GenerateProjectResponse

logger = logging.getLogger(__name__)

BACKEND_DIR: Path = Path(__file__).resolve().parent.parent
DEFAULT_REPO_URL: str = "https://github.com/octocat/Hello-World"
DEFAULT_NOTES: str = (
    "Ringkasan proyek untuk verifikasi end-to-end pipeline dokumentasi otomatis ProyekRapi AI."
)
NFR_MAX_DURATION_SECONDS: float = 45.0
AUDIO_CONTENT_TYPES: dict[str, str] = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
}


def _ensure_backend_on_path() -> None:
    backend_path = str(BACKEND_DIR)
    if backend_path not in sys.path:
        sys.path.insert(0, backend_path)


def derive_project_title(repo_url: str) -> str:
    cleaned = repo_url.strip().rstrip("/")
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]
    parts = [segment for segment in urlsplit(cleaned).path.split("/") if segment]
    if len(parts) >= 2:
        return f"{parts[-2]}/{parts[-1]}"
    if len(parts) == 1:
        return parts[0]
    return "ProyekRapi Smoke Test"


def _download_target(url: str) -> str:
    parsed = urlsplit(url)
    if not parsed.path:
        raise RuntimeError(f"Invalid download URL returned by export endpoint: {url!r}")
    return f"{parsed.path}?{parsed.query}" if parsed.query else parsed.path


def _resolve_audio_upload(audio_path: Path | None) -> dict[str, tuple[str, bytes, str]] | None:
    if audio_path is None:
        return None
    if not audio_path.is_file():
        raise FileNotFoundError(f"Audio file not found: {audio_path}")
    content_type = AUDIO_CONTENT_TYPES.get(audio_path.suffix.lower(), "application/octet-stream")
    return {"audio_file": (audio_path.name, audio_path.read_bytes(), content_type)}


def _log_generate_summary(
    generated: "GenerateProjectResponse",
    elapsed_seconds: float,
) -> None:
    nfr_met = elapsed_seconds < NFR_MAX_DURATION_SECONDS
    logger.info(
        (
            "Generate completed: job_id=%s elapsed=%.2fs nfr_under_45s=%s "
            "autonomy_mode=%s overall_confidence=%.2f"
        ),
        generated.job_id,
        elapsed_seconds,
        nfr_met,
        generated.autonomy_mode.value,
        generated.overall_confidence,
    )
    logger.info(
        "Security report: scanned_files_count=%d blocked_sensitive_files=%s",
        generated.security_report.scanned_files_count,
        generated.security_report.blocked_sensitive_files,
    )
    for section in generated.outputs.business_sections:
        logger.info(
            "Section %s (%s): mode=%s confidence=%.2f",
            section.section_id,
            section.title,
            section.mode.value,
            section.confidence_score,
        )


@asynccontextmanager
async def _open_client(
    base_url: str | None,
    timeout_seconds: float,
) -> "AsyncIterator[httpx.AsyncClient]":
    timeout = httpx.Timeout(timeout_seconds)
    if base_url is not None:
        async with httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=timeout,
        ) as client:
            yield client
        return

    _ensure_backend_on_path()
    from app.main import create_app

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://localhost:8000",
        timeout=timeout,
    ) as client:
        yield client


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    _ensure_backend_on_path()
    from app.schemas.project import TemplateType

    template_choices = [template.value for template in TemplateType]
    parser = argparse.ArgumentParser(
        description="Run end-to-end ProyekRapi API smoke test against a public GitHub repository."
    )
    parser.add_argument("--repo-url", default=DEFAULT_REPO_URL)
    parser.add_argument(
        "--template",
        choices=template_choices,
        default=TemplateType.GEMASTIK.value,
    )
    parser.add_argument("--notes", default=DEFAULT_NOTES)
    parser.add_argument("--audio", type=Path, default=None)
    parser.add_argument("--allowed-folders", default=None)
    parser.add_argument("--base-url", default=None)
    return parser.parse_args(list(argv) if argv is not None else None)


async def run_smoke_test(
    repo_url: str,
    template: str,
    notes: str,
    audio: Path | None = None,
    allowed_folders: str | None = None,
    base_url: str | None = None,
    timeout_seconds: float = 120.0,
) -> int:
    _ensure_backend_on_path()
    from app.schemas.project import ExportProjectResponse, GenerateProjectResponse

    form_data: dict[str, str] = {
        "repo_url": repo_url,
        "template_type": template,
        "text_notes": notes,
    }
    if allowed_folders is not None:
        form_data["allowed_folders"] = allowed_folders
    files_payload = _resolve_audio_upload(audio)

    async with _open_client(base_url=base_url, timeout_seconds=timeout_seconds) as client:
        started_at = time.perf_counter()
        generate_resp = await client.post(
            "/api/v1/projects/generate",
            data=form_data,
            files=files_payload,
        )
        generate_elapsed = time.perf_counter() - started_at

        if generate_resp.status_code != 200:
            raise RuntimeError(
                f"Generate failed with status {generate_resp.status_code}: {generate_resp.text}"
            )

        generated = GenerateProjectResponse.model_validate(generate_resp.json())
        _log_generate_summary(generated, generate_elapsed)

        export_payload = {
            "job_id": generated.job_id,
            "template_type": template,
            "project_title": derive_project_title(repo_url),
            "technical_readme": generated.outputs.technical_readme,
            "business_sections": [
                {
                    "section_id": section.section_id,
                    "title": section.title,
                    "content": section.content,
                }
                for section in generated.outputs.business_sections
            ],
        }
        export_resp = await client.post("/api/v1/projects/export", json=export_payload)
        if export_resp.status_code != 200:
            raise RuntimeError(
                f"Export failed with status {export_resp.status_code}: {export_resp.text}"
            )

        exported = ExportProjectResponse.model_validate(export_resp.json())
        pdf_resp = await client.get(_download_target(exported.download_urls.pdf_url))
        if pdf_resp.status_code != 200:
            raise RuntimeError(
                f"PDF download failed with status {pdf_resp.status_code}: {pdf_resp.text}"
            )
        if not pdf_resp.content.startswith(b"%PDF-"):
            raise RuntimeError("Downloaded PDF artifact does not begin with %PDF- signature.")

        readme_resp = await client.get(_download_target(exported.download_urls.readme_url))
        if readme_resp.status_code != 200:
            raise RuntimeError(
                f"README download failed with status {readme_resp.status_code}: {readme_resp.text}"
            )
        if not readme_resp.text.strip():
            raise RuntimeError("Downloaded README.md artifact is empty.")

        total_elapsed = time.perf_counter() - started_at
        logger.info(
            (
                "Export & download verified: pdf_bytes=%d readme_bytes=%d "
                "total_elapsed=%.2fs pdf_url=%s readme_url=%s"
            ),
            len(pdf_resp.content),
            len(readme_resp.content),
            total_elapsed,
            exported.download_urls.pdf_url,
            exported.download_urls.readme_url,
        )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    args = parse_args(argv)
    try:
        return asyncio.run(
            run_smoke_test(
                repo_url=args.repo_url,
                template=args.template,
                notes=args.notes,
                audio=args.audio,
                allowed_folders=args.allowed_folders,
                base_url=args.base_url,
            )
        )
    except Exception:
        logger.exception("Smoke test failed")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
