import json
import logging
import os
import subprocess
import sys
from pathlib import Path

from app.core.logging import REDACTED, log_request, redact, resolve_request_id

BACKEND_DIR = Path(__file__).resolve().parent.parent

_BLOCKED_ENV_KEYS = (
    "DATABASE_URL",
    "DATABASE_DIRECT_URL",
    "CLERK_ISSUER",
    "CLERK_JWKS_URL",
    "CLERK_AUTHORIZED_PARTIES",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
    "R2_ENDPOINT",
    "GROQ_API_KEY",
    "GITHUB_TOKEN",
    "GEMINI_API_KEY",
    "EMBEDDING_PROVIDER",
    "EXPORT_STORAGE",
    "AUTH_MODE",
    "ENVIRONMENT",
    "SENTRY_DSN",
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


def _clean_env() -> dict[str, str]:
    return {key: value for key, value in os.environ.items() if key not in _BLOCKED_ENV_KEYS}


def test_check_env_exits_nonzero_when_production_missing() -> None:
    env = _clean_env()
    env["ENVIRONMENT"] = "production"
    env["AUTH_MODE"] = "clerk"
    result = subprocess.run(
        [sys.executable, "scripts/check_env.py"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "database_url" in result.stdout
    assert "export_storage" in result.stdout


def test_check_env_exits_zero_when_not_production() -> None:
    env = _clean_env()
    env["ENVIRONMENT"] = "development"
    result = subprocess.run(
        [sys.executable, "scripts/check_env.py"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0
