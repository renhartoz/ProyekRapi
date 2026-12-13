from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.services.entitlements import EntitlementService
from app.services.rate_limit import RateLimiter

GENERATE_RATE_LIMIT = 10
GENERATE_RATE_WINDOW_SECONDS = 60
EXPORT_RATE_LIMIT = 20
EXPORT_RATE_WINDOW_SECONDS = 60
BILLING_RATE_LIMIT = 5
BILLING_RATE_WINDOW_SECONDS = 60
AUDIT_RATE_LIMIT = 20
AUDIT_RATE_WINDOW_SECONDS = 60
REWRITE_RATE_LIMIT = 10
REWRITE_RATE_WINDOW_SECONDS = 60


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Database is not configured. Set DATABASE_URL to enable persistence.",
        )
    async with session_factory() as session:
        yield session


def get_rate_limiter(request: Request) -> RateLimiter:
    return request.app.state.rate_limiter


def get_entitlements(request: Request) -> EntitlementService:
    return request.app.state.entitlements


def _rate_limiting_active(request: Request) -> bool:
    settings: Settings = request.app.state.settings
    if settings.environment == "production":
        return True
    if not settings.rate_limit_enabled:
        return False
    return getattr(request.app.state, "session_factory", None) is not None


async def _check_rate_limit(
    request: Request,
    user: CurrentUser,
    bucket: str,
    limit: int,
    window_seconds: int,
) -> None:
    if not _rate_limiting_active(request):
        return
    result = await get_rate_limiter(request).check(user.id, bucket, limit, window_seconds)
    if not result.allowed:
        raise AppError(
            429,
            ErrorCode.RATE_LIMIT_EXCEEDED,
            "Rate limit exceeded. Try again later.",
        )


async def enforce_generate_rate_limit(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> None:
    await _check_rate_limit(
        request,
        current_user,
        "generate",
        GENERATE_RATE_LIMIT,
        GENERATE_RATE_WINDOW_SECONDS,
    )


async def enforce_export_rate_limit(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> None:
    await _check_rate_limit(
        request,
        current_user,
        "export",
        EXPORT_RATE_LIMIT,
        EXPORT_RATE_WINDOW_SECONDS,
    )


async def enforce_audit_rate_limit(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> None:
    await _check_rate_limit(
        request,
        current_user,
        "audit",
        AUDIT_RATE_LIMIT,
        AUDIT_RATE_WINDOW_SECONDS,
    )


async def enforce_rewrite_rate_limit(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> None:
    await _check_rate_limit(
        request,
        current_user,
        "rewrite",
        REWRITE_RATE_LIMIT,
        REWRITE_RATE_WINDOW_SECONDS,
    )


async def enforce_billing_rate_limit(
    request: Request,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
) -> None:
    await _check_rate_limit(
        request,
        current_user,
        "billing",
        BILLING_RATE_LIMIT,
        BILLING_RATE_WINDOW_SECONDS,
    )


async def require_project_quota(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> None:
    if not await entitlements.can_create_project(current_user):
        raise AppError(
            429,
            ErrorCode.RATE_LIMIT_EXCEEDED,
            "Monthly project quota exhausted.",
        )


async def require_export_quota(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> None:
    if not await entitlements.can_export(current_user):
        raise AppError(
            429,
            ErrorCode.RATE_LIMIT_EXCEEDED,
            "Monthly export quota exhausted.",
        )
