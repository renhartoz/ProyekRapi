import httpx
import pytest

from app.core.config import Settings
from app.main import create_app


@pytest.mark.asyncio
async def test_health_reports_degraded_with_development_defaults(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health")

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "degraded",
        "checks": {
            "config": "missing",
            "database": "not_configured",
            "storage": "local",
            "auth": "dev",
        },
    }


@pytest.mark.asyncio
async def test_health_reports_ok_when_fully_configured(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        database_url="postgresql://user:pass@localhost:5432/proyekrapi",
        export_storage="vercel_blob",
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
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health")

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "checks": {
            "config": "ok",
            "database": "configured",
            "storage": "configured",
            "auth": "clerk",
        },
    }


@pytest.mark.asyncio
async def test_health_reports_storage_configured_via_r2(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        database_url="postgresql://user:pass@localhost:5432/proyekrapi",
        export_storage="local",
        r2_bucket="bucket",
        clerk_issuer="https://clerk.example.com",
        clerk_jwks_url="https://clerk.example.com/.well-known/jwks.json",
        clerk_authorized_parties="https://app.example.com",
        upstash_redis_rest_url="https://redis.example.com",
        upstash_redis_rest_token="upstash-token",
        r2_account_id="account-id",
        r2_access_key_id="access-key",
        r2_secret_access_key="secret-key",
        r2_endpoint="https://r2.example.com",
        groq_api_key="gsk_test_key",
        inngest_event_key="inngest-event-key",
        inngest_signing_key="inngest-signing-key",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health")

    body = resp.json()
    assert body["status"] == "ok"
    assert body["checks"]["storage"] == "configured"


@pytest.mark.asyncio
async def test_health_endpoint_does_not_require_external_services() -> None:
    settings = Settings(_env_file=None, environment="development")
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health")

    assert resp.status_code == 200
    assert set(resp.json().keys()) == {"status", "checks"}
    assert set(resp.json()["checks"].keys()) == {"config", "database", "storage", "auth"}
