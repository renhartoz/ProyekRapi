import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import get_template_spec
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    DownloadUrls,
    ErrorResponse,
    ExportBusinessSection,
    ExportProjectRequest,
    ExportProjectResponse,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
    TemplateType,
)


def test_settings_defaults_without_ollama(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_key")
    monkeypatch.delenv("EMBEDDING_PROVIDER", raising=False)
    settings = Settings(_env_file=None)
    assert settings.groq_api_key == "gsk_test_key"
    assert settings.embedding_provider == "chroma_onnx"
    assert settings.groq_synthesis_model == "qwen/qwen3.8-27b"
    assert settings.groq_guardrail_model == "openai/gpt-oss-20b"
    assert settings.groq_stt_model == "whisper-large-v3-turbo"
    assert settings.cors_origins_list == ["http://localhost:3000"]


def test_settings_vercel_deployment_defaults() -> None:
    settings = Settings(_env_file=None)
    assert settings.cors_origin_regex == ""
    assert settings.chroma_mode == "persistent"
    assert settings.gemini_embedding_model == "gemini-embedding-001"
    assert settings.export_storage == "local"
    assert settings.blob_read_write_token == ""
    assert settings.blob_store_id == ""


def test_generate_response_matches_guide_contract() -> None:
    payload = GenerateProjectResponse(
        job_id="job_98765abc",
        status="COMPLETED",
        overall_confidence=88.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(
            scanned_files_count=24,
            blocked_sensitive_files=[".env", ".env.local", "config/secret_key.pem"],
        ),
        audio_transcript="Transkrip contoh",
        outputs=ProjectOutputs(
            technical_readme="# ProyekRapi AI",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Judul & Ringkasan Eksekutif",
                    content="Ringkasan",
                    confidence_score=95.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
                BusinessSectionOutput(
                    section_id="sec_2",
                    title="Bab 2: Latar Belakang & Rumusan Masalah",
                    content="Latar belakang",
                    confidence_score=82.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note="Periksa kembali konfigurasi.",
                ),
            ],
        ),
    )
    dumped = payload.model_dump(mode="json")
    assert set(dumped.keys()) == {
        "job_id",
        "status",
        "overall_confidence",
        "autonomy_mode",
        "security_report",
        "audio_transcript",
        "outputs",
    }
    assert dumped["autonomy_mode"] == "AUGMENT"
    assert dumped["security_report"]["safe_files"] == []
    assert dumped["outputs"]["business_sections"][0]["mode"] == "AUTOMATE"
    assert dumped["outputs"]["business_sections"][0]["review_note"] is None


def test_security_report_safe_files_default_and_serialization() -> None:
    default_report = SecurityReport(scanned_files_count=0)
    assert default_report.safe_files == []
    assert default_report.blocked_sensitive_files == []

    populated_report = SecurityReport(
        scanned_files_count=2,
        blocked_sensitive_files=[".env"],
        safe_files=["src/main.py", "package.json"],
    )
    assert populated_report.model_dump(mode="json") == {
        "scanned_files_count": 2,
        "blocked_sensitive_files": [".env"],
        "safe_files": ["src/main.py", "package.json"],
    }


def test_export_request_and_response_contract() -> None:
    req = ExportProjectRequest(
        job_id="job_98765abc",
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Bab 1: Judul & Ringkasan Eksekutif",
                content="Teks final",
            )
        ],
    )
    assert req.template_type == TemplateType.GEMASTIK

    with pytest.raises(ValidationError):
        ExportProjectRequest(
            job_id="../evil",
            template_type=TemplateType.GEMASTIK,
            project_title="Bad",
            technical_readme="# Bad",
            business_sections=[
                ExportBusinessSection(section_id="sec_1", title="Bab 1", content="Isi")
            ],
        )

    resp = ExportProjectResponse(
        download_urls=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_98765abc_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_98765abc_README.md",
        )
    )
    assert set(resp.model_dump(mode="json")["download_urls"].keys()) == {"pdf_url", "readme_url"}


def test_error_response_and_template_specs() -> None:
    err = AppError(400, ErrorCode.INVALID_REPO_URL, "Repo tidak ditemukan")
    body = ErrorResponse(error_code=err.error_code, message=err.message).model_dump(mode="json")
    assert body == {"error_code": "INVALID_REPO_URL", "message": "Repo tidak ditemukan"}

    gemastik = get_template_spec(TemplateType.GEMASTIK)
    nasa = get_template_spec(TemplateType.NASA_SPACE_APPS)
    handover = get_template_spec(TemplateType.CLIENT_HANDOVER)
    assert gemastik.language == "Indonesian"
    assert len(gemastik.sections) == 6
    assert nasa.language == "English"
    assert len(nasa.sections) == 5
    assert handover.language == "Indonesian"
    assert len(handover.sections) == 5
