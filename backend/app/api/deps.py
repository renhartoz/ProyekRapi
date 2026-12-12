from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError, ErrorCode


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
