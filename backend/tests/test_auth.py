from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.requests import Request

from app.core.auth import CurrentUser, get_current_user, verify_clerk_token
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.base import Base
from app.main import create_app

TEST_ISSUER = "https://clerk.example.com"
TEST_JWKS_URL = "https://clerk.example.com/.well-known/jwks.json"
TEST_AUTHORIZED_PARTY = "https://app.example.com"


def _auth_settings(**overrides: object) -> Settings:
    kwargs: dict[str, object] = {
        "clerk_issuer": TEST_ISSUER,
        "clerk_jwks_url": TEST_JWKS_URL,
        "clerk_authorized_parties": TEST_AUTHORIZED_PARTY,
    }
    kwargs.update(overrides)
    return Settings(_env_file=None, **kwargs)


def _make_keypair() -> tuple[rsa.RSAPrivateKey, rsa.RSAPublicKey]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private_key, private_key.public_key()


def _sign(claims: dict[str, object], private_key: rsa.RSAPrivateKey) -> str:
    return jwt.encode(claims, private_key, algorithm="RS256")


def _valid_claims(**overrides: object) -> dict[str, object]:
    claims: dict[str, object] = {
        "sub": "user_123",
        "iss": TEST_ISSUER,
        "azp": TEST_AUTHORIZED_PARTY,
        "exp": datetime.now(UTC) + timedelta(hours=1),
        "email": "user@example.com",
        "name": "Ada",
    }
    claims.update(overrides)
    return claims


def _make_request(settings: Settings) -> Request:
    state = SimpleNamespace(settings=settings, session_factory=None)
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [],
        "query_string": b"",
        "app": SimpleNamespace(state=state),
    }
    return Request(scope)


def test_verify_clerk_token_returns_claims_for_valid_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    private_key, public_key = _make_keypair()
    settings = _auth_settings()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    token = _sign(_valid_claims(), private_key)

    claims = verify_clerk_token(token, settings)

    assert claims["sub"] == "user_123"
    assert claims["email"] == "user@example.com"
    assert claims["name"] == "Ada"


def test_verify_clerk_token_rejects_expired_token(monkeypatch: pytest.MonkeyPatch) -> None:
    private_key, public_key = _make_keypair()
    settings = _auth_settings()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    token = _sign(_valid_claims(exp=datetime.now(UTC) - timedelta(seconds=1)), private_key)

    with pytest.raises(AppError) as exc_info:
        verify_clerk_token(token, settings)

    assert exc_info.value.status_code == 401
    assert exc_info.value.error_code == ErrorCode.UNAUTHORIZED


def test_verify_clerk_token_rejects_wrong_issuer(monkeypatch: pytest.MonkeyPatch) -> None:
    private_key, public_key = _make_keypair()
    settings = _auth_settings()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    token = _sign(_valid_claims(iss="https://evil.example.com"), private_key)

    with pytest.raises(AppError) as exc_info:
        verify_clerk_token(token, settings)

    assert exc_info.value.status_code == 401
    assert exc_info.value.error_code == ErrorCode.UNAUTHORIZED


def test_verify_clerk_token_rejects_missing_subject(monkeypatch: pytest.MonkeyPatch) -> None:
    private_key, public_key = _make_keypair()
    settings = _auth_settings()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    claims = _valid_claims()
    claims.pop("sub")
    token = _sign(claims, private_key)

    with pytest.raises(AppError) as exc_info:
        verify_clerk_token(token, settings)

    assert exc_info.value.status_code == 401
    assert exc_info.value.error_code == ErrorCode.UNAUTHORIZED


def test_verify_clerk_token_rejects_untrusted_authorized_party(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    private_key, public_key = _make_keypair()
    settings = _auth_settings()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    token = _sign(_valid_claims(azp="https://evil.example.com"), private_key)

    with pytest.raises(AppError) as exc_info:
        verify_clerk_token(token, settings)

    assert exc_info.value.status_code == 401
    assert exc_info.value.error_code == ErrorCode.UNAUTHORIZED


@pytest.mark.asyncio
async def test_get_current_user_dev_returns_deterministic_user() -> None:
    settings = _auth_settings(auth_mode="dev", environment="development")
    request = _make_request(settings)

    user = await get_current_user(request, None)

    assert isinstance(user, CurrentUser)
    assert user.clerk_user_id == "dev_user"
    assert user.email == "dev@proyekrapi.local"
    assert user.plan == "free"


@pytest.mark.asyncio
async def test_get_current_user_dev_rejected_in_production() -> None:
    settings = _auth_settings(auth_mode="dev", environment="production")
    request = _make_request(settings)

    with pytest.raises(AppError) as exc_info:
        await get_current_user(request, None)

    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


@pytest.mark.asyncio
async def test_me_returns_dev_user_without_auth_header(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="dev",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/me")

    assert resp.status_code == 200
    body = resp.json()
    assert body["clerk_user_id"] == "dev_user"
    assert body["email"] == "dev@proyekrapi.local"
    assert body["plan"] == "free"
    assert "id" in body


@pytest.mark.asyncio
async def test_me_requires_token_in_clerk_mode(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        clerk_issuer=TEST_ISSUER,
        clerk_jwks_url=TEST_JWKS_URL,
        clerk_authorized_parties=TEST_AUTHORIZED_PARTY,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/me")

    assert resp.status_code == 401
    assert resp.json()["error_code"] == "UNAUTHORIZED"


@pytest.mark.asyncio
async def test_project_generate_requires_token_in_clerk_mode(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        clerk_issuer=TEST_ISSUER,
        clerk_jwks_url=TEST_JWKS_URL,
        clerk_authorized_parties=TEST_AUTHORIZED_PARTY,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "context",
            },
        )

    assert resp.status_code == 401
    assert resp.json()["error_code"] == "UNAUTHORIZED"


@pytest.mark.asyncio
async def test_download_requires_token_in_clerk_mode(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        clerk_issuer=TEST_ISSUER,
        clerk_jwks_url=TEST_JWKS_URL,
        clerk_authorized_parties=TEST_AUTHORIZED_PARTY,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/downloads/job_auth123_proposal.pdf")

    assert resp.status_code == 401
    assert resp.json()["error_code"] == "UNAUTHORIZED"


@pytest.mark.asyncio
async def test_download_works_in_dev_mode_without_auth(tmp_path) -> None:
    export_dir = tmp_path / "exports"
    export_dir.mkdir(parents=True, exist_ok=True)
    (export_dir / "job_auth123_proposal.pdf").write_bytes(b"%PDF-1.4\n")
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="dev",
        export_dir=str(export_dir),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/downloads/job_auth123_proposal.pdf")

    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/pdf")
    assert resp.content.startswith(b"%PDF-")


@pytest.mark.asyncio
async def test_me_upserts_user_for_valid_token_in_clerk_mode(
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    private_key, public_key = _make_keypair()
    monkeypatch.setattr(
        "app.core.auth._resolve_signing_key", lambda _s, _t: public_key
    )
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'app.db'}",
        clerk_issuer=TEST_ISSUER,
        clerk_jwks_url=TEST_JWKS_URL,
        clerk_authorized_parties=TEST_AUTHORIZED_PARTY,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    async with app.state.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    token = _sign(_valid_claims(), private_key)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get(
            "/api/v1/me", headers={"Authorization": f"Bearer {token}"}
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["clerk_user_id"] == "user_123"
    assert body["email"] == "user@example.com"
    assert body["name"] == "Ada"
    assert body["plan"] == "free"
    assert body["id"]
