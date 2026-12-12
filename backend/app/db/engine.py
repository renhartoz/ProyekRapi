from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings


def _normalize_async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    if url.startswith("sqlite://"):
        return url.replace("sqlite://", "sqlite+aiosqlite://", 1)
    return url


def create_engine_and_session(
    settings: Settings,
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    url = _normalize_async_url(settings.database_url)
    engine = create_async_engine(
        url,
        echo=False,
        pool_pre_ping=url.startswith("postgresql"),
    )
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    return engine, session_factory
