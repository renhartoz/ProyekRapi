import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.auth import CurrentUser
from app.core.config import Settings
from app.db.base import Base
from app.db.models import Subscription, UsageEvent, User
from app.db.repositories import UserRepository
from app.main import create_app
from app.services.entitlements import PLAN_LIMITS, EntitlementService, Plan, current_period


@pytest.fixture
async def session_factory():
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory
    await engine.dispose()


def _user(user_id: uuid.UUID, plan: str = "free") -> CurrentUser:
    return CurrentUser(
        id=str(user_id),
        clerk_user_id="clerk_1",
        email="u@example.com",
        plan=plan,
    )


async def _create_user(session_factory: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    async with session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id("clerk_1", "u@example.com", "U")
        return user.id


def test_plan_limits_values() -> None:
    assert PLAN_LIMITS[Plan.FREE].projects == 3
    assert PLAN_LIMITS[Plan.FREE].exports == 10
    assert PLAN_LIMITS[Plan.FREE].resets_monthly is True
    assert PLAN_LIMITS[Plan.PRO].projects == 20
    assert PLAN_LIMITS[Plan.PRO].exports == 100
    assert PLAN_LIMITS[Plan.PROJECT_PACK].projects == 1
    assert PLAN_LIMITS[Plan.PROJECT_PACK].exports == 3
    assert PLAN_LIMITS[Plan.PROJECT_PACK].resets_monthly is False
    assert PLAN_LIMITS[Plan.INTERNAL].unlimited is True


def test_current_period_returns_calendar_month() -> None:
    start, end = current_period(datetime(2026, 12, 15, 10, 30, tzinfo=UTC))
    assert start == datetime(2026, 12, 1, tzinfo=UTC)
    assert end == datetime(2027, 1, 1, tzinfo=UTC)

    start2, end2 = current_period(datetime(2026, 1, 5, tzinfo=UTC))
    assert start2 == datetime(2026, 1, 1, tzinfo=UTC)
    assert end2 == datetime(2026, 2, 1, tzinfo=UTC)


@pytest.mark.asyncio
async def test_can_create_project_and_consume_free_plan(session_factory) -> None:
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    assert await service.can_create_project(user) is True
    for _ in range(3):
        await service.consume_project(user)
    assert await service.can_create_project(user) is False


@pytest.mark.asyncio
async def test_project_pack_limits(session_factory) -> None:
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "project_pack")
    service = EntitlementService(settings, session_factory)

    assert await service.can_create_project(user) is True
    await service.consume_project(user)
    assert await service.can_create_project(user) is False

    assert await service.can_export(user) is True
    for _ in range(3):
        await service.consume_export(user)
    assert await service.can_export(user) is False


@pytest.mark.asyncio
async def test_pro_plan_uses_configurable_monthly_limits(session_factory) -> None:
    settings = Settings(_env_file=None, monthly_project_limit=7, monthly_export_limit=9)
    user = _user(await _create_user(session_factory), "pro")
    service = EntitlementService(settings, session_factory)

    limits = service.limits_for(user)
    assert limits.projects == 7
    assert limits.exports == 9

    for _ in range(7):
        await service.consume_project(user)
    assert await service.can_create_project(user) is False


@pytest.mark.asyncio
async def test_internal_allowlist_and_unlimited_quota(session_factory) -> None:
    settings = Settings(
        _env_file=None,
        internal_clerk_user_ids="clerk_1",
        monthly_project_limit=1,
        monthly_export_limit=1,
    )
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    assert service.plan_for(user) is Plan.INTERNAL
    assert await service.effective_plan(user) is Plan.INTERNAL
    for _ in range(50):
        await service.consume_project(user)
        await service.consume_export(user)
    assert await service.can_create_project(user) is True
    assert await service.can_export(user) is True


@pytest.mark.asyncio
async def test_internal_email_allowlist(session_factory) -> None:
    settings = Settings(_env_file=None, internal_emails="U@Example.com")
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    assert service.plan_for(user) is Plan.INTERNAL


@pytest.mark.asyncio
async def test_internal_database_plan_is_unlimited(session_factory) -> None:
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "internal")
    service = EntitlementService(settings, session_factory)

    assert service.plan_for(user) is Plan.INTERNAL
    assert await service.can_create_project(user) is True


@pytest.mark.asyncio
async def test_project_pack_usage_starts_at_purchase(session_factory) -> None:
    settings = Settings(_env_file=None)
    user_id = await _create_user(session_factory)
    user = _user(user_id, "free")
    service = EntitlementService(settings, session_factory)
    await service.consume_project(user)
    await service.consume_project(user)
    async with session_factory() as session:
        await session.execute(
            update(UsageEvent).values(created_at=datetime.now(UTC) - timedelta(days=1))
        )
        await session.commit()

    async with session_factory() as session:
        db_user = await session.get(User, user_id)
        assert db_user is not None
        db_user.plan = "project_pack"
        session.add(
            Subscription(
                user_id=user_id,
                plan="project_pack",
                status="active",
                current_period_start=datetime.now(UTC),
            )
        )
        await session.commit()
    paid_user = _user(user_id, "project_pack")

    assert await service.can_create_project(paid_user) is True
    await service.consume_project(paid_user)
    assert await service.can_create_project(paid_user) is False


