from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from groq import APIError, RateLimitError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.services.stt import STTService


@pytest.mark.asyncio
async def test_stt_transcribes_valid_audio() -> None:
    mock_client = SimpleNamespace(
        audio=SimpleNamespace(
            transcriptions=SimpleNamespace(
                create=AsyncMock(return_value=SimpleNamespace(text="  Memo produk ProyekRapi  "))
            )
        )
    )
    service = STTService(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    transcript = await service.transcribe("interview.m4a", b"fake-audio-bytes")
    assert transcript == "Memo produk ProyekRapi"
    call_kwargs = mock_client.audio.transcriptions.create.await_args.kwargs
    assert call_kwargs["model"] == "whisper-large-v3-turbo"
    assert call_kwargs["file"] == ("interview.m4a", b"fake-audio-bytes")


@pytest.mark.asyncio
async def test_stt_rejects_bad_extension_empty_and_oversized_files() -> None:
    service = STTService(settings=Settings(_env_file=None, groq_api_key="gsk_test"))
    with pytest.raises(AppError) as bad_ext:
        await service.transcribe("notes.ogg", b"abc")
    assert bad_ext.value.status_code == 400
    assert bad_ext.value.error_code == ErrorCode.INVALID_INPUT

    with pytest.raises(AppError) as empty_file:
        await service.transcribe("memo.mp3", b"")
    assert empty_file.value.status_code == 400
    assert empty_file.value.error_code == ErrorCode.INVALID_INPUT

    with pytest.raises(AppError) as too_large:
        await service.transcribe("memo.wav", b"x" * (25 * 1024 * 1024 + 1))
    assert too_large.value.status_code == 400
    assert too_large.value.error_code == ErrorCode.INVALID_INPUT


@pytest.mark.asyncio
async def test_stt_maps_rate_limit_to_app_error() -> None:
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/audio/transcriptions")
    response = httpx.Response(429, request=request)
    mock_client = SimpleNamespace(
        audio=SimpleNamespace(
            transcriptions=SimpleNamespace(
                create=AsyncMock(
                    side_effect=RateLimitError("rate limited", response=response, body=None)
                )
            )
        )
    )
    service = STTService(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    with pytest.raises(AppError) as exc_info:
        await service.transcribe("memo.mp3", b"audio")
    assert exc_info.value.status_code == 429
    assert exc_info.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_stt_fails_fast_when_groq_api_key_missing() -> None:
    service = STTService(settings=Settings(_env_file=None, groq_api_key=""))
    with pytest.raises(AppError) as exc_info:
        await service.transcribe("memo.mp3", b"audio")
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


@pytest.mark.asyncio
async def test_stt_maps_api_error_to_internal_server_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/audio/transcriptions")
    mock_client = SimpleNamespace(
        audio=SimpleNamespace(
            transcriptions=SimpleNamespace(
                create=AsyncMock(
                    side_effect=APIError("upstream secret trace leaked", request=request, body=None)
                )
            )
        )
    )
    service = STTService(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    with pytest.raises(AppError) as exc_info:
        await service.transcribe("memo.MP3", b"audio")
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert exc_info.value.message == "Speech-to-text provider error."
    assert "upstream secret trace leaked" not in exc_info.value.message
    assert "Speech-to-text provider error" in caplog.text
