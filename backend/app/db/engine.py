from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings

_ASYNC_SSL_MODES = {
    "allow": "allow",
    "disable": "disable",
    "prefer": "prefer",
    "require": "require",
    "verify-ca": "verify-ca",
    "verify-full": "verify-full",
}


def _translate_ssl_params(url: str) -> str:
    parts = urlsplit(url)
    if not parts.query:
        return url
    translated: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        if key == "sslmode":
            translated.append(("ssl", _ASYNC_SSL_MODES.get(value.lower(), value)))
        elif key == "channel_binding":
            continue
        else:
            translated.append((key, value))
    return urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(translated), parts.fragment)
    )


def _normalize_async_url(url: str) -> str:
    if url.startswith("postgresql+asyncpg://"):
        return _translate_ssl_params(url)
    if url.startswith("postgresql://"):
        return _translate_ssl_params(url.replace("postgresql://", "postgresql+asyncpg://", 1))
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
