import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.auth import DEV_USER_ID
from app.core.config import Settings
from app.core.exceptions import AppError
from app.db.base import Base
from app.db.models import BillingInvoice, Subscription, User
from app.main import create_app
from app.services.xendit import XenditInvoice, XenditSubscriptionSession


def _settings(tmp_path: Path, **overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": "test",
        "auth_mode": "dev",
        "database_url": f"sqlite+aiosqlite:///{tmp_path / 'billing.db'}",
        "export_dir": str(tmp_path / "exports"),
        "chroma_dir": str(tmp_path / "chroma"),
        "rate_limit_enabled": False,
        "billing_enabled": True,
        "xendit_secret_key": "xnd_test",
        "xendit_webhook_token": "callback-token",
        "xendit_pro_price_idr": 99000,
        "xendit_project_pack_price_idr": 29000,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


async def _make_app(tmp_path: Path, **overrides: object) -> tuple[FastAPI, AsyncEngine]:
    app = create_app(settings=_settings(tmp_path, **overrides))
    engine: AsyncEngine = app.state.engine
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    return app, engine


def _client(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"Authorization": "Bearer dev"},
    )


def _fake_invoice(external_id: str, amount: int) -> XenditInvoice:
    return XenditInvoice(
        id=f"inv_{uuid.uuid4().hex[:8]}",
        invoice_url=f"https://checkout-staging.xendit.co/web/{external_id}",
        amount=amount,
        currency="IDR",
        status="PENDING",
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )


@pytest.mark.asyncio
async def test_plans_catalog_uses_settings_prices_and_hides_internal(
    tmp_path: Path,
) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        response = await client.get("/api/v1/billing/plans")

    assert response.status_code == 200
    body = response.json()
    plans = {item["plan"]: item for item in body["items"]}
    assert set(plans) == {"free", "project_pack", "pro"}
    assert plans["pro"]["price_idr"] == 99000
    assert plans["project_pack"]["price_idr"] == 29000
    assert body["current_plan"] == "free"
    await engine.dispose()


@pytest.mark.asyncio
async def test_internal_allowlist_marks_plan_internal(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path, internal_clerk_user_ids="dev_user")
    async with _client(app) as client:
        response = await client.get("/api/v1/billing/plans")
        status = await client.get("/api/v1/billing/status")

    assert response.status_code == 200
    assert response.json()["internal"] is True
    assert status.json()["plan"] == "internal"
    assert status.json()["unlimited"] is True
    await engine.dispose()


@pytest.mark.asyncio
async def test_checkout_is_idempotent_and_uses_server_price(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)

    async def fake_create_invoice(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        return _fake_invoice(external_id, amount)

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        fake_create_invoice,
    )
    headers = {"Idempotency-Key": "idem-checkout-1"}
    async with _client(app) as client:
        first = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers=headers,
        )
        second = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers=headers,
        )

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["invoice_id"] == second.json()["invoice_id"]
    async with app.state.session_factory() as session:
        invoice = await session.scalar(
            select(BillingInvoice).where(BillingInvoice.plan == "pro")
        )
        assert invoice is not None
        assert invoice.amount == 99000
        assert invoice.status == "PENDING"
    await engine.dispose()


@pytest.mark.asyncio
async def test_checkout_rejects_internal_plan_and_disabled_billing(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        internal = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "internal", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-2"},
        )
        free = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "free", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-3"},
        )
    assert internal.status_code == 400
    assert free.status_code == 400
    await engine.dispose()

    disabled_dir = tmp_path / "disabled"
    disabled_dir.mkdir()
    disabled_app, disabled_engine = await _make_app(
        disabled_dir,
        billing_enabled=False,
    )
    async with _client(disabled_app) as client:
        disabled = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-4"},
        )
    assert disabled.status_code == 503
    assert disabled.json()["error_code"] == "BILLING_UNAVAILABLE"
    await disabled_engine.dispose()


