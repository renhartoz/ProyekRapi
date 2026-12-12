import logging
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest

from app.schemas.project import TemplateType
from scripts.async_smoke_test import (
    DEFAULT_BASE_URL,
    DEFAULT_TIMEOUT_SECONDS,
    DEV_TOKEN,
    TOKEN_ENV_VAR,
    SmokeTestFailure,
    main,
    parse_args,
    redact_url,
    resolve_idempotency_key,
    resolve_token,
    run_async_smoke_test,
)


def _patch_async_client(
    monkeypatch: pytest.MonkeyPatch,
    handler: Callable[[httpx.Request], httpx.Response],
) -> None:
    transport = httpx.MockTransport(handler)
    real_client = httpx.AsyncClient

    def factory(*args: object, **kwargs: object) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return real_client(*args, **kwargs)

    monkeypatch.setattr("scripts.async_smoke_test.httpx.AsyncClient", factory)


def test_parse_args_defaults_and_overrides() -> None:
    defaults = parse_args([])
    assert defaults.base_url == DEFAULT_BASE_URL
    assert defaults.repo_url == "https://github.com/octocat/Hello-World"
    assert defaults.template == TemplateType.GEMASTIK.value
    assert defaults.notes.strip() != ""
    assert defaults.timeout == DEFAULT_TIMEOUT_SECONDS
    assert defaults.token is None
    assert defaults.idempotency_key is None

    custom = parse_args(
        [
            "--base-url",
            "https://backend.example.com",
            "--repo-url",
            "https://github.com/tiangolo/full-stack-fastapi-template",
            "--template",
            "NASA_SPACE_APPS",
            "--notes",
            "Async smoke notes",
            "--timeout",
            "45",
            "--token",
            "cli-token",
            "--idempotency-key",
            "stable-smoke-key",
        ]
    )
    assert custom.base_url == "https://backend.example.com"
    assert custom.repo_url == "https://github.com/tiangolo/full-stack-fastapi-template"
    assert custom.template == "NASA_SPACE_APPS"
    assert custom.notes == "Async smoke notes"
    assert custom.timeout == 45.0
    assert custom.token == "cli-token"
    assert custom.idempotency_key == "stable-smoke-key"


def test_resolve_idempotency_key_defaults_random_and_trims() -> None:
    assert resolve_idempotency_key("  stable-key  ") == "stable-key"
    generated = resolve_idempotency_key(None)
    assert generated.startswith("async-smoke-")
    assert len(generated) > len("async-smoke-")


def test_resolve_token_prefers_flag_then_environment_then_dev() -> None:
    assert resolve_token("cli-token", {TOKEN_ENV_VAR: "env-token"}) == "cli-token"
    assert resolve_token(None, {TOKEN_ENV_VAR: "env-token"}) == "env-token"
    assert resolve_token(None, {}) == DEV_TOKEN
    assert resolve_token("   ", {}) == DEV_TOKEN


