import json
import logging

import httpx
import pytest

from app.core.logging import (
    REDACTED,
    format_exception_redacted,
    log_request,
    redact,
    resolve_request_id,
)


def test_redact_redacts_sensitive_dict_keys() -> None:
    payload = {
        "Authorization": "Bearer secret-token",
        "GROQ_API_KEY": "gsk_1234567890abcdef1234",
        "api_key": "sk-1234567890abcdefghij",
        "access_token": "raw-token",
        "password": "hunter2",
        "cookie": "session=abc",
        "client_secret": "supersecret",
    }
    result = redact(payload)
    assert all(value == REDACTED for value in result.values())
    assert "Bearer secret-token" not in json.dumps(result)
    assert "gsk_1234567890" not in json.dumps(result)


def test_redact_preserves_safe_keys() -> None:
    payload = {
        "method": "POST",
        "path": "/api/v1/projects/generate",
        "status": 200,
        "job_id": "job_123",
    }
    assert redact(payload) == payload


def test_redact_redacts_secret_value_patterns_in_strings() -> None:
    text = "auth=Bearer abc.def.ghi key=gsk_1234567890abcdef1234 open=sk-1234567890abcdefghij"
    result = redact(text)
    assert "abc.def.ghi" not in str(result)
    assert "gsk_1234567890" not in str(result)
    assert "sk-1234567890" not in str(result)


def test_redact_redacts_audio_binary_payloads() -> None:
    audio = b"\x00\x01\x02raw-audio-bytes"
    result = redact(audio)
    assert result == f"{REDACTED} {len(audio)} bytes"
    assert "raw-audio-bytes" not in str(result)


def test_redact_recurses_into_nested_structures() -> None:
    payload = {
        "request": {
            "headers": {"Authorization": "Bearer inner"},
            "safe": ["a", "b"],
        },
        "items": [{"token": "secret"}, {"ok": "fine"}],
    }
    result = redact(payload)
    assert result["request"]["headers"]["Authorization"] == REDACTED
    assert result["request"]["safe"] == ["a", "b"]
    assert result["items"][0] == {"token": REDACTED}
    assert result["items"][1] == {"ok": "fine"}


def test_resolve_request_id_accepts_valid_and_rejects_invalid() -> None:
    assert resolve_request_id("trace-abc-123") == "trace-abc-123"
    generated = resolve_request_id("bad value with spaces\n")
    assert generated != "bad value with spaces\n"
    assert len(generated) == 32


def test_log_request_emits_structured_json(caplog) -> None:
    caplog.set_level(logging.INFO, logger="proyekrapi.request")
    log_request("POST", "/api/v1/projects/generate", 200, 123.456, "abc123")
    records = [record for record in caplog.records if record.name == "proyekrapi.request"]
    assert len(records) == 1
    assert json.loads(records[0].getMessage()) == {
        "event": "request",
        "request_id": "abc123",
        "method": "POST",
        "path": "/api/v1/projects/generate",
        "status": 200,
        "duration_ms": 123.456,
    }


def test_format_exception_redacted_removes_secret_from_traceback() -> None:
    try:
        raise RuntimeError("token gsk_1234567890abcdef1234 Bearer abc.def")
    except RuntimeError as exc:
        rendered = format_exception_redacted(exc)

    assert "gsk_1234567890abcdef1234" not in rendered
    assert "abc.def" not in rendered
    assert REDACTED in rendered
    assert "RuntimeError" in rendered


@pytest.mark.asyncio
async def test_unexpected_exception_log_redacts_secret_in_formatted_output(
    caplog: pytest.LogCaptureFixture,
) -> None:
    from app.core.config import Settings
    from app.main import create_app

    caplog.set_level(logging.ERROR)
    app = create_app(settings=Settings(_env_file=None))

    @app.get("/boom")
    async def boom() -> dict[str, str]:
        raise RuntimeError("leak gsk_1234567890abcdef1234 and Bearer super-secret-token")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/boom")

    assert resp.status_code == 500
    assert "gsk_1234567890abcdef1234" not in caplog.text
    assert "super-secret-token" not in caplog.text
    assert REDACTED in caplog.text


def test_check_env_returns_nonzero_when_production_missing() -> None:
    from app.core.config import Settings
    from scripts.check_env import run_check

    settings = Settings(_env_file=None, environment="production", auth_mode="clerk")
    assert run_check(settings) == 1


def test_check_env_returns_zero_when_not_production() -> None:
    from app.core.config import Settings
    from scripts.check_env import run_check

    settings = Settings(_env_file=None, environment="development")
    assert run_check(settings) == 0
