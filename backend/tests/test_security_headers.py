import re

import httpx
import pytest

from app.core.config import Settings
from app.main import create_app

REQUEST_ID_PATTERN = re.compile(r"^[0-9a-f]{32}$")


def _settings(**overrides: object) -> Settings:
    kwargs: dict[str, object] = {
        "environment": "development",
        "export_dir": "/tmp/proyekrapi-exports",
        "chroma_dir": "/tmp/proyekrapi-chroma",
    }
    kwargs.update(overrides)
    return Settings(_env_file=None, **kwargs)


def _production_settings() -> Settings:
    return _settings(
        environment="production",
        auth_mode="clerk",
        export_storage="r2",
        database_url="postgresql://user:pass@localhost:5432/proyekrapi",
        clerk_issuer="https://clerk.example.com",
        clerk_jwks_url="https://clerk.example.com/.well-known/jwks.json",
        clerk_authorized_parties="https://app.example.com",
        upstash_redis_rest_url="https://redis.example.com",
        upstash_redis_rest_token="upstash-token",
        r2_account_id="account-id",
        r2_access_key_id="access-key",
        r2_secret_access_key="secret-key",
        r2_bucket="bucket",
        r2_endpoint="https://r2.example.com",
        groq_api_key="gsk_test_key",
        inngest_event_key="inngest-event-key",
        inngest_signing_key="inngest-signing-key",
        cors_origins="https://app.example.com",
        embedding_provider="gemini",
        gemini_api_key="gemini-key",
        vector_store="postgres",
    )


@pytest.mark.asyncio
async def test_security_headers_present_on_success() -> None:
    app = create_app(settings=_settings())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health")

    assert resp.status_code == 200
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"
    assert resp.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "content-security-policy" in resp.headers
    assert "clerk.accounts.dev" in resp.headers["content-security-policy"]
    assert REQUEST_ID_PATTERN.match(resp.headers["x-request-id"])


@pytest.mark.asyncio
async def test_security_headers_present_on_error() -> None:
    app = create_app(settings=_settings())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/does-not-exist")

    assert resp.status_code == 404
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"
    assert REQUEST_ID_PATTERN.match(resp.headers["x-request-id"])


@pytest.mark.asyncio
async def test_request_id_echoes_incoming_value() -> None:
    app = create_app(settings=_settings())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health", headers={"X-Request-ID": "trace-abc-123"})

    assert resp.headers["x-request-id"] == "trace-abc-123"


@pytest.mark.asyncio
async def test_request_id_rejects_invalid_incoming_value() -> None:
    app = create_app(settings=_settings())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health", headers={"X-Request-ID": "bad value\n"})

    assert REQUEST_ID_PATTERN.match(resp.headers["x-request-id"])


@pytest.mark.asyncio
async def test_hsts_only_present_in_production() -> None:
    dev_app = create_app(settings=_settings())
    dev_transport = httpx.ASGITransport(app=dev_app)
    async with httpx.AsyncClient(transport=dev_transport, base_url="http://testserver") as client:
        dev_resp = await client.get("/api/v1/health")
    assert "strict-transport-security" not in dev_resp.headers

    prod_app = create_app(settings=_production_settings())
    prod_transport = httpx.ASGITransport(app=prod_app)
    async with httpx.AsyncClient(transport=prod_transport, base_url="http://testserver") as client:
        prod_resp = await client.get("/api/v1/health")
    assert prod_resp.headers["strict-transport-security"] == "max-age=31536000; includeSubDomains"


@pytest.mark.asyncio
async def test_csp_connect_src_gated_by_environment() -> None:
    dev_app = create_app(settings=_settings())
    dev_transport = httpx.ASGITransport(app=dev_app)
    async with httpx.AsyncClient(transport=dev_transport, base_url="http://testserver") as client:
        dev_resp = await client.get("/api/v1/health")
    assert "http://localhost:8000" in dev_resp.headers["content-security-policy"]

    prod_app = create_app(settings=_production_settings())
    prod_transport = httpx.ASGITransport(app=prod_app)
    async with httpx.AsyncClient(transport=prod_transport, base_url="http://testserver") as client:
        prod_resp = await client.get("/api/v1/health")
    assert "http://localhost:8000" not in prod_resp.headers["content-security-policy"]
    assert "https://*.clerk.accounts.dev" in prod_resp.headers["content-security-policy"]
