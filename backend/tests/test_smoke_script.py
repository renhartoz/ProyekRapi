import logging
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from app.core.config import Settings
from app.main import create_app
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
    TemplateType,
)


def _build_fake_generate_response() -> GenerateProjectResponse:
    return GenerateProjectResponse(
        job_id="job_smoke123",
        status="COMPLETED",
        overall_confidence=92.5,
        autonomy_mode=AutonomyMode.AUTOMATE,
        security_report=SecurityReport(
            scanned_files_count=4,
            blocked_sensitive_files=[".env"],
        ),
        audio_transcript="",
        outputs=ProjectOutputs(
            technical_readme="# Hello World\n\nGenerated README for smoke test.",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Judul & Ringkasan Eksekutif",
                    content="Ringkasan eksekutif proyek untuk smoke test.",
                    confidence_score=94.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
                BusinessSectionOutput(
                    section_id="sec_2",
                    title="Bab 2: Latar Belakang & Rumusan Masalah",
                    content="Latar belakang dan rumusan masalah proyek.",
                    confidence_score=91.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
            ],
        ),
    )


def test_parse_args_defaults_and_overrides(tmp_path: Path) -> None:
    from scripts.smoke_test import parse_args

    defaults = parse_args([])
    assert defaults.repo_url == "https://github.com/octocat/Hello-World"
    assert defaults.template == TemplateType.GEMASTIK.value
    assert defaults.notes.strip() != ""
    assert defaults.audio is None
    assert defaults.allowed_folders is None
    assert defaults.base_url is None

    audio_file = tmp_path / "sample.mp3"
    audio_file.write_bytes(b"audio")
    custom = parse_args(
        [
            "--repo-url",
            "https://github.com/tiangolo/full-stack-fastapi-template",
            "--template",
            "NASA_SPACE_APPS",
            "--notes",
            "Custom pitch summary",
            "--audio",
            str(audio_file),
            "--allowed-folders",
            "backend,frontend",
            "--base-url",
            "http://localhost:8000",
        ]
    )
    assert custom.repo_url == "https://github.com/tiangolo/full-stack-fastapi-template"
    assert custom.template == "NASA_SPACE_APPS"
    assert custom.notes == "Custom pitch summary"
    assert custom.audio == audio_file
    assert custom.allowed_folders == "backend,frontend"
    assert custom.base_url == "http://localhost:8000"


def test_derive_project_title_formats_github_urls() -> None:
    from scripts.smoke_test import derive_project_title

    assert derive_project_title("https://github.com/octocat/Hello-World") == "octocat/Hello-World"
    assert derive_project_title("https://github.com/octocat/Hello-World.git/") == (
        "octocat/Hello-World"
    )
    assert derive_project_title("https://github.com") == "ProyekRapi Smoke Test"


def test_run_smoke_test_in_process_end_to_end(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    from scripts.smoke_test import main

    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        base_url="http://localhost:8000",
    )
    app = create_app(settings=settings)
    fake_response = _build_fake_generate_response()
    mock_generate = AsyncMock(return_value=fake_response)
    app.state.pipeline.generate = mock_generate

    monkeypatch.setattr("app.main.create_app", lambda: app)

    caplog.set_level(logging.INFO)
    exit_code = main(
        [
            "--repo-url",
            "https://github.com/octocat/Hello-World",
            "--template",
            "GEMASTIK",
            "--notes",
            "Smoke test notes",
        ]
    )

    assert exit_code == 0
    mock_generate.assert_awaited_once_with(
        repo_url="https://github.com/octocat/Hello-World",
        template_type=TemplateType.GEMASTIK,
        audio_filename=None,
        audio_bytes=None,
        text_notes="Smoke test notes",
        allowed_folders=None,
    )
    assert (tmp_path / "exports" / "job_smoke123_proposal.pdf").is_file()
    assert (tmp_path / "exports" / "job_smoke123_README.md").is_file()

    log_output = caplog.text
    assert "job_smoke123" in log_output
    assert "AUTOMATE" in log_output
    assert "92.5" in log_output
    assert "scanned_files_count=4" in log_output
    assert "sec_1" in log_output
    assert "sec_2" in log_output
    assert "bytes" in log_output


