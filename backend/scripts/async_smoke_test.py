import argparse
import asyncio
import logging
import os
import sys
import time
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

logger = logging.getLogger(__name__)

BACKEND_DIR: Path = Path(__file__).resolve().parent.parent
DEFAULT_BASE_URL: str = "http://localhost:8000"
DEFAULT_REPO_URL: str = "https://github.com/octocat/Hello-World"
DEFAULT_NOTES: str = "Ringkasan proyek untuk verifikasi end-to-end alur async ProyekRapi AI."
DEFAULT_TIMEOUT_SECONDS: float = 300.0
HTTP_TIMEOUT_SECONDS: float = 30.0
POLL_INITIAL_SECONDS: float = 1.0
POLL_FACTOR: float = 1.5
POLL_MAX_SECONDS: float = 10.0
TOKEN_ENV_VAR: str = "PROYEKRAPI_SMOKE_TOKEN"
DEV_TOKEN: str = "dev"
AUTHORIZATION_SCHEME: str = "Bearer"
NON_TERMINAL_STATUSES: frozenset[str] = frozenset({"QUEUED", "RUNNING"})
REDACTED_QUERY_KEYS: frozenset[str] = frozenset(
    {
        "x-amz-signature",
        "x-amz-credential",
        "x-amz-security-token",
        "signature",
        "sig",
        "token",
        "key",
    }
)
IDEMPOTENCY_PREFIX: str = "async-smoke"


class SmokeTestFailure(RuntimeError):
    pass


def _ensure_backend_on_path() -> None:
    backend_path = str(BACKEND_DIR)
    if backend_path not in sys.path:
        sys.path.insert(0, backend_path)


def redact_url(url: str) -> str:
    parts = urlsplit(url)
    if not parts.query:
        return urlunsplit(parts._replace(fragment=""))
    query = [
        (name, value if name.lower() not in REDACTED_QUERY_KEYS else "REDACTED")
        for name, value in parse_qsl(parts.query, keep_blank_values=True)
    ]
    return urlunsplit(
        (
            parts.scheme,
            parts.netloc,
            parts.path,
            urlencode(query),
            "",
        )
    )


def resolve_token(
    token: str | None,
    environ: Mapping[str, str] | None = None,
) -> str:
    if token is not None:
        stripped = token.strip()
        if stripped:
            return stripped
    source = environ if environ is not None else os.environ
    return source.get(TOKEN_ENV_VAR, "").strip() or DEV_TOKEN


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"{AUTHORIZATION_SCHEME} {token}"}


def resolve_idempotency_key(value: str | None) -> str:
    normalized = (value or "").strip()
    return normalized or f"{IDEMPOTENCY_PREFIX}-{uuid.uuid4()}"


def _response_detail(response: httpx.Response) -> str:
    text = response.text.strip().replace("\n", " ")
    return text[:500] if text else "<empty body>"


async def _create_project(
    client: httpx.AsyncClient,
    payload: dict[str, object],
    headers: dict[str, str],
) -> dict[str, object]:
    response = await client.post("/api/v1/projects", json=payload, headers=headers)
    if response.status_code != 202:
        raise SmokeTestFailure(
            f"Create project failed with status {response.status_code}: "
            f"{_response_detail(response)}"
        )
    body = response.json()
    if not isinstance(body, dict):
        raise SmokeTestFailure("Create project response is not a JSON object.")
    job_id = body.get("job_id")
    project_id = body.get("project_id")
    if not isinstance(job_id, str) or not job_id:
        raise SmokeTestFailure("Create project response is missing job_id.")
    if not isinstance(project_id, str) or not project_id:
        raise SmokeTestFailure("Create project response is missing project_id.")
    logger.info(
        "Create accepted: job_id=%s project_id=%s status=%s",
        job_id,
        project_id,
        body.get("status"),
    )
    return body


async def _poll_job(
    client: httpx.AsyncClient,
    job_id: str,
    headers: dict[str, str],
    *,
    timeout_seconds: float,
    sleep: Callable[[float], Awaitable[object]],
    clock: Callable[[], float],
) -> dict[str, object]:
    deadline = clock() + timeout_seconds
    delay = min(POLL_INITIAL_SECONDS, POLL_MAX_SECONDS)
    attempts = 0
    while True:
        attempts += 1
        response = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
        if response.status_code != 200:
            raise SmokeTestFailure(
                f"Job status failed with status {response.status_code}: "
                f"{_response_detail(response)}"
            )
        body = response.json()
        if not isinstance(body, dict):
            raise SmokeTestFailure("Job status response is not a JSON object.")
        status = body.get("status")
        logger.info(
            "Poll %d: status=%s step=%s progress=%s result_available=%s",
            attempts,
            status,
            body.get("step"),
            body.get("progress"),
            body.get("result_available"),
        )
        if status == "COMPLETED":
            return body
        if status == "FAILED":
            raise SmokeTestFailure(
                f"Job {job_id} failed with error_code={body.get('error_code')} "
                f"message={body.get('message')}"
            )
        if status not in NON_TERMINAL_STATUSES:
            raise SmokeTestFailure(f"Job {job_id} returned unknown status {status!r}.")
        remaining = deadline - clock()
        if remaining <= 0:
            raise SmokeTestFailure(
                f"Timed out after {timeout_seconds:.1f}s waiting for job {job_id} "
                f"(last status={status}, step={body.get('step')})."
            )
        pause = min(delay, POLL_MAX_SECONDS, remaining)
        await sleep(pause)
        delay = min(delay * POLL_FACTOR, POLL_MAX_SECONDS)