@pytest.mark.asyncio
async def test_webhook_grants_pro_once_and_is_idempotent(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)

    async def fake_create_invoice(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        return _fake_invoice(external_id, amount)

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        fake_create_invoice,
    )
    async with _client(app) as client:
        checkout = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-webhook"},
        )
    invoice_id = checkout.json()["invoice_id"]
    async with app.state.session_factory() as session:
        invoice = await session.get(BillingInvoice, uuid.UUID(invoice_id))
        assert invoice is not None
        provider_id = invoice.provider_invoice_id
        external_id = invoice.external_id
    payload = {
        "id": provider_id,
        "external_id": external_id,
        "status": "PAID",
        "amount": 99000,
        "paid_amount": 99000,
        "currency": "IDR",
    }
    async with _client(app) as client:
        first = await client.post(
            "/api/v1/webhooks/xendit",
            json=payload,
            headers={"x-callback-token": "callback-token"},
        )
        second = await client.post(
            "/api/v1/webhooks/xendit",
            json=payload,
            headers={"x-callback-token": "callback-token"},
        )

    assert first.status_code == 200
    assert first.json()["status"] == "processed"
    assert second.json()["status"] == "duplicate"
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "pro"
    await engine.dispose()


def test_production_billing_requires_keys_and_real_redirects() -> None:
    settings = Settings(
        _env_file=None,
        environment="production",
        billing_enabled=True,
    )

    problems = settings.production_config_problems()

    assert any("xendit_secret_key" in problem for problem in problems)
    assert any("xendit_webhook_token" in problem for problem in problems)
    assert any("xendit_success_redirect_url" in problem for problem in problems)
    assert any("xendit_failure_redirect_url" in problem for problem in problems)


@pytest.mark.asyncio
async def test_subscription_checkout_requires_the_feature_flag(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path, xendit_subscriptions_enabled=False)

    async with _client(app) as client:
        response = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "subscription"},
            headers={"Idempotency-Key": "idem-sub-disabled"},
        )

    assert response.status_code == 503
    assert response.json()["error_code"] == "BILLING_UNAVAILABLE"
    await engine.dispose()


@pytest.mark.asyncio
async def test_checkout_redrives_a_zombie_pending_invoice(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        await client.get("/api/v1/billing/plans")
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        session.add(
            BillingInvoice(
                user_id=user.id,
                plan="pro",
                provider_invoice_id="bill_zombie",
                external_id="bill_zombie",
                idempotency_key="idem-zombie",
                amount=99000,
                invoice_url="",
            )
        )
        await session.commit()

    async def fake_find_invoice(
        self: object,
        external_id: str,
    ) -> XenditInvoice:
        return XenditInvoice(
            id="inv_recovered",
            invoice_url="https://checkout-staging.xendit.co/web/recovered",
            amount=99000,
            currency="IDR",
            status="PENDING",
            expires_at=None,
        )

    async def fail_create_invoice(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        raise AssertionError("create_invoice should not be called on recovery")

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.find_invoice_by_external_id",
        fake_find_invoice,
    )
    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        fail_create_invoice,
    )
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-zombie"},
        )
    assert response.status_code == 200
    assert response.json()["invoice_url"].startswith("https://checkout-staging")
    async with app.state.session_factory() as session:
        invoice = await session.scalar(
            select(BillingInvoice).where(BillingInvoice.idempotency_key == "idem-zombie")
        )
        assert invoice is not None
        assert invoice.invoice_url.startswith("https://checkout-staging")
        assert invoice.provider_invoice_id == "inv_recovered"
    await engine.dispose()


@pytest.mark.asyncio
async def test_internal_user_cannot_checkout(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path, internal_clerk_user_ids="dev_user")
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-internal"},
        )
    assert response.status_code == 409
    assert response.json()["error_code"] == "CONFLICT"
    await engine.dispose()


