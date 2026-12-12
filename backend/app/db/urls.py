from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

_SSL_TO_SSLMODE = {
    "1": "require",
    "0": "disable",
    "true": "require",
    "false": "disable",
    "allow": "allow",
    "disable": "disable",
    "prefer": "prefer",
    "require": "require",
    "verify-ca": "verify-ca",
    "verify-full": "verify-full",
}


def _translate_ssl(url: str) -> str:
    parts = urlsplit(url)
    if not parts.query:
        return url
    params: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        if key == "ssl":
            params.append(("sslmode", _SSL_TO_SSLMODE.get(value.lower(), value)))
        else:
            params.append((key, value))
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(params), parts.fragment))


def to_sync_migration_url(url: str) -> str:
    if url.startswith("postgresql+asyncpg://"):
        return _translate_ssl(url.replace("postgresql+asyncpg://", "postgresql+psycopg://", 1))
    if url.startswith("postgresql+psycopg://"):
        return _translate_ssl(url)
    if url.startswith("postgresql://"):
        return _translate_ssl(url.replace("postgresql://", "postgresql+psycopg://", 1))
    if url.startswith("sqlite+aiosqlite://"):
        return url.replace("sqlite+aiosqlite://", "sqlite://", 1)
    return url
