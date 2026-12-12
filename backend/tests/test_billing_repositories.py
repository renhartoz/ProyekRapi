import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.repositories import BillingRepository, UserRepository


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


async def _user_id(session: AsyncSession) -> uuid.UUID:
    user = await UserRepository(session).upsert_by_clerk_id("clerk_billing", "b@example.com", "B")
    return user.id


@pytest.mark.asyncio
async def test_invoice_round_trip_and_idempotency(session_factory) -> None:
    async with session_factory() as session:
        repo = BillingRepository(session)
        user_id = await _user_id(session)
        invoice = await repo.create_invoice(
            user_id=user_id,
            plan="pro",
            provider_invoice_id="inv_1",
            external_id="ext_1",
            amount=99000,
            invoice_url="https://checkout.xendit.co/web/1",
            expires_at=datetime.now(UTC) + timedelta(days=7),
            idempotency_key="idem_1",
        )
        await session.commit()

        found = await repo.get_invoice_by_external_id("ext_1")
        assert found is not None
        assert found.id == invoice.id
        assert found.status == "PENDING"
        assert await repo.get_invoice_by_idempotency(user_id, "idem_1") is not None

        with pytest.raises(IntegrityError):
            await repo.create_invoice(
                user_id=user_id,
                plan="pro",
                provider_invoice_id="inv_2",
                external_id="ext_2",
                amount=99000,
                invoice_url="https://checkout.xendit.co/web/2",
                expires_at=None,
                idempotency_key="idem_1",
            )
        await session.rollback()


@pytest.mark.asyncio
async def test_subscription_round_trip(session_factory) -> None:
    async with session_factory() as session:
        repo = BillingRepository(session)
        user_id = await _user_id(session)
        period_end = datetime.now(UTC) + timedelta(days=30)
        subscription = await repo.upsert_subscription(
            user_id=user_id,
            plan="pro",
            status="active",
            provider_subscription_id="sub_1",
            provider_plan_id="repl_1",
            current_period_start=datetime.now(UTC),
            current_period_end=period_end,
        )
        await session.commit()

        found = await repo.get_subscription(user_id)
        assert found is not None
        assert found.id == subscription.id
        assert found.provider_plan_id == "repl_1"
        assert found.current_period_end == period_end


@pytest.mark.asyncio
async def test_payment_event_dedupe(session_factory) -> None:
    async with session_factory() as session:
        repo = BillingRepository(session)
        user_id = await _user_id(session)
        first = await repo.add_event(
            user_id=user_id,
            provider_event_id="evt_1",
            event_type="invoice.paid",
            status="PAID",
            amount=99000,
            payload={"id": "evt_1"},
        )
        assert first.id is not None
        await session.commit()

        assert await repo.get_event("xendit", "evt_1") is not None
        with pytest.raises(IntegrityError):
            await repo.add_event(
                user_id=user_id,
                provider_event_id="evt_1",
                event_type="invoice.paid",
                status="PAID",
                amount=99000,
                payload={"id": "evt_1"},
            )
        await session.rollback()