@pytest.mark.asyncio
async def test_pack_paid_while_pro_active_extends_pro(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        await client.get("/api/v1/billing/plans")
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        user.plan = "pro"
        old_end = datetime.now(UTC) + timedelta(days=10)
        session.add(
            Subscription(
                user_id=user.id,
                plan="pro",
                status="active",
                current_period_end=old_end,
            )
        )
        session.add(
            BillingInvoice(
                user_id=user.id,
                plan="project_pack",
                provider_invoice_id="inv_pack_late",
                external_id="bill_pack_late",
                amount=29000,
                invoice_url="https://checkout.xendit.co/web/late",
            )
        )
        await session.commit()
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "id": "inv_pack_late",
                "external_id": "bill_pack_late",
                "status": "PAID",
                "amount": 29000,
                "paid_amount": 29000,
            },
            headers={"x-callback-token": "callback-token"},
        )
    assert response.json()["status"] == "processed"
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "pro"
        subscription = await session.scalar(select(Subscription))
        assert subscription is not None
        assert subscription.plan == "pro"
        assert subscription.current_period_end is not None
        period_end = subscription.current_period_end
        if period_end.tzinfo is None:
            period_end = period_end.replace(tzinfo=UTC)
        assert period_end > old_end
    await engine.dispose()


@pytest.mark.asyncio
async def test_subscription_activation_works_with_existing_pack_row(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        await client.get("/api/v1/billing/plans")
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        user.plan = "project_pack"
        session.add(
            Subscription(
                user_id=user.id,
                plan="project_pack",
                status="active",
            )
        )
        await session.commit()
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "event": "recurring_plan.activated",
                "id": "evt_pack_to_pro",
                "data": {
                    "reference_id": DEV_USER_ID,
                    "recurring_plan_id": "repl_upgrade",
                },
            },
            headers={"x-callback-token": "callback-token"},
        )
    assert response.json()["status"] == "processed"
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "pro"
    await engine.dispose()


@pytest.mark.asyncio
async def test_project_pack_checkout_is_rejected_while_pro_is_active(tmp_path: Path) -> None:
    app, engine = await _make_app(tmp_path)
    async with _client(app) as client:
        await client.get("/api/v1/billing/plans")
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        user.plan = "pro"
        session.add(
            Subscription(
                user_id=user.id,
                plan="pro",
                status="active",
                current_period_end=datetime.now(UTC) + timedelta(days=20),
            )
        )
        await session.commit()
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "project_pack", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-pack-pro"},
        )
    assert response.status_code == 409
    assert response.json()["error_code"] == "CONFLICT"
    await engine.dispose()


@pytest.mark.asyncio
async def test_subscription_checkout_creates_pending_subscription_and_activates(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path, xendit_subscriptions_enabled=True)

    async def fake_session(
        self: object,
        reference_id: str,
        amount: int,
        customer_email: str | None,
        description: str,
    ) -> XenditSubscriptionSession:
        return XenditSubscriptionSession(
            session_id="sess_1",
            payment_link_url="https://checkout.xendit.co/s/1",
        )

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_subscription_session",
        fake_session,
    )
    async with _client(app) as client:
        checkout = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "subscription"},
            headers={"Idempotency-Key": "idem-sub"},
        )
    assert checkout.status_code == 200
    assert checkout.json()["mode"] == "subscription"

    async with app.state.session_factory() as session:
        invoice = await session.scalar(select(BillingInvoice))
        assert invoice is not None
        stored = await session.scalar(select(Subscription))
        assert stored is not None
        assert stored.status == "pending"

    async with _client(app) as client:
        webhook = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "event": "recurring_plan.activated",
                "id": "evt_sub_1",
                "data": {
                    "reference_id": DEV_USER_ID,
                    "recurring_plan_id": "repl_1",
                },
            },
            headers={"x-callback-token": "callback-token"},
        )
    assert webhook.status_code == 200
    assert webhook.json()["status"] == "processed"

    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "pro"
        stored = await session.scalar(select(Subscription))
        assert stored is not None
        assert stored.status == "active"
        assert stored.provider_plan_id == "repl_1"
    await engine.dispose()


