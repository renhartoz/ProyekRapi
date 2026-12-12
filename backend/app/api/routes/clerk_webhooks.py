import asyncio
import base64
import hashlib
import hmac
import logging
import shutil
import time
import uuid
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_session
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.models import (
    BillingInvoice,
    ExportRecord,
    Job,
    PaymentEvent,
    Project,
    Subscription,
    UsageEvent,
)
from app.db.repositories import UserRepository

clerk_webhook_router = APIRouter()
logger = logging.getLogger(__name__)

_SIGNATURE_TOLERANCE_SECONDS = 300


def _secret_bytes(secret: str) -> bytes:
    value = secret.strip()
    if value.startswith("whsec_"):
        value = value.removeprefix("whsec_")
    try:
        return base64.b64decode(value, validate=True)
    except ValueError as exc:
        raise AppError(
            503,
            ErrorCode.INVALID_WEBHOOK,
            "Clerk webhook secret is invalid.",
        ) from exc


def verify_svix_signature(
    secret: str,
    headers: dict[str, str],
    body: bytes,
    now: float | None = None,
) -> None:
    if not secret:
        raise AppError(
            503,
            ErrorCode.INVALID_WEBHOOK,
            "Clerk webhook secret is not configured.",
        )
    message_id = headers.get("svix-id")
    timestamp = headers.get("svix-timestamp")
    signature = headers.get("svix-signature")
    if not message_id or not timestamp or not signature:
        raise AppError(401, ErrorCode.INVALID_WEBHOOK, "Missing Svix signature headers.")
    try:
        timestamp_value = int(timestamp)
    except ValueError as exc:
        raise AppError(401, ErrorCode.INVALID_WEBHOOK, "Invalid Svix timestamp.") from exc
    current = int(now if now is not None else time.time())
    if abs(current - timestamp_value) > _SIGNATURE_TOLERANCE_SECONDS:
        raise AppError(401, ErrorCode.INVALID_WEBHOOK, "Svix timestamp is out of range.")
    signed = f"{message_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(
        hmac.new(_secret_bytes(secret), signed, hashlib.sha256).digest()
    ).decode()
    candidates = [
        part.split(",", 1)[1] for part in signature.split() if part.startswith("v1,")
    ]
    if not any(hmac.compare_digest(expected, candidate) for candidate in candidates):
        raise AppError(401, ErrorCode.INVALID_WEBHOOK, "Invalid Svix signature.")


def _delete_local_exports(export_dir: str, user_id: uuid.UUID) -> None:
    root = Path(export_dir).resolve()
    target = (root / str(user_id)).resolve()
    if root == Path(root.anchor) or not target.is_relative_to(root):
        return
    shutil.rmtree(target, ignore_errors=True)


def _delete_r2_exports(settings: Settings, user_id: uuid.UUID) -> None:
    if settings.export_storage != "r2" or not settings.r2_bucket:
        return
    import boto3

    client = boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint or None,
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
    )
    paginator = client.get_paginator("list_objects_v2")
    prefix = f"exports/{user_id}/"
    for page in paginator.paginate(Bucket=settings.r2_bucket, Prefix=prefix):
        keys = [
            {"Key": item["Key"]}
            for item in page.get("Contents", [])
            if isinstance(item.get("Key"), str)
        ]
        if keys:
            response = client.delete_objects(
                Bucket=settings.r2_bucket,
                Delete={"Objects": keys},
            )
            if response.get("Errors"):
                logger.warning("Failed to delete some R2 exports for a deleted user")


async def _delete_exports(settings: Settings, user_id: uuid.UUID) -> None:
    try:
        await asyncio.to_thread(_delete_local_exports, settings.export_dir, user_id)
        await asyncio.to_thread(_delete_r2_exports, settings, user_id)
    except Exception:
        logger.warning("Failed to delete exports for a deleted user", exc_info=True)


async def anonymize_user(
    session: AsyncSession,
    clerk_user_id: str,
    settings: Settings,
) -> bool:
    user = await UserRepository(session).get_by_clerk_id(clerk_user_id)
    if user is None:
        return False
    await session.execute(delete(ExportRecord).where(ExportRecord.user_id == user.id))
    await session.execute(delete(Project).where(Project.user_id == user.id))
    await session.execute(delete(Job).where(Job.user_id == user.id))
    await session.execute(delete(UsageEvent).where(UsageEvent.user_id == user.id))
    subscription = await session.scalar(
        select(Subscription).where(Subscription.user_id == user.id)
    )
    if subscription is not None:
        subscription.plan = "free"
        subscription.status = "canceled"
        subscription.provider_subscription_id = None
        subscription.provider_plan_id = None
        subscription.cancel_at_period_end = True
    invoices = await session.scalars(
        select(BillingInvoice).where(BillingInvoice.user_id == user.id)
    )
    for invoice in invoices:
        invoice.invoice_url = "redacted"
    events = await session.scalars(
        select(PaymentEvent).where(PaymentEvent.user_id == user.id)
    )
    for event in events:
        payload = event.payload if isinstance(event.payload, dict) else {}
        event.payload = {
            key: payload[key]
            for key in ("id", "status", "amount", "currency")
            if key in payload
        }
    user.email = None
    user.name = "Deleted user"
    user.clerk_user_id = f"deleted_{uuid.uuid4().hex}"
    user.plan = "free"
    await session.commit()
    await _delete_exports(settings, user.id)
    return True


@clerk_webhook_router.post("/webhooks/clerk")
async def clerk_webhook(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, str]:
    settings: Settings = request.app.state.settings
    body = await request.body()
    headers = {
        "svix-id": request.headers.get("svix-id", ""),
        "svix-timestamp": request.headers.get("svix-timestamp", ""),
        "svix-signature": request.headers.get("svix-signature", ""),
    }
    verify_svix_signature(settings.clerk_webhook_secret, headers, body)
    try:
        payload: Any = await request.json()
    except ValueError as exc:
        raise AppError(
            400,
            ErrorCode.INVALID_WEBHOOK,
            "Malformed Clerk webhook payload.",
        ) from exc
    if not isinstance(payload, dict):
        raise AppError(400, ErrorCode.INVALID_WEBHOOK, "Malformed Clerk webhook payload.")
    event_type = payload.get("type")
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    clerk_user_id = data.get("id")
    if event_type != "user.deleted" or not isinstance(clerk_user_id, str):
        return {"status": "ignored"}
    deleted = await anonymize_user(session, clerk_user_id, settings)
    return {"status": "deleted" if deleted else "not_found"}
