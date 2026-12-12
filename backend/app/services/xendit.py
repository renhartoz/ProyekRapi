import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode

logger = logging.getLogger(__name__)

_XENDIT_TIMEOUT_SECONDS = 20.0
_SUBSCRIPTION_API_VERSION = "2026-01-01"


@dataclass(frozen=True)
class XenditInvoice:
    id: str
    invoice_url: str
    amount: int
    currency: str
    status: str
    expires_at: datetime | None


@dataclass(frozen=True)
class XenditSubscriptionSession:
    session_id: str
    payment_link_url: str


def _parse_datetime(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    normalized = value.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed


class XenditClient:
    def __init__(
        self,
        settings: Settings,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings
        self._client = http_client

    def _require_key(self) -> str:
        key = self._settings.xendit_secret_key.strip()
        if not key:
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing is not configured.",
            )
        return key

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        client = self._client
        owned = client is None
        if client is None:
            client = httpx.AsyncClient(
                base_url=self._settings.xendit_api_base,
                auth=(self._require_key(), ""),
                timeout=_XENDIT_TIMEOUT_SECONDS,
            )
        try:
            return await client.request(method, path, **kwargs)
        finally:
            if owned:
                await client.aclose()

    async def create_invoice(
        self,
        external_id: str,
        amount: int,
        description: str,
        payer_email: str | None,
    ) -> XenditInvoice:
        payload: dict[str, Any] = {
            "external_id": external_id,
            "amount": amount,
            "description": description,
            "currency": "IDR",
            "invoice_duration": self._settings.xendit_invoice_duration_seconds,
            "success_redirect_url": self._settings.xendit_success_redirect_url,
            "failure_redirect_url": self._settings.xendit_failure_redirect_url,
            "should_send_email": bool(payer_email),
        }
        if payer_email:
            payload["payer_email"] = payer_email
        try:
            response = await self._request("POST", "/v2/invoices/", json=payload)
            response.raise_for_status()
        except httpx.HTTPError:
            logger.warning("Xendit invoice creation failed", exc_info=True)
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider is unavailable.",
            ) from None
        body = response.json()
        invoice_id = body.get("id")
        invoice_url = body.get("invoice_url")
        if not isinstance(invoice_id, str) or not isinstance(invoice_url, str):
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider returned an invalid response.",
            )
        return XenditInvoice(
            id=invoice_id,
            invoice_url=invoice_url,
            amount=int(body.get("amount") or amount),
            currency=str(body.get("currency") or "IDR"),
            status=str(body.get("status") or "PENDING"),
            expires_at=_parse_datetime(body.get("expiry_date")),
        )

    async def find_invoice_by_external_id(
        self,
        external_id: str,
    ) -> XenditInvoice | None:
        try:
            response = await self._request(
                "GET",
                "/v2/invoices",
                params={"external_id": external_id},
            )
            response.raise_for_status()
        except httpx.HTTPError:
            logger.warning("Xendit invoice lookup failed", exc_info=True)
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider is unavailable.",
            ) from None
        try:
            body = response.json()
        except ValueError:
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider returned an invalid response.",
            ) from None
        if not isinstance(body, list) or not body:
            return None
        invoice = body[0]
        if not isinstance(invoice, dict):
            return None
        invoice_id = invoice.get("id")
        invoice_url = invoice.get("invoice_url")
        if (
            not isinstance(invoice_id, str)
            or not isinstance(invoice_url, str)
            or invoice.get("external_id") != external_id
        ):
            return None
        return XenditInvoice(
            id=invoice_id,
            invoice_url=invoice_url,
            amount=int(invoice.get("amount") or 0),
            currency=str(invoice.get("currency") or "IDR"),
            status=str(invoice.get("status") or "PENDING"),
            expires_at=_parse_datetime(invoice.get("expiry_date")),
        )

    async def create_subscription_session(
        self,
        reference_id: str,
        amount: int,
        customer_email: str | None,
        description: str,
    ) -> XenditSubscriptionSession:
        payload: dict[str, Any] = {
            "reference_id": reference_id,
            "session_type": "SUBSCRIPTION",
            "mode": "PAYMENT_LINK",
            "amount": amount,
            "currency": "IDR",
            "country": "ID",
            "description": description,
            "locale": "id",
            "subscription": {
                "schedule": {
                    "interval": "MONTH",
                    "interval_count": 1,
                    "retry_interval": "DAY",
                    "retry_interval_count": 1,
                    "total_retry": 3,
                },
                "failed_cycle_action": "STOP",
            },
            "success_return_url": self._settings.xendit_success_redirect_url,
            "cancel_return_url": self._settings.xendit_failure_redirect_url,
        }
        customer: dict[str, Any] = {
            "reference_id": reference_id,
            "type": "INDIVIDUAL",
            "individual_detail": {"given_names": "ProyekRapi User"},
        }
        if customer_email:
            customer["email"] = customer_email
        payload["customer"] = customer
        try:
            response = await self._request(
                "POST",
                "/sessions",
                json=payload,
                headers={"api-version": _SUBSCRIPTION_API_VERSION},
            )
            response.raise_for_status()
        except httpx.HTTPError:
            logger.warning("Xendit subscription session failed", exc_info=True)
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider is unavailable.",
            ) from None
        body = response.json()
        session_id = body.get("id") or body.get("session_id")
        payment_link_url = body.get("payment_link_url")
        if not isinstance(session_id, str) or not isinstance(payment_link_url, str):
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider returned an invalid response.",
            )
        return XenditSubscriptionSession(
            session_id=session_id,
            payment_link_url=payment_link_url,
        )

    async def deactivate_subscription(self, provider_plan_id: str) -> None:
        try:
            response = await self._request(
                "PATCH",
                f"/recurring/plans/{provider_plan_id}",
                json={"status": "INACTIVE"},
                headers={"api-version": _SUBSCRIPTION_API_VERSION},
            )
            response.raise_for_status()
        except httpx.HTTPError:
            logger.warning("Xendit subscription cancellation failed", exc_info=True)
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing provider is unavailable.",
            ) from None