@pytest.mark.asyncio
async def test_project_pack_without_period_start_does_not_crash(session_factory) -> None:
    settings = Settings(_env_file=None)
    user_id = await _create_user(session_factory)
    async with session_factory() as session:
        db_user = await session.get(User, user_id)
        assert db_user is not None
        db_user.plan = "project_pack"
        session.add(
            Subscription(
                user_id=user_id,
                plan="project_pack",
                status="active",
                current_period_start=None,
            )
        )
        await session.commit()
    user = _user(user_id, "project_pack")
    service = EntitlementService(settings, session_factory)

    assert await service.can_create_project(user) is True
    summary = await service.usage(user)
    assert summary.plan is Plan.PROJECT_PACK


@pytest.mark.asyncio
async def test_expired_pro_subscription_resolves_free(session_factory) -> None:
    settings = Settings(_env_file=None)
    user_id = await _create_user(session_factory)
    async with session_factory() as session:
        db_user = await session.get(User, user_id)
        assert db_user is not None
        db_user.plan = "pro"
        session.add(
            Subscription(
                user_id=user_id,
                plan="pro",
                status="active",
                current_period_end=datetime.now(UTC) - timedelta(days=1),
            )
        )
        await session.commit()
    user = _user(user_id, "pro")
    service = EntitlementService(settings, session_factory)

    assert await service.effective_plan(user) is Plan.FREE
    async with session_factory() as session:
        refreshed = await session.get(User, user_id)
        assert refreshed is not None
        assert refreshed.plan == "free"
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    await service.consume_project(user)
    async with session_factory() as session:
        await session.execute(
            update(UsageEvent)
            .where(UsageEvent.user_id == uuid.UUID(user.id))
            .values(created_at=datetime.now(UTC) - timedelta(days=40))
        )
        await session.commit()

    assert await service.can_create_project(user) is True
    summary = await service.usage(user)
    assert summary.projects_used == 0


@pytest.mark.asyncio
async def test_usage_summary_reflects_usage(session_factory) -> None:
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    await service.consume_project(user)
    await service.consume_export(user)
    summary = await service.usage(user)

    assert summary.plan is Plan.FREE
    assert summary.projects_used == 1
    assert summary.projects_limit == 3
    assert summary.exports_used == 1
    assert summary.exports_limit == 10
    assert summary.period_start < summary.period_end


@pytest.mark.asyncio
async def test_usage_endpoint_dev_no_db_returns_defaults(tmp_path) -> None:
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
        resp = await client.get("/api/v1/usage")

    assert resp.status_code == 200
    body = resp.json()
    assert body["plan"] == "free"
    assert body["projects"] == {"used": 0, "limit": 3, "remaining": 3}
    assert body["exports"] == {"used": 0, "limit": 10, "remaining": 10}
    assert "period_start" in body
    assert "period_end" in body


@pytest.mark.asyncio
async def test_refund_project_deletes_the_requested_usage_event(session_factory) -> None:
    settings = Settings(_env_file=None)
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    first_id = await service.consume_project(user)
    second_id = await service.consume_project(user)
    assert first_id is not None
    assert second_id is not None
    assert first_id != second_id

    await service.refund_project(user, first_id)

    async with session_factory() as session:
        remaining = list(
            (
                await session.execute(
                    select(UsageEvent).where(
                        UsageEvent.user_id == uuid.UUID(user.id),
                        UsageEvent.kind == "project",
                    )
                )
            )
            .scalars()
            .all()
        )
    assert [event.id for event in remaining] == [second_id]


@pytest.mark.asyncio
async def test_usage_requires_auth_in_clerk_mode(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        auth_mode="clerk",
        clerk_issuer="https://clerk.example.com",
        clerk_jwks_url="https://clerk.example.com/.well-known/jwks.json",
        clerk_authorized_parties="https://app.example.com",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/usage")

    assert resp.status_code == 401
    assert resp.json()["error_code"] == "UNAUTHORIZED"


@pytest.mark.asyncio
async def test_beta_unlimited_bypasses_free_quota(session_factory) -> None:
    settings = Settings(_env_file=None, beta_unlimited=True)
    user = _user(await _create_user(session_factory), "free")
    service = EntitlementService(settings, session_factory)

    for _ in range(5):
        await service.consume_project(user)
        await service.consume_export(user)

    assert await service.can_create_project(user) is True
    assert await service.can_export(user) is True
