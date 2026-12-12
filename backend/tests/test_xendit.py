import json
from datetime import UTC, datetime

import httpx
import pytest

from app.core.config import Settings
from app.core.exceptions import AppError
from app.services.xendit import XenditClient


def _settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "xendit_secret_key": "xnd_test_key",
        "xendit_webhook_token": "token",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def _client(handler: httpx.MockTransport) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=handler,
        base_url="https://api.xendit.co",
        auth=("xnd_test_key", ""),
    )


@pytest.mark.asyncio
async def test_create_invoice_payload_and_parsing() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["auth"] = request.headers.get("authorization")
        captured["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "id": "inv_1",
                "invoice_url": "https://checkout-staging.xendit.co/web/1",
                "amount": 99000,
                "currency": "IDR",
                "status": "PENDING",
                "expiry_date": "2026-12-20T00:00:00.000Z",
            },
        )

    settings = _settings(xendit_invoice_duration_seconds=3600)
    async with _client(httpx.MockTransport(handler)) as http:
        client = XenditClient(settings, http)
        invoice = await client.create_invoice(
            external_id="bill_1",
            amount=99000,
            description="ProyekRapi Pro",
            payer_email="user@example.com",
        )

    assert captured["path"] == "/v2/invoices/"
    assert str(captured["auth"]).startswith("Basic ")
    body = captured["body"]
    assert body["external_id"] == "bill_1"
    assert body["amount"] == 99000
    assert body["currency"] == "IDR"
    assert body["invoice_duration"] == 3600
    assert body["payer_email"] == "user@example.com"
    assert invoice.id == "inv_1"
    assert invoice.expires_at == datetime(2026, 12, 20, tzinfo=UTC)


@pytest.mark.asyncio
async def test_find_invoice_by_external_id() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["query"] = request.url.params.get("external_id")
        return httpx.Response(
            200,
            json=[
                {
                    "id": "inv_found",
                    "external_id": "bill_found",
                    "invoice_url": "https://checkout-staging.xendit.co/web/found",
                    "amount": 99000,
                    "currency": "IDR",
                    "status": "PENDING",
                }
            ],
        )

    async with _client(httpx.MockTransport(handler)) as http:
        client = XenditClient(_settings(), http)
        invoice = await client.find_invoice_by_external_id("bill_found")

    assert captured["path"] == "/v2/invoices"
    assert captured["query"] == "bill_found"
    assert invoice is not None
    assert invoice.id == "inv_found"


@pytest.mark.asyncio
async def test_create_invoice_provider_error_is_billing_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error_code": "SERVER_ERROR"})

    async with _client(httpx.MockTransport(handler)) as http:
        client = XenditClient(_settings(), http)
        with pytest.raises(AppError) as exc:
            await client.create_invoice(
                external_id="bill_1",
                amount=99000,
                description="ProyekRapi Pro",
                payer_email=None,
            )

    assert exc.value.error_code.value == "BILLING_UNAVAILABLE"
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_create_invoice_requires_secret_key() -> None:
    settings = _settings(xendit_secret_key="")

    async with httpx.AsyncClient(base_url="https://api.xendit.co") as http:
        client = XenditClient(settings, http)
        with pytest.raises(AppError) as exc:
            await client.create_invoice(
                external_id="bill_1",
                amount=99000,
                description="ProyekRapi Pro",
                payer_email=None,
            )

    assert exc.value.error_code.value == "BILLING_UNAVAILABLE"


@pytest.mark.asyncio
async def test_subscription_session_uses_api_version_and_returns_link() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["version"] = request.headers.get("api-version")
        captured["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={"id": "sess_1", "payment_link_url": "https://checkout.xendit.co/s/1"},
        )

    async with _client(httpx.MockTransport(handler)) as http:
        client = XenditClient(_settings(), http)
        session = await client.create_subscription_session(
            reference_id="user_1",
            amount=99000,
            customer_email="user@example.com",
            description="ProyekRapi Pro",
        )

    assert captured["version"] == "2026-01-01"
    body = captured["body"]
    assert body["session_type"] == "SUBSCRIPTION"
    assert body["subscription"]["schedule"]["interval"] == "MONTH"
    assert session.session_id == "sess_1"
    assert session.payment_link_url.endswith("/s/1")
