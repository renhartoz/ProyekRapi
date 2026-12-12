from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError, ErrorCode
from app.services.entitlements import EntitlementService
from app.services.rate_limit import RateLimiter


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
