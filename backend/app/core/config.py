import os
from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic_settings import BaseSettings, SettingsConfigDict


def _is_local_url(url: str) -> bool:
    host = urlsplit(url).hostname
    return host in {None, "localhost", "127.0.0.1", "::1"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: Literal["development", "test", "production"] = "development"
    auth_mode: Literal["dev", "clerk"] = "dev"

    database_url: str = ""
    database_direct_url: str = ""

    clerk_issuer: str = ""
    clerk_jwks_url: str = ""
    clerk_authorized_parties: str = ""
    clerk_webhook_secret: str = ""

    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""

    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_bucket: str = ""
    r2_endpoint: str = ""

    inngest_event_key: str = ""
    inngest_signing_key: str = ""
    job_stale_seconds: int = 300
    job_max_seconds: int = 180
    job_concurrency: int = 5

    sentry_dsn: str = ""
    sentry_traces_sample_rate: float = 0.1
    rate_limit_enabled: bool = True
    monthly_project_limit: int = 20
    monthly_export_limit: int = 100
    beta_unlimited: bool = False

    billing_enabled: bool = False
    xendit_secret_key: str = ""
    xendit_webhook_token: str = ""
    xendit_api_base: str = "https://api.xendit.co"
    xendit_invoice_duration_seconds: int = 604800
    xendit_pro_price_idr: int = 99000
    xendit_project_pack_price_idr: int = 29000
    xendit_success_redirect_url: str = "http://localhost:5173/plans"
    xendit_failure_redirect_url: str = "http://localhost:5173/plans"
    xendit_subscriptions_enabled: bool = False
    internal_clerk_user_ids: str = ""
    internal_emails: str = ""

    groq_api_key: str = ""
    github_token: str = ""
    embedding_provider: Literal["chroma_onnx", "gemini", "vercel_gateway"] = "chroma_onnx"
    gemini_api_key: str = ""
    gemini_embedding_model: str = "gemini-embedding-001"
    ai_gateway_api_key: str = ""
    ai_gateway_base_url: str = "https://ai-gateway.vercel.sh/v1"
    qwen_embedding_model: str = "alibaba/qwen3-embedding-8b"
    groq_synthesis_model: str = "qwen/qwen3.8-27b"
    groq_synthesis_fallback_model: str = "openai/gpt-oss-120b"
    groq_guardrail_model: str = "openai/gpt-oss-20b"
    groq_stt_model: str = "whisper-large-v3-turbo"
    base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:3000"
    cors_origin_regex: str = ""
    export_dir: str = "data/exports"
    export_storage: Literal["local", "vercel_blob", "r2"] = "local"
    export_retention_days: int = 30
    mermaid_render_enabled: bool = True
    mermaid_cli_path: str = "mmdc"
    mermaid_render_timeout_seconds: float = 20.0
    blob_read_write_token: str = ""
    blob_store_id: str = ""
    chroma_mode: Literal["persistent", "ephemeral"] = "persistent"
    chroma_dir: str = "data/chroma"
    vector_store: Literal["postgres", "chroma"] = "postgres"
    max_audio_bytes: int = 25 * 1024 * 1024

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def internal_clerk_user_id_set(self) -> set[str]:
        return {value.strip() for value in self.internal_clerk_user_ids.split(",") if value.strip()}

    @property
    def internal_email_set(self) -> set[str]:
        return {value.strip().lower() for value in self.internal_emails.split(",") if value.strip()}

    @property
    def storage_configured(self) -> bool:
        return self.export_storage != "local" or bool(self.r2_bucket)

    def required_config_fields(self) -> dict[str, str]:
        fields = {
            "database_url": self.database_url,
            "clerk_issuer": self.clerk_issuer,
            "clerk_jwks_url": self.clerk_jwks_url,
            "clerk_authorized_parties": self.clerk_authorized_parties,
            "upstash_redis_rest_url": self.upstash_redis_rest_url,
            "upstash_redis_rest_token": self.upstash_redis_rest_token,
            "r2_account_id": self.r2_account_id,
            "r2_access_key_id": self.r2_access_key_id,
            "r2_secret_access_key": self.r2_secret_access_key,
            "r2_bucket": self.r2_bucket,
            "r2_endpoint": self.r2_endpoint,
            "groq_api_key": self.groq_api_key,
            "inngest_event_key": self.inngest_event_key,
            "inngest_signing_key": self.inngest_signing_key,
        }
        if self.embedding_provider == "gemini":
            fields["gemini_api_key"] = self.gemini_api_key
        elif self.embedding_provider == "vercel_gateway":
            has_oidc_token = bool(
                os.environ.get("VERCEL_OIDC_TOKEN", "").strip()
                or os.environ.get("VERCEL_OIDC_TOKEN_FILE", "").strip()
            )
            if not self.ai_gateway_api_key.strip() and not has_oidc_token:
                fields["ai_gateway_api_key"] = self.ai_gateway_api_key
        return fields

    def missing_config_fields(self) -> list[str]:
        return [name for name, value in self.required_config_fields().items() if not value]

    def production_config_problems(self) -> list[str]:
        problems = list(self.missing_config_fields())
        if self.auth_mode != "clerk":
            problems.append("auth_mode (must be 'clerk')")
        if self.export_storage != "r2":
            problems.append("export_storage (must be 'r2')")
        if self.vector_store != "postgres":
            problems.append("vector_store (must be 'postgres')")
        if self.embedding_provider not in {"gemini", "vercel_gateway"}:
            problems.append("embedding_provider (must be 'gemini' or 'vercel_gateway')")
        if self.billing_enabled:
            if not self.xendit_secret_key:
                problems.append("xendit_secret_key (required when billing is enabled)")
            if not self.xendit_webhook_token:
                problems.append("xendit_webhook_token (required when billing is enabled)")
            if _is_local_url(self.xendit_success_redirect_url):
                problems.append("xendit_success_redirect_url (must be a production URL)")
            if _is_local_url(self.xendit_failure_redirect_url):
                problems.append("xendit_failure_redirect_url (must be a production URL)")
            if self.xendit_pro_price_idr <= 0 or self.xendit_project_pack_price_idr <= 0:
                problems.append("xendit prices (must be positive)")
        cors_origins = self.cors_origins_list
        if not cors_origins or "http://localhost:3000" in cors_origins:
            problems.append("cors_origins (must list production origins)")
        return problems

    def validate_required(self) -> None:
        if self.environment != "production":
            return
        problems = self.production_config_problems()
        if problems:
            raise RuntimeError("Missing required production configuration: " + ", ".join(problems))


@lru_cache
def get_settings() -> Settings:
    return Settings()