def test_script_help_runs_from_backend_without_pythonpath() -> None:
    backend_dir = Path(__file__).resolve().parent.parent
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    completed = subprocess.run(
        [sys.executable, "scripts/async_smoke_test.py", "--help"],
        cwd=backend_dir,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0
    assert "--base-url" in completed.stdout
    assert "--repo-url" in completed.stdout
    assert "--template" in completed.stdout
    assert "--timeout" in completed.stdout
    assert "--token" in completed.stdout


def test_redact_url_hides_signing_credentials() -> None:
    redacted = redact_url(
        "https://bucket.example.com/exports/user/file.pdf"
        "?X-Amz-Algorithm=AWS4-HMAC-SHA256"
        "&X-Amz-Credential=AKIAEXAMPLE%2F20261212"
        "&X-Amz-Signature=deadbeef"
        "&response-content-type=application%2Fpdf"
    )
    assert "AKIAEXAMPLE" not in redacted
    assert "deadbeef" not in redacted
    assert "X-Amz-Signature=REDACTED" in redacted
    assert "X-Amz-Credential=REDACTED" in redacted
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in redacted
    assert "response-content-type=application%2Fpdf" in redacted
    assert redact_url("http://localhost:8000/api/v1/downloads/readme.md") == (
        "http://localhost:8000/api/v1/downloads/readme.md"
    )


@pytest.mark.asyncio
async def test_polling_uses_bounded_backoff_until_completed(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    states = [
        {"status": "QUEUED", "step": "QUEUED", "progress": 0},
        {"status": "RUNNING", "step": "SCANNING", "progress": 10},
        {"status": "RUNNING", "step": "GENERATING_SECTIONS", "progress": 60},
        {
            "status": "COMPLETED",
            "step": "COMPLETED",
            "progress": 100,
            "result_available": True,
        },
    ]
    poll_index = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal poll_index
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            assert request.headers["Authorization"] == "Bearer test-token"
            assert request.headers["Idempotency-Key"].startswith("async-smoke-")
            return httpx.Response(
                202,
                json={
                    "job_id": "job-1",
                    "project_id": "project-1",
                    "status": "QUEUED",
                },
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-1":
            body = states[min(poll_index, len(states) - 1)]
            poll_index += 1
            return httpx.Response(200, json={"job_id": "job-1", "project_id": "project-1", **body})
        if request.method == "POST" and request.url.path == "/api/v1/projects/project-1/exports":
            return httpx.Response(
                200,
                json={
                    "download_urls": {
                        "pdf_url": (
                            "https://bucket.example.com/proposal.pdf"
                            "?X-Amz-Signature=super-secret-signature"
                        ),
                        "readme_url": "http://localhost:8000/api/v1/downloads/README.md",
                    }
                },
            )
        return httpx.Response(404, json={"error_code": "NOT_FOUND", "message": "missing"})

    _patch_async_client(monkeypatch, handler)
    delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        delays.append(delay)

    caplog.set_level(logging.INFO)
    exit_code = await run_async_smoke_test(
        base_url="http://smoke",
        repo_url="https://github.com/octocat/Hello-World",
        template="GEMASTIK",
        notes="Async notes",
        timeout_seconds=60.0,
        token="test-token",
        sleep=fake_sleep,
        clock=lambda: 0.0,
    )

    assert exit_code == 0
    assert poll_index == 4
    assert delays == [1.0, 1.5, 2.25]
    assert "status=COMPLETED" in caplog.text
    assert "project-1" in caplog.text
    assert "super-secret-signature" not in caplog.text
    assert "X-Amz-Signature=REDACTED" in caplog.text
    assert "test-token" not in caplog.text


@pytest.mark.asyncio
async def test_provided_idempotency_key_is_reused_across_runs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_keys: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            seen_keys.append(request.headers["Idempotency-Key"])
            return httpx.Response(
                202,
                json={"job_id": "job-replay", "project_id": "project-replay", "status": "QUEUED"},
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-replay":
            return httpx.Response(
                200,
                json={
                    "job_id": "job-replay",
                    "project_id": "project-replay",
                    "status": "COMPLETED",
                    "step": "COMPLETED",
                    "progress": 100,
                    "result_available": True,
                },
            )
        if request.url.path == "/api/v1/projects/project-replay/exports":
            return httpx.Response(
                200,
                json={
                    "download_urls": {
                        "pdf_url": "http://localhost:8000/api/v1/downloads/a.pdf",
                        "readme_url": "http://localhost:8000/api/v1/downloads/a.md",
                    }
                },
            )
        return httpx.Response(404)

    _patch_async_client(monkeypatch, handler)
    for _ in range(2):
        exit_code = await run_async_smoke_test(
            base_url="http://smoke",
            repo_url="https://github.com/octocat/Hello-World",
            template="GEMASTIK",
            notes="Async notes",
            token="test-token",
            idempotency_key="stable-smoke-key",
            clock=lambda: 0.0,
        )
        assert exit_code == 0

    assert seen_keys == ["stable-smoke-key", "stable-smoke-key"]


@pytest.mark.asyncio
async def test_polling_backoff_is_capped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    poll_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal poll_count
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            return httpx.Response(
                202,
                json={"job_id": "job-2", "project_id": "project-2", "status": "QUEUED"},
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-2":
            poll_count += 1
            if poll_count < 8:
                return httpx.Response(
                    200,
                    json={
                        "job_id": "job-2",
                        "project_id": "project-2",
                        "status": "RUNNING",
                        "step": "EMBEDDING",
                        "progress": 20,
                    },
                )
            return httpx.Response(
                200,
                json={
                    "job_id": "job-2",
                    "project_id": "project-2",
                    "status": "COMPLETED",
                    "step": "COMPLETED",
                    "progress": 100,
                    "result_available": True,
                },
            )
        if request.url.path == "/api/v1/projects/project-2/exports":
            return httpx.Response(
                200,
                json={
                    "download_urls": {
                        "pdf_url": "http://localhost:8000/api/v1/downloads/a.pdf",
                        "readme_url": "http://localhost:8000/api/v1/downloads/a.md",
                    }
                },
            )
        return httpx.Response(404)

    _patch_async_client(monkeypatch, handler)
    delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        delays.append(delay)

    exit_code = await run_async_smoke_test(
        base_url="http://smoke",
        repo_url="https://github.com/octocat/Hello-World",
        template="GEMASTIK",
        notes="Async notes",
        timeout_seconds=600.0,
        token="test-token",
        sleep=fake_sleep,
        clock=lambda: 0.0,
    )

    assert exit_code == 0
    assert delays == [1.0, 1.5, 2.25, 3.375, 5.0625, 7.59375, 10.0]
    assert max(delays) == 10.0


def test_main_returns_nonzero_when_job_fails(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            return httpx.Response(
                202,
                json={"job_id": "job-3", "project_id": "project-3", "status": "QUEUED"},
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-3":
            return httpx.Response(
                200,
                json={
                    "job_id": "job-3",
                    "project_id": "project-3",
                    "status": "FAILED",
                    "step": "FAILED",
                    "progress": 0,
                    "error_code": "INVALID_REPO_URL",
                    "message": "Repository not found.",
                    "result_available": False,
                },
            )
        return httpx.Response(404)

    _patch_async_client(monkeypatch, handler)
    caplog.set_level(logging.INFO)
    exit_code = main(
        [
            "--base-url",
            "http://smoke",
            "--token",
            "top-secret-token",
            "--timeout",
            "10",
        ]
    )

    assert exit_code == 1
    assert "error_code=INVALID_REPO_URL" in caplog.text
    assert "top-secret-token" not in caplog.text


def test_main_returns_nonzero_on_create_rejection(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            401,
            json={"error_code": "UNAUTHORIZED", "message": "Authentication is required."},
        )

    _patch_async_client(monkeypatch, handler)
    caplog.set_level(logging.INFO)
    exit_code = main(["--base-url", "http://smoke", "--token", "bad-token"])

    assert exit_code == 1
    assert "status 401" in caplog.text
    assert "UNAUTHORIZED" in caplog.text
    assert "bad-token" not in caplog.text


def test_main_returns_nonzero_when_polling_times_out(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            return httpx.Response(
                202,
                json={"job_id": "job-4", "project_id": "project-4", "status": "QUEUED"},
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-4":
            return httpx.Response(
                200,
                json={
                    "job_id": "job-4",
                    "project_id": "project-4",
                    "status": "RUNNING",
                    "step": "GENERATING_README",
                    "progress": 70,
                },
            )
        return httpx.Response(404)

    _patch_async_client(monkeypatch, handler)
    caplog.set_level(logging.INFO)
    exit_code = main(
        ["--base-url", "http://smoke", "--token", "timeout-token", "--timeout", "0.01"]
    )

    assert exit_code == 1
    assert "Timed out" in caplog.text
    assert "timeout-token" not in caplog.text


@pytest.mark.asyncio
async def test_run_requires_result_available_before_export(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/api/v1/projects":
            return httpx.Response(
                202,
                json={"job_id": "job-5", "project_id": "project-5", "status": "QUEUED"},
            )
        if request.method == "GET" and request.url.path == "/api/v1/jobs/job-5":
            return httpx.Response(
                200,
                json={
                    "job_id": "job-5",
                    "project_id": "project-5",
                    "status": "COMPLETED",
                    "step": "COMPLETED",
                    "progress": 100,
                    "result_available": False,
                },
            )
        return httpx.Response(404)

    _patch_async_client(monkeypatch, handler)
    with pytest.raises(SmokeTestFailure, match="without an available project result"):
        await run_async_smoke_test(
            base_url="http://smoke",
            repo_url="https://github.com/octocat/Hello-World",
            template="GEMASTIK",
            notes="Async notes",
            timeout_seconds=10.0,
            token="test-token",
            clock=lambda: 0.0,
        )