@pytest.mark.asyncio
async def test_project_pack_paid_grants_once_and_expired_does_not(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)

    async def fake_create_invoice(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        return _fake_invoice(external_id, amount)

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        fake_create_invoice,
    )
    async with _client(app) as client:
        await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "project_pack", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-pack"},
        )
    async with app.state.session_factory() as session:
        invoice = await session.scalar(select(BillingInvoice))
        assert invoice is not None
        provider_id = invoice.provider_invoice_id
        external_id = invoice.external_id
    payload = {
        "id": provider_id,
        "external_id": external_id,
        "status": "PAID",
        "amount": 29000,
        "paid_amount": 29000,
    }
    async with _client(app) as client:
        paid = await client.post(
            "/api/v1/webhooks/xendit",
            json=payload,
            headers={"x-callback-token": "callback-token"},
        )
    assert paid.json()["status"] == "processed"
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "project_pack"
    await engine.dispose()

    expired_dir = tmp_path / "expired"
    expired_dir.mkdir()
    expired_app, expired_engine = await _make_app(expired_dir, internal_clerk_user_ids="")
    async with _client(expired_app) as client:
        await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "project_pack", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-pack-expired"},
        )
    async with expired_app.state.session_factory() as session:
        invoice = await session.scalar(select(BillingInvoice))
        assert invoice is not None
        provider_id = invoice.provider_invoice_id
        external_id = invoice.external_id
    async with _client(expired_app) as client:
        expired = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "id": provider_id,
                "external_id": external_id,
                "status": "EXPIRED",
                "amount": 29000,
            },
            headers={"x-callback-token": "callback-token"},
        )
    assert expired.json()["status"] == "processed"
    async with expired_app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "free"
    await expired_engine.dispose()


@pytest.mark.asyncio
async def test_provider_failure_marks_invoice_failed(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)

    async def raise_unavailable(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        from app.core.exceptions import ErrorCode

        raise AppError(503, ErrorCode.BILLING_UNAVAILABLE, "down")

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        raise_unavailable,
    )
    async with _client(app) as client:
        response = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-provider-fail"},
        )
    assert response.status_code == 503
    async with app.state.session_factory() as session:
        invoice = await session.scalar(select(BillingInvoice))
        assert invoice is not None
        assert invoice.status == "FAILED"
    await engine.dispose()


@pytest.mark.asyncio
async def test_webhook_rejects_bad_token_and_amount_mismatch(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app, engine = await _make_app(tmp_path)

    async def fake_create_invoice(
        self: object,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        return _fake_invoice(external_id, amount)

    monkeypatch.setattr(
        "app.services.xendit.XenditClient.create_invoice",
        fake_create_invoice,
    )
    async with _client(app) as client:
        checkout = await client.post(
            "/api/v1/billing/checkout",
            json={"plan": "pro", "mode": "invoice"},
            headers={"Idempotency-Key": "idem-mismatch"},
        )
    assert checkout.status_code == 200
    async with app.state.session_factory() as session:
        invoice = await session.scalar(
            select(BillingInvoice).where(BillingInvoice.plan == "pro")
        )
        assert invoice is not None
        provider_id = invoice.provider_invoice_id
    async with _client(app) as client:
        mismatch = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "id": provider_id,
                "external_id": invoice.external_id,
                "status": "PAID",
                "amount": 1,
                "paid_amount": 1,
            },
            headers={"x-callback-token": "callback-token"},
        )
        bad_token = await client.post(
            "/api/v1/webhooks/xendit",
            json={"id": "inv_x", "status": "PAID", "amount": 99000},
            headers={"x-callback-token": "wrong"},
        )
    assert mismatch.status_code == 200
    assert mismatch.json()["status"] == "amount_mismatch"
    assert bad_token.status_code == 401
    assert bad_token.json()["error_code"] == "INVALID_WEBHOOK"

    async with _client(app) as client:
        corrected = await client.post(
            "/api/v1/webhooks/xendit",
            json={
                "id": provider_id,
                "external_id": invoice.external_id,
                "status": "PAID",
                "amount": 99000,
                "paid_amount": 99000,
            },
            headers={"x-callback-token": "callback-token"},
        )
    assert corrected.json()["status"] == "processed"
    async with app.state.session_factory() as session:
        user = await session.get(User, uuid.UUID(DEV_USER_ID))
        assert user is not None
        assert user.plan == "pro"
    await engine.dispose()
