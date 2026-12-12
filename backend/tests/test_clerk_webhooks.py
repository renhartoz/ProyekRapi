import base64
import hashlib
import hmac
import json
import time
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select

from app.core.config import Settings
from app.db.base import Base
from app.db.models import Job, Project, User
from app.main import create_app

_SECRET = b"clerk-test-secret"


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        auth_mode="dev",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'clerk.db'}",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
        rate_limit_enabled=False,
        clerk_webhook_secret="whsec_" + base64.b64encode(_SECRET).decode(),
    )


async def _make_app(tmp_path: Path) -> tuple[FastAPI, uuid.UUID]:
    app = create_app(settings=_settings(tmp_path))
    engine = app.state.engine
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with app.state.session_factory() as session:
        user = User(clerk_user_id="clerk_delete", email="delete@example.com", name="Delete Me")
        session.add(user)
        await session.flush()
        project = Project(user_id=user.id, title="demo", status="COMPLETED")
        session.add(project)
        await session.flush()
        session.add(
            Job(
                user_id=user.id,
                project_id=project.id,
                status="COMPLETED",
                step="COMPLETED",
            )
        )
        await session.commit()
        user_id = user.id
    return app, user_id


def _sign(body: bytes, message_id: str, timestamp: str) -> str:
    signed = f"{message_id}.{timestamp}.".encode() + body
    digest = hmac.new(_SECRET, signed, hashlib.sha256).digest()
    return "v1," + base64.b64encode(digest).decode()


def _headers(body: bytes, message_id: str = "msg_1") -> dict[str, str]:
    timestamp = str(int(time.time()))
    return {
        "svix-id": message_id,
        "svix-timestamp": timestamp,
        "svix-signature": _sign(body, message_id, timestamp),
        "content-type": "application/json",
    }


@pytest.mark.asyncio
async def test_clerk_user_deleted_anonymizes_and_removes_personal_data(tmp_path: Path) -> None:
    app, user_id = await _make_app(tmp_path)
    body = json.dumps(
        {"type": "user.deleted", "data": {"id": "clerk_delete", "object": "user"}}
    ).encode()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/api/v1/webhooks/clerk",
            content=body,
            headers=_headers(body),
        )

    assert response.status_code == 200
    assert response.json()["status"] == "deleted"
    async with app.state.session_factory() as session:
        user = await session.get(User, user_id)
        assert user is not None
        assert user.email is None
        assert user.name == "Deleted user"
        assert user.clerk_user_id.startswith("deleted_")
        assert await session.scalar(select(Project).where(Project.user_id == user_id)) is None
        assert await session.scalar(select(Job).where(Job.user_id == user_id)) is None
    await app.state.engine.dispose()


@pytest.mark.asyncio
async def test_clerk_webhook_rejects_bad_signature(tmp_path: Path) -> None:
    app, _ = await _make_app(tmp_path)
    body = json.dumps({"type": "user.deleted", "data": {"id": "clerk_delete"}}).encode()
    headers = _headers(body)
    headers["svix-signature"] = "v1,invalid"

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/api/v1/webhooks/clerk",
            content=body,
            headers=headers,
        )

    assert response.status_code == 401
    assert response.json()["error_code"] == "INVALID_WEBHOOK"
    await app.state.engine.dispose()


@pytest.mark.asyncio
async def test_clerk_webhook_ignores_unknown_user(tmp_path: Path) -> None:
    app, _ = await _make_app(tmp_path)
    body = json.dumps({"type": "user.deleted", "data": {"id": "clerk_missing"}}).encode()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/api/v1/webhooks/clerk",
            content=body,
            headers=_headers(body, "msg_2"),
        )

    assert response.status_code == 200
    assert response.json()["status"] == "not_found"
    await app.state.engine.dispose()