@pytest.mark.asyncio
async def test_run_smoke_test_forwards_audio_and_allowed_folders(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from scripts.smoke_test import run_smoke_test

    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    mock_generate = AsyncMock(return_value=_build_fake_generate_response())
    app.state.pipeline.generate = mock_generate
    monkeypatch.setattr("app.main.create_app", lambda: app)

    audio_path = tmp_path / "interview.wav"
    audio_path.write_bytes(b"RIFFfakewav")

    exit_code = await run_smoke_test(
        repo_url="https://github.com/octocat/Hello-World",
        template="CLIENT_HANDOVER",
        notes="Handover summary",
        audio=audio_path,
        allowed_folders="src,app",
        base_url=None,
    )

    assert exit_code == 0
    mock_generate.assert_awaited_once_with(
        repo_url="https://github.com/octocat/Hello-World",
        template_type=TemplateType.CLIENT_HANDOVER,
        audio_filename="interview.wav",
        audio_bytes=b"RIFFfakewav",
        text_notes="Handover summary",
        allowed_folders="src,app",
    )


def test_main_returns_nonzero_on_api_failure(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from scripts.smoke_test import main

    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(side_effect=RuntimeError("boom"))
    monkeypatch.setattr("app.main.create_app", lambda: app)

    exit_code = main(["--notes", "Failure test"])
    assert exit_code == 1


def test_smoke_script_runs_from_backend_without_pythonpath() -> None:
    backend_dir = Path(__file__).resolve().parent.parent
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    completed = subprocess.run(
        [sys.executable, "scripts/smoke_test.py", "--help"],
        cwd=backend_dir,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0
    assert "--repo-url" in completed.stdout
    assert "--template" in completed.stdout
    assert "--base-url" in completed.stdout


@pytest.mark.asyncio
async def test_run_smoke_test_uses_base_url_and_validates_artifacts(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    from scripts.smoke_test import run_smoke_test

    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        base_url="http://remote-api:9000",
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(return_value=_build_fake_generate_response())

    real_async_client = httpx.AsyncClient
    captured_base_urls: list[str] = []

    def fake_async_client(*args: object, **kwargs: object) -> httpx.AsyncClient:
        captured_base_urls.append(str(kwargs.get("base_url", "")))
        return real_async_client(
            transport=httpx.ASGITransport(app=app),
            base_url=str(kwargs["base_url"]),
            timeout=kwargs.get("timeout"),
        )

    monkeypatch.setattr("scripts.smoke_test.httpx.AsyncClient", fake_async_client)

    exit_code = await run_smoke_test(
        repo_url="https://github.com/octocat/Hello-World",
        template="GEMASTIK",
        notes="Remote server check",
        base_url="http://remote-api:9000/",
    )
    assert exit_code == 0
    assert captured_base_urls == ["http://remote-api:9000"]


@pytest.mark.asyncio
async def test_run_smoke_test_rejects_missing_audio_and_invalid_pdf_signature(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from scripts.smoke_test import run_smoke_test

    with pytest.raises(FileNotFoundError, match="Audio file not found"):
        await run_smoke_test(
            repo_url="https://github.com/octocat/Hello-World",
            template="GEMASTIK",
            notes="Missing audio",
            audio=tmp_path / "missing.mp3",
        )

    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(return_value=_build_fake_generate_response())
    monkeypatch.setattr("app.main.create_app", lambda: app)

    exports_dir = tmp_path / "exports"
    exports_dir.mkdir(parents=True, exist_ok=True)

    def fake_export(_payload: object) -> object:
        (exports_dir / "job_smoke123_proposal.pdf").write_bytes(b"not-a-pdf")
        (exports_dir / "job_smoke123_README.md").write_text("# Demo", encoding="utf-8")
        return type(
            "FakeArtifacts",
            (),
            {
                "pdf_filename": "job_smoke123_proposal.pdf",
                "readme_filename": "job_smoke123_README.md",
            },
        )()

    monkeypatch.setattr(app.state.exporter, "export", fake_export)

    with pytest.raises(RuntimeError, match="does not begin with %PDF-"):
        await run_smoke_test(
            repo_url="https://github.com/octocat/Hello-World",
            template="GEMASTIK",
            notes="Broken PDF test",
        )
