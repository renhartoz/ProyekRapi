from urllib.parse import parse_qs, urlsplit

import pytest

from app.db.engine import _normalize_async_url


@pytest.mark.parametrize(
    ("sslmode", "expected_ssl"),
    [
        ("allow", "allow"),
        ("disable", "disable"),
        ("prefer", "prefer"),
        ("require", "require"),
        ("verify-ca", "verify-ca"),
        ("verify-full", "verify-full"),
    ],
)
def test_normalize_async_url_maps_sslmode_to_asyncpg_ssl(
    sslmode: str,
    expected_ssl: str,
) -> None:
    url = (
        "postgresql+asyncpg://user:secret@db.example.com/proyekrapi"
        f"?sslmode={sslmode}&application_name=proyekrapi&channel_binding=require"
    )

    normalized = _normalize_async_url(url)
    parts = urlsplit(normalized)
    query = parse_qs(parts.query)

    assert parts.scheme == "postgresql+asyncpg"
    assert parts.netloc == "user:secret@db.example.com"
    assert parts.path == "/proyekrapi"
    assert "sslmode" not in query
    assert query["ssl"] == [expected_ssl]
    assert query["application_name"] == ["proyekrapi"]
    assert query["channel_binding"] == ["require"]


def test_normalize_async_url_converts_plain_postgres_and_ssl() -> None:
    normalized = _normalize_async_url(
        "postgresql://user:secret@db.example.com/proyekrapi?sslmode=require"
    )

    parts = urlsplit(normalized)
    assert parts.scheme == "postgresql+asyncpg"
    assert parse_qs(parts.query) == {"ssl": ["require"]}


def test_normalize_async_url_leaves_sqlite_and_unrelated_params_untouched() -> None:
    assert _normalize_async_url("sqlite:///tmp/app.db") == "sqlite+aiosqlite:///tmp/app.db"
    assert (
        _normalize_async_url("postgresql+asyncpg://user@db.example.com/app?timeout=5")
        == "postgresql+asyncpg://user@db.example.com/app?timeout=5"
    )
