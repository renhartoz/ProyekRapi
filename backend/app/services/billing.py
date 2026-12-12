import calendar
import logging
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import CurrentUser
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.models import BillingInvoice, Subscription, User
from app.db.repositories import BillingRepository
from app.schemas.billing import (
    BillingInvoiceResponse,
    BillingPlan,
    BillingStatusResponse,
    CheckoutResponse,
)
from app.services.entitlements import EntitlementService, Plan
from app.services.xendit import XenditClient

logger = logging.getLogger(__name__)

def _add_month(start: datetime) -> datetime:
    year = start.year + (start.month // 12)
    month = start.month % 12 + 1
    day = min(start.day, calendar.monthrange(year, month)[1])
    return start.replace(year=year, month=month, day=day)


def _coerce_amount(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None


def public_plans(settings: Settings) -> list[BillingPlan]:
    return [
        BillingPlan(
            plan=Plan.FREE.value,
            name="Free",
            price_idr=0,
            interval="month",
            projects=3,
            exports=10,
        ),
        BillingPlan(
            plan=Plan.PROJECT_PACK.value,
            name="Paket Proyek",
            price_idr=settings.xendit_project_pack_price_idr,
            interval="one_time",
            projects=1,
            exports=3,
        ),
        BillingPlan(
            plan=Plan.PRO.value,
            name="Pro Bulanan",
            price_idr=settings.xendit_pro_price_idr,
            interval="month",
            projects=settings.monthly_project_limit,
            exports=settings.monthly_export_limit,
        ),
    ]


class BillingService:
    def __init__(
        self,
        settings: Settings,
        session_factory: async_sessionmaker[AsyncSession],
        xendit: XenditClient,
        entitlements: EntitlementService,
    ) -> None:
        self._settings = settings
        self._session_factory = session_factory
        self._xendit = xendit
        self._entitlements = entitlements

    def _price_for(self, plan: str) -> int:
        if plan == Plan.PRO.value:
            return self._settings.xendit_pro_price_idr
        if plan == Plan.PROJECT_PACK.value:
            return self._settings.xendit_project_pack_price_idr
        raise AppError(
            400,
            ErrorCode.PLAN_NOT_PURCHASABLE,
            "This plan cannot be purchased.",
        )

    def _require_billing(self) -> None:
        if not self._settings.billing_enabled:
            raise AppError(
                503,
                ErrorCode.BILLING_UNAVAILABLE,
                "Billing is not enabled.",
            )

    async def status(self, user: CurrentUser) -> BillingStatusResponse:
        user_id = uuid.UUID(user.id)
        plan = await self._entitlements.effective_plan(user)
        limits = self._entitlements.limits_for_plan(plan)
        usage = await self._entitlements.usage(user)
        async with self._session_factory() as session:
            repo = BillingRepository(session)
            subscription = await repo.get_subscription(user_id)
            invoices = await repo.list_invoices(user_id, limit=10)
        source: Literal["free", "invoice", "subscription", "internal"] = "free"
        if plan is Plan.INTERNAL:
            source = "internal"
        elif subscription is not None and subscription.provider_plan_id:
            source = "subscription"
        elif plan in {Plan.PRO, Plan.PROJECT_PACK}:
            source = "invoice"
        return BillingStatusResponse(
            plan=plan,
            source=source,
            status=subscription.status if subscription is not None else "inactive",
            current_period_end=(
                subscription.current_period_end if subscription is not None else None
            ),
            cancel_at_period_end=(
                subscription.cancel_at_period_end if subscription is not None else False
            ),
            projects_used=usage.projects_used,
            projects_limit=usage.projects_limit,
            exports_used=usage.exports_used,
            exports_limit=usage.exports_limit,
            unlimited=limits.unlimited,
            invoices=[
                BillingInvoiceResponse(
                    id=str(invoice.id),
                    plan=invoice.plan,
                    status=invoice.status,
                    amount=invoice.amount,
                    currency=invoice.currency,
                    invoice_url=invoice.invoice_url,
                    expires_at=invoice.expires_at,
                    paid_at=invoice.paid_at,
                    created_at=invoice.created_at,
                )
                for invoice in invoices
            ],
        )

    async def checkout(
        self,
        user: CurrentUser,
        plan: str,
        mode: Literal["invoice", "subscription"],
        idempotency_key: str,
    ) -> CheckoutResponse:
        self._require_billing()
        if await self._entitlements.effective_plan(user) is Plan.INTERNAL:
            raise AppError(
                409,
                ErrorCode.CONFLICT,
                "Akun internal tidak memerlukan pembelian paket.",
            )
        if plan not in {Plan.PRO.value, Plan.PROJECT_PACK.value}:
            raise AppError(
                400,
                ErrorCode.PLAN_NOT_PURCHASABLE,
                "This plan cannot be purchased.",
            )
        if mode == "subscription":
            if plan != Plan.PRO.value:
                raise AppError(
                    400,
                    ErrorCode.PLAN_NOT_PURCHASABLE,
                    "Only the monthly plan supports subscriptions.",
                )
            if not self._settings.xendit_subscriptions_enabled:
                raise AppError(
                    503,
                    ErrorCode.BILLING_UNAVAILABLE,
                    "Subscription billing is not enabled.",
                )
        user_id = uuid.UUID(user.id)
        amount = self._price_for(plan)
        async with self._session_factory() as session:
            repo = BillingRepository(session)
            if plan == Plan.PROJECT_PACK.value:
                subscription = await repo.get_subscription(user_id)
                period_end = (
                    subscription.current_period_end
                    if subscription is not None
                    else None
                )
                if period_end is not None and period_end.tzinfo is None:
                    period_end = period_end.replace(tzinfo=UTC)
                if (
                    subscription is not None
                    and subscription.plan == Plan.PRO.value
                    and subscription.status == "active"
                    and (period_end is None or period_end > datetime.now(UTC))
                ):
                    raise AppError(
                        409,
                        ErrorCode.CONFLICT,
                        "Paket Proyek tidak dapat dibeli saat langganan Pro aktif.",
                    )
            existing = await repo.get_invoice_by_idempotency(user_id, idempotency_key)
            redrive = existing is not None and not existing.invoice_url
            if existing is not None and existing.invoice_url:
                return CheckoutResponse(
                    invoice_id=str(existing.id),
                    invoice_url=existing.invoice_url,
                    expires_at=existing.expires_at,
                    mode=mode,
                )
            if existing is not None:
                invoice_id = existing.id
                external_id = existing.external_id
                amount = existing.amount
                plan = existing.plan
            else:
                external_id = f"bill_{uuid.uuid4().hex}"
                invoice = await repo.create_invoice(
                    user_id=user_id,
                    plan=plan,
                    provider_invoice_id=external_id,
                    external_id=external_id,
                    amount=amount,
                    invoice_url="",
                    expires_at=None,
                    idempotency_key=idempotency_key,
                )
                invoice_id = invoice.id
                await session.commit()
        if mode == "subscription":
            async with self._session_factory() as session:
                repo = BillingRepository(session)
                existing_subscription = await repo.get_subscription(user_id)
                if existing_subscription is None:
                    await repo.upsert_subscription(
                        user_id=user_id,
                        plan=Plan.PRO.value,
                        status="pending",
                    )
                    await session.commit()
        try:
            recovered = (
                await self._xendit.find_invoice_by_external_id(external_id)
                if redrive and mode == "invoice"
                else None
            )
            if recovered is not None and (
                recovered.status.upper() != "PENDING"
                or recovered.amount != amount
                or (
                    recovered.expires_at is not None
                    and recovered.expires_at <= datetime.now(UTC)
                )
            ):
                await self._mark_invoice(invoice_id, "FAILED")
                raise AppError(
                    409,
                    ErrorCode.CONFLICT,
                    "Invoice lama tidak dapat dibayar. Silakan mulai checkout baru.",
                )
            if recovered is not None:
                provider_id = recovered.id
                invoice_url = recovered.invoice_url
                expires_at = recovered.expires_at
            else:
                provider_id, invoice_url, expires_at = await self._provider_checkout(
                    user,
                    plan,
                    mode,
                    external_id,
                    amount,
                )
        except AppError:
            await self._mark_invoice(invoice_id, "FAILED")
            raise
        async with self._session_factory() as session:
            stored = await session.get(BillingInvoice, invoice_id)
            if stored is None:
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Invoice could not be stored.",
                )
            stored.provider_invoice_id = provider_id
            stored.invoice_url = invoice_url
            stored.expires_at = expires_at
            if mode == "subscription":
                repo = BillingRepository(session)
                subscription = await repo.get_subscription(user_id)
                if (
                    subscription is not None
                    and subscription.plan == Plan.PRO.value
                    and subscription.status == "pending"
                    and not subscription.provider_subscription_id
                ):
                    subscription.provider_subscription_id = provider_id
            await session.commit()
        return CheckoutResponse(
            invoice_id=str(invoice_id),
            invoice_url=invoice_url,
            expires_at=expires_at,
            mode=mode,
        )

    async def _provider_checkout(
        self,
        user: CurrentUser,
        plan: str,
        mode: Literal["invoice", "subscription"],
        external_id: str,
        amount: int,
    ) -> tuple[str, str, datetime | None]:
        if mode == "subscription":
            result = await self._xendit.create_subscription_session(
                reference_id=user.id,
                amount=amount,
                customer_email=user.email,
                description=f"ProyekRapi AI {plan}",
            )
            return result.session_id, result.payment_link_url, None
        invoice = await self._xendit.create_invoice(
            external_id=external_id,
            amount=amount,
            description=f"ProyekRapi AI {plan}",
            payer_email=user.email,
        )
        return invoice.id, invoice.invoice_url, invoice.expires_at

    async def _mark_invoice(self, invoice_id: uuid.UUID, status: str) -> None:
        async with self._session_factory() as session:
            invoice = await session.get(BillingInvoice, invoice_id)
            if invoice is not None:
                invoice.status = status
                await session.commit()

    async def cancel(self, user: CurrentUser) -> tuple[str, bool, datetime | None]:
        user_id = uuid.UUID(user.id)
        async with self._session_factory() as session:
            repo = BillingRepository(session)
            subscription = await repo.get_subscription(user_id)
            if subscription is None or subscription.plan != Plan.PRO.value:
                raise AppError(
                    409,
                    ErrorCode.CONFLICT,
                    "There is no monthly subscription to cancel.",
                )
            if subscription.provider_plan_id:
                await self._xendit.deactivate_subscription(subscription.provider_plan_id)
            subscription.cancel_at_period_end = True
            await session.commit()
            return (
                subscription.status,
                subscription.cancel_at_period_end,
                subscription.current_period_end,
            )

    async def handle_webhook(self, payload: dict[str, Any], token: str | None) -> str:
        expected = self._settings.xendit_webhook_token
        if not expected or not token or not secrets.compare_digest(token, expected):
            raise AppError(
                401,
                ErrorCode.INVALID_WEBHOOK,
                "Invalid webhook token.",
            )
        if "event" in payload:
            return await self._apply_subscription_event(payload)
        return await self._apply_invoice_event(payload)

    async def _apply_invoice_event(self, payload: dict[str, Any]) -> str:
        provider_id = payload.get("id")
        status = str(payload.get("status") or "").upper()
        if not isinstance(provider_id, str) or not status:
            raise AppError(400, ErrorCode.INVALID_WEBHOOK, "Malformed webhook payload.")
        async with self._session_factory() as session:
            repo = BillingRepository(session)
            invoice = await repo.get_invoice_by_provider_id(provider_id)
            if invoice is None:
                invoice = await repo.get_invoice_by_external_id(
                    str(payload.get("external_id") or "")
                )
            if invoice is None:
                return "ignored"
            event_id = f"{provider_id}:{status}"
            if await repo.get_event("xendit", event_id) is not None:
                return "duplicate"
            amount = _coerce_amount(payload.get("paid_amount"))
            if amount is None:
                amount = _coerce_amount(payload.get("amount"))
            if status == "PAID" and amount != invoice.amount:
                logger.warning(
                    "Ignoring invoice PAID with mismatched amount for invoice_id=%s",
                    invoice.id,
                )
                return "amount_mismatch"
            try:
                await repo.add_event(
                    user_id=invoice.user_id,
                    provider_event_id=event_id,
                    event_type="invoice",
                    status=status,
                    amount=amount,
                    payload=payload,
                )
                if status == "PAID":
                    invoice.status = "PAID"
                    invoice.paid_at = datetime.now(UTC)
                    await self._grant_invoice(session, invoice)
                elif status in {"EXPIRED", "FAILED"} and invoice.status != "PAID":
                    invoice.status = status
                await session.commit()
            except IntegrityError:
                await session.rollback()
                return "duplicate"
        return "processed"

    async def _grant_invoice(self, session: AsyncSession, invoice: BillingInvoice) -> None:
        repo = BillingRepository(session)
        user = await session.get(User, invoice.user_id)
        if user is None:
            return
        now = datetime.now(UTC)
        if invoice.plan == Plan.PROJECT_PACK.value:
            existing = await repo.get_subscription(user.id)
            if existing is not None and existing.plan == Plan.PRO.value:
                period_end = existing.current_period_end
                if period_end is not None and period_end.tzinfo is None:
                    period_end = period_end.replace(tzinfo=UTC)
                if existing.status == "active" and (
                    period_end is None or period_end > now
                ):
                    user.plan = Plan.PRO.value
                    start = now if period_end is None else max(now, period_end)
                    await repo.upsert_subscription(
                        user_id=user.id,
                        plan=Plan.PRO.value,
                        status="active",
                        current_period_start=now,
                        current_period_end=_add_month(start),
                        cancel_at_period_end=existing.cancel_at_period_end,
                    )
                    logger.warning(
                        "Project Pack paid while Pro is active; extended Pro by one month "
                        "for user_id=%s",
                        user.id,
                    )
                    return
                existing.status = "expired"
            user.plan = Plan.PROJECT_PACK.value
            await repo.upsert_subscription(
                user_id=user.id,
                plan=Plan.PROJECT_PACK.value,
                status="active",
                provider_subscription_id=invoice.provider_invoice_id,
                current_period_start=now,
            )
            return
        if invoice.plan != Plan.PRO.value:
            return
        subscription = await repo.get_subscription(user.id)
        start = now
        if subscription is not None and subscription.current_period_end is not None:
            end = subscription.current_period_end
            if end.tzinfo is None:
                end = end.replace(tzinfo=UTC)
            start = max(now, end)
        user.plan = Plan.PRO.value
        await repo.upsert_subscription(
            user_id=user.id,
            plan=Plan.PRO.value,
            status="active",
            provider_subscription_id=invoice.provider_invoice_id,
            current_period_start=now,
            current_period_end=_add_month(start),
        )

    async def _apply_subscription_event(self, payload: dict[str, Any]) -> str:
        event_type = str(payload.get("event") or "")
        event_id = str(payload.get("id") or payload.get("event_id") or "")
        if not event_type or not event_id:
            raise AppError(400, ErrorCode.INVALID_WEBHOOK, "Malformed webhook payload.")
        data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
        reference = data.get("reference_id") or payload.get("reference_id")
        provider_plan_id = (
            data.get("recurring_plan_id") or data.get("plan_id") or data.get("id")
        )
        async with self._session_factory() as session:
            repo = BillingRepository(session)
            if await repo.get_event("xendit", event_id) is not None:
                return "duplicate"
            subscription: Subscription | None = None
            if isinstance(reference, str):
                try:
                    subscription = await repo.get_subscription(uuid.UUID(reference))
                except ValueError:
                    subscription = None
            if subscription is None and isinstance(provider_plan_id, str):
                subscription = await session.scalar(
                    select(Subscription).where(
                        Subscription.provider_plan_id == provider_plan_id
                    )
                )
            if subscription is None and isinstance(reference, str):
                try:
                    reference_user_id = uuid.UUID(reference)
                except ValueError:
                    reference_user_id = None
                if reference_user_id is not None:
                    reference_user = await session.get(User, reference_user_id)
                    if reference_user is not None:
                        subscription = Subscription(
                            user_id=reference_user.id,
                            plan=Plan.PRO.value,
                            status="pending",
                        )
                        session.add(subscription)
                        await session.flush()
            if subscription is None:
                return "ignored"
            try:
                await repo.add_event(
                    user_id=subscription.user_id,
                    provider_event_id=event_id,
                    event_type=event_type,
                    status="processed",
                    amount=None,
                    payload=payload,
                    subscription_id=subscription.id,
                )
                await self._apply_subscription_status(
                    session,
                    subscription,
                    event_type,
                    provider_plan_id if isinstance(provider_plan_id, str) else None,
                )
                await session.commit()
            except IntegrityError:
                await session.rollback()
                return "duplicate"
        return "processed"

    async def _apply_subscription_status(
        self,
        session: AsyncSession,
        subscription: Subscription,
        event_type: str,
        provider_plan_id: str | None,
    ) -> None:
        now = datetime.now(UTC)
        user = await session.get(User, subscription.user_id)
        if provider_plan_id:
            subscription.provider_plan_id = provider_plan_id
        if event_type in {"recurring_plan.activated", "recurring.cycle.succeeded"}:
            subscription.status = "active"
            subscription.plan = Plan.PRO.value
            subscription.current_period_start = now
            period_end = (
                subscription.current_period_end
                if subscription.current_period_end is not None
                else now
            )
            if period_end.tzinfo is None:
                period_end = period_end.replace(tzinfo=UTC)
            subscription.current_period_end = _add_month(max(now, period_end))
            if user is not None:
                user.plan = Plan.PRO.value
        elif event_type in {"recurring.cycle.failed", "payment.failed"}:
            subscription.status = "past_due"
        elif event_type in {
            "recurring_plan.inactivated",
            "recurring_plan.deactivated",
            "recurring_plan.canceled",
        }:
            subscription.status = "canceled"
