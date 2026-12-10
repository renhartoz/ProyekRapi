import logging
from pathlib import Path
from typing import Protocol

from groq import APIError, AsyncGroq, RateLimitError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode

logger = logging.getLogger(__name__)

ALLOWED_AUDIO_EXTENSIONS: frozenset[str] = frozenset({".mp3", ".wav", ".m4a"})


class _TranscriptionResponse(Protocol):
    text: str


class _TranscriptionsClient(Protocol):
    async def create(
        self,
        *,
        file: tuple[str, bytes],
        model: str,
    ) -> _TranscriptionResponse: ...


class _AudioClient(Protocol):
    transcriptions: _TranscriptionsClient


class STTClientProtocol(Protocol):
    audio: _AudioClient


class STTService:
    _settings: Settings
    _client: AsyncGroq | STTClientProtocol | None

    def __init__(
        self,
        settings: Settings,
        client: AsyncGroq | STTClientProtocol | None = None,
    ) -> None:
        self._settings = settings
        self._client = client

    def _get_client(self) -> AsyncGroq | STTClientProtocol:
        if self._client is not None:
            return self._client
        if self._settings.groq_api_key.strip() == "":
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "GROQ_API_KEY is not configured.",
            )
        self._client = AsyncGroq(api_key=self._settings.groq_api_key)
        return self._client

    def _validate_audio(self, filename: str, content: bytes) -> None:
        extension = Path(filename).suffix.lower()
        if extension not in ALLOWED_AUDIO_EXTENSIONS:
            raise AppError(
                400,
                ErrorCode.INVALID_INPUT,
                f"Unsupported audio format '{extension or filename}'. Allowed: .mp3, .wav, .m4a.",
            )
        if not content:
            raise AppError(
                400,
                ErrorCode.INVALID_INPUT,
                "Audio file is empty.",
            )
        if len(content) > self._settings.max_audio_bytes:
            raise AppError(
                400,
                ErrorCode.INVALID_INPUT,
                (
                    "Audio file exceeds maximum allowed size of "
                    f"{self._settings.max_audio_bytes} bytes."
                ),
            )

    async def transcribe(self, filename: str, content: bytes) -> str:
        self._validate_audio(filename, content)
        client = self._get_client()
        try:
            transcription = await client.audio.transcriptions.create(
                file=(filename, content),
                model=self._settings.groq_stt_model,
            )
        except RateLimitError as exc:
            raise AppError(
                429,
                ErrorCode.RATE_LIMIT_EXCEEDED,
                "Speech-to-text rate limit exceeded.",
            ) from exc
        except APIError as exc:
            logger.exception("Speech-to-text provider error")
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Speech-to-text provider error.",
            ) from exc
        return transcription.text.strip()
