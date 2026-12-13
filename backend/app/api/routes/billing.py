from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request

from app.api.deps import (
    enforce_billing_rate_limit,
    get_entitlements,
)
from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.billing import (
    BillingPlansResponse,
    BillingStatusResponse,
    CancelResponse,
    CheckoutRequest,
    CheckoutResponse,
)
from app.services.billing import BillingService, public_plans
from app.services.entitlements import EntitlementService, Plan
from app.services.xendit import XenditClient

billing_router = APIRouter()
webhook_router = APIRouter()


def _service(
    request: Request,
    entitlements: EntitlementService,
) -> BillingService:
    settings: Settings = request.app.state.settings
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise AppError(
            503,
            ErrorCode.BILLING_UNAVAILABLE,
            "Billing persistence is not configured.",
        )
    return BillingService(
        settings=settings,
        session_factory=session_factory,
        xendit=XenditClient(settings),
        entitlements=entitlements,
    )


@billing_router.get("/billing/plans")
async def read_plans(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> BillingPlansResponse:
    plan = await entitlements.effective_plan(current_user)
    settings: Settings = request.app.state.settings
    return BillingPlansResponse(
        items=public_plans(settings),
        current_plan=plan,
        internal=plan is Plan.INTERNAL,
        subscriptions_enabled=settings.xendit_subscriptions_enabled,
    )


@billing_router.get("/billing/status")
async def read_status(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> BillingStatusResponse:
    return await _service(request, entitlements).status(current_user)


@billing_router.post(
    "/billing/checkout",
    dependencies=[Depends(enforce_billing_rate_limit)],
)
async def create_checkout(
    request: Request,
    payload: CheckoutRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> CheckoutResponse:
    key = (idempotency_key or "").strip()
    if not key or len(key) > 128:
        raise AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "A valid Idempotency-Key header is required.",
        )
    return await _service(request, entitlements).checkout(
        current_user,
        payload.plan,
        payload.mode,
        key,
    )


@billing_router.post(
    "/billing/cancel",
    dependencies=[Depends(enforce_billing_rate_limit)],
)
async def cancel_subscription(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> CancelResponse:
    status, cancel_at_period_end, period_end = await _service(request, entitlements).cancel(
        current_user
    )
    return CancelResponse(
        status=status,
        cancel_at_period_end=cancel_at_period_end,
        current_period_end=period_end,
    )


@webhook_router.post("/webhooks/xendit")
async def xendit_webhook(
    request: Request,
    payload: dict[str, object],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
    x_callback_token: Annotated[str | None, Header(alias="x-callback-token")] = None,
) -> dict[str, str]:
    result = await _service(request, entitlements).handle_webhook(
        payload,
        x_callback_token,
    )
    return {"status": result}
