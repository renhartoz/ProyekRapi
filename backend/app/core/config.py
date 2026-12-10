from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    groq_api_key: str = ""
    github_token: str = ""
    embedding_provider: Literal["chroma_onnx", "gemini"] = "chroma_onnx"
    gemini_api_key: str = ""
    groq_synthesis_model: str = "qwen/qwen3.8-27b"
    groq_synthesis_fallback_model: str = "openai/gpt-oss-120b"
    groq_guardrail_model: str = "openai/gpt-oss-20b"
    groq_stt_model: str = "whisper-large-v3-turbo"
    base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:3000"
    export_dir: str = "data/exports"
    chroma_dir: str = "data/chroma"
    max_audio_bytes: int = 25 * 1024 * 1024

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
