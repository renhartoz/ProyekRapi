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
    assert settings.vector_store == "postgres"
    assert settings.gemini_embedding_model == "gemini-embedding-001"
    assert settings.qwen_embedding_model == "alibaba/qwen3-embedding-8b"
    assert settings.ai_gateway_base_url == "https://ai-gateway.vercel.sh/v1"
    assert settings.export_storage == "local"
    assert settings.blob_read_write_token == ""
    assert settings.blob_store_id == ""


def test_settings_production_foundation_defaults() -> None:
    settings = Settings(_env_file=None)
    assert settings.environment == "development"
    assert settings.auth_mode == "dev"
    assert settings.database_url == ""
    assert settings.database_direct_url == ""
    assert settings.clerk_issuer == ""
    assert settings.upstash_redis_rest_url == ""
    assert settings.r2_bucket == ""
    assert settings.sentry_dsn == ""
    assert settings.sentry_traces_sample_rate == 0.1
    assert settings.rate_limit_enabled is True
    assert settings.storage_configured is False
    assert settings.missing_config_fields()


def _production_settings_kwargs() -> dict[str, str]:
    return {
        "environment": "production",
        "auth_mode": "clerk",
        "database_url": "postgresql://user:pass@localhost:5432/proyekrapi",
        "clerk_issuer": "https://clerk.example.com",
        "clerk_jwks_url": "https://clerk.example.com/.well-known/jwks.json",
        "clerk_authorized_parties": "https://app.example.com",
        "upstash_redis_rest_url": "https://redis.example.com",
        "upstash_redis_rest_token": "upstash-token",
        "r2_account_id": "account-id",
        "r2_access_key_id": "access-key",
        "r2_secret_access_key": "secret-key",
        "r2_bucket": "bucket",
        "r2_endpoint": "https://r2.example.com",
        "groq_api_key": "gsk_test_key",
        "inngest_event_key": "inngest-event-key",
        "inngest_signing_key": "inngest-signing-key",
        "export_storage": "r2",
        "cors_origins": "https://app.example.com",
        "embedding_provider": "gemini",
        "gemini_api_key": "gemini-key",
        "vector_store": "postgres",
    }


def test_validate_required_is_noop_outside_production() -> None:
    Settings(_env_file=None, environment="development").validate_required()
    Settings(_env_file=None, environment="test").validate_required()


def test_validate_required_passes_when_production_is_fully_configured() -> None:
    Settings(_env_file=None, **_production_settings_kwargs()).validate_required()


def test_validate_required_raises_when_production_keys_missing() -> None:
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, environment="production", auth_mode="clerk").validate_required()
    message = str(exc_info.value)
    for field in (
        "database_url",
        "clerk_issuer",
        "clerk_jwks_url",
        "clerk_authorized_parties",
        "upstash_redis_rest_url",
        "upstash_redis_rest_token",
        "r2_account_id",
        "r2_access_key_id",
        "r2_secret_access_key",
        "r2_bucket",
        "r2_endpoint",
        "groq_api_key",
        "inngest_event_key",
        "inngest_signing_key",
    ):
        assert field in message


def test_validate_required_raises_when_auth_mode_is_not_clerk_in_production() -> None:
    kwargs = _production_settings_kwargs()
    kwargs["auth_mode"] = "dev"
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, **kwargs).validate_required()
    assert "auth_mode" in str(exc_info.value)


def test_validate_required_raises_when_export_storage_is_not_r2_in_production() -> None:
    for storage in ("local", "vercel_blob"):
        kwargs = _production_settings_kwargs()
        kwargs["export_storage"] = storage
        with pytest.raises(RuntimeError) as exc_info:
            Settings(_env_file=None, **kwargs).validate_required()
        assert "export_storage (must be 'r2')" in str(exc_info.value)


def test_validate_required_rejects_empty_or_localhost_cors_in_production() -> None:
    for origins in ("", "http://localhost:3000", "https://app.example.com,http://localhost:3000"):
        kwargs = _production_settings_kwargs()
        kwargs["cors_origins"] = origins
        with pytest.raises(RuntimeError) as exc_info:
            Settings(_env_file=None, **kwargs).validate_required()
        assert "cors_origins (must list production origins)" in str(exc_info.value)


def test_validate_required_requires_gemini_api_key_when_embedding_provider_is_gemini() -> None:
    kwargs = _production_settings_kwargs()
    kwargs["gemini_api_key"] = ""
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, **kwargs).validate_required()
    assert "gemini_api_key" in str(exc_info.value)


def test_validate_required_passes_with_vercel_gateway_embeddings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("VERCEL_OIDC_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_OIDC_TOKEN_FILE", raising=False)
    kwargs = _production_settings_kwargs()
    kwargs["embedding_provider"] = "vercel_gateway"
    kwargs.pop("gemini_api_key")
    kwargs["ai_gateway_api_key"] = "ai-gateway-key"
    Settings(_env_file=None, **kwargs).validate_required()


def test_validate_required_requires_ai_gateway_key_without_oidc(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("VERCEL_OIDC_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_OIDC_TOKEN_FILE", raising=False)
    kwargs = _production_settings_kwargs()
    kwargs["embedding_provider"] = "vercel_gateway"
    kwargs.pop("gemini_api_key")
    kwargs["ai_gateway_api_key"] = ""
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, **kwargs).validate_required()
    assert "ai_gateway_api_key" in str(exc_info.value)


def test_validate_required_allows_vercel_gateway_with_oidc_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VERCEL_OIDC_TOKEN", "oidc-token")
    kwargs = _production_settings_kwargs()
    kwargs["embedding_provider"] = "vercel_gateway"
    kwargs.pop("gemini_api_key")
    kwargs["ai_gateway_api_key"] = ""
    Settings(_env_file=None, **kwargs).validate_required()


def test_validate_required_rejects_chroma_vector_store_in_production() -> None:
    kwargs = _production_settings_kwargs()
    kwargs["vector_store"] = "chroma"
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, **kwargs).validate_required()
    assert "vector_store (must be 'postgres')" in str(exc_info.value)


def test_validate_required_rejects_onnx_embeddings_in_production() -> None:
    kwargs = _production_settings_kwargs()
    kwargs["embedding_provider"] = "chroma_onnx"
    with pytest.raises(RuntimeError) as exc_info:
        Settings(_env_file=None, **kwargs).validate_required()
    assert "embedding_provider (must be 'gemini' or 'vercel_gateway')" in str(exc_info.value)


def test_validate_required_allows_chroma_in_development_only() -> None:
    settings = Settings(_env_file=None, environment="development", vector_store="chroma")
    settings.validate_required()
    assert settings.vector_store == "chroma"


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
    assert set(resp.model_dump(mode="json")["download_urls"].keys()) == {
        "pdf_url",
        "readme_url",
        "pdf_filename",
        "readme_filename",
    }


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