async def _request_export(
    client: httpx.AsyncClient,
    project_id: str,
    headers: dict[str, str],
) -> dict[str, str]:
    response = await client.post(
        f"/api/v1/projects/{project_id}/exports",
        headers=headers,
    )
    if response.status_code != 200:
        raise SmokeTestFailure(
            f"Export failed with status {response.status_code}: {_response_detail(response)}"
        )
    body = response.json()
    if not isinstance(body, dict):
        raise SmokeTestFailure("Export response is not a JSON object.")
    download_urls = body.get("download_urls")
    if not isinstance(download_urls, dict):
        raise SmokeTestFailure("Export response is missing download_urls.")
    pdf_url = download_urls.get("pdf_url")
    readme_url = download_urls.get("readme_url")
    if not isinstance(pdf_url, str) or not isinstance(readme_url, str):
        raise SmokeTestFailure("Export response is missing pdf_url/readme_url.")
    return {"pdf_url": pdf_url, "readme_url": readme_url}


async def run_async_smoke_test(
    *,
    base_url: str,
    repo_url: str,
    template: str,
    notes: str,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    token: str | None = None,
    idempotency_key: str | None = None,
    sleep: Callable[[float], Awaitable[object]] | None = None,
    clock: Callable[[], float] | None = None,
) -> int:
    token_value = resolve_token(token)
    key = resolve_idempotency_key(idempotency_key)
    headers = _auth_headers(token_value)
    headers["Idempotency-Key"] = key
    payload: dict[str, object] = {
        "repo_url": repo_url,
        "template_type": template,
        "text_notes": notes,
    }
    sleep_fn = sleep if sleep is not None else asyncio.sleep
    clock_fn = clock if clock is not None else time.monotonic
    logger.info(
        "Async smoke start: base_url=%s template=%s auth=%s idempotency_key=%s",
        base_url.rstrip("/"),
        template,
        "provided" if token_value != DEV_TOKEN else "dev",
        key,
    )

    async with httpx.AsyncClient(
        base_url=base_url.rstrip("/"),
        timeout=httpx.Timeout(HTTP_TIMEOUT_SECONDS),
    ) as client:
        created = await _create_project(client, payload, headers)
        job_id = str(created["job_id"])
        project_id = str(created["project_id"])
        completed = await _poll_job(
            client,
            job_id,
            headers,
            timeout_seconds=timeout_seconds,
            sleep=sleep_fn,
            clock=clock_fn,
        )
        if completed.get("result_available") is not True:
            raise SmokeTestFailure(f"Job {job_id} completed without an available project result.")
        urls = await _request_export(client, project_id, headers)
        logger.info("Export ready: pdf_url=%s", redact_url(urls["pdf_url"]))
        logger.info("Export ready: readme_url=%s", redact_url(urls["readme_url"]))
    logger.info("Async smoke passed: job_id=%s project_id=%s", job_id, project_id)
    return 0


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    _ensure_backend_on_path()
    from app.schemas.project import TemplateType

    parser = argparse.ArgumentParser(
        description=("Run the async ProyekRapi API smoke test: create, poll, and export.")
    )
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--repo-url", default=DEFAULT_REPO_URL)
    parser.add_argument(
        "--template",
        choices=[template.value for template in TemplateType],
        default=TemplateType.GEMASTIK.value,
    )
    parser.add_argument("--notes", default=DEFAULT_NOTES)
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_SECONDS)
    parser.add_argument(
        "--token",
        default=None,
        help=(
            "Bearer token for Clerk-authenticated deployments. Defaults to the "
            f"{TOKEN_ENV_VAR} environment variable, then the dev token."
        ),
    )
    parser.add_argument(
        "--idempotency-key",
        default=None,
        help=(
            "Stable Idempotency-Key for safe retries. Defaults to a new random "
            f"{IDEMPOTENCY_PREFIX}-<uuid> per run."
        ),
    )
    return parser.parse_args(list(argv) if argv is not None else None)


def main(argv: Sequence[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    args = parse_args(argv)
    try:
        return asyncio.run(
            run_async_smoke_test(
                base_url=args.base_url,
                repo_url=args.repo_url,
                template=args.template,
                notes=args.notes,
                timeout_seconds=args.timeout,
                token=args.token,
                idempotency_key=args.idempotency_key,
            )
        )
    except SmokeTestFailure as exc:
        logger.error("Async smoke test failed: %s", exc)
    except Exception as exc:
        logger.error("Async smoke test failed: %s", exc)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
