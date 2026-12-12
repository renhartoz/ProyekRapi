import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

from app.db.urls import to_sync_migration_url

BACKEND_DIR = Path(__file__).resolve().parents[1]

EXPECTED_TABLES = {
    "users",
    "projects",
    "project_sections",
    "jobs",
    "job_events",
    "export_records",
    "subscriptions",
    "payment_events",
    "usage_events",
}


def test_sync_migration_url_translates_asyncpg_ssl_require() -> None:
    assert (
        to_sync_migration_url("postgresql+asyncpg://u:p@db.example.com/app?ssl=require")
        == "postgresql+psycopg://u:p@db.example.com/app?sslmode=require"
    )


def test_sync_migration_url_translates_plain_postgres_ssl() -> None:
    assert (
        to_sync_migration_url("postgresql://u:p@db.example.com/app?ssl=verify-full")
        == "postgresql+psycopg://u:p@db.example.com/app?sslmode=verify-full"
    )


def test_sync_migration_url_translates_boolean_ssl_values() -> None:
    assert (
        to_sync_migration_url("postgresql+asyncpg://u:p@db.example.com/app?ssl=true")
        == "postgresql+psycopg://u:p@db.example.com/app?sslmode=require"
    )
    assert (
        to_sync_migration_url("postgresql://u:p@db.example.com/app?ssl=false")
        == "postgresql+psycopg://u:p@db.example.com/app?sslmode=disable"
    )


def test_sync_migration_url_preserves_other_params_and_sslmode() -> None:
    assert (
        to_sync_migration_url(
            "postgresql+psycopg://u:p@db.example.com/app?sslmode=require&options=-csearch_path%3Dpublic"
        )
        == "postgresql+psycopg://u:p@db.example.com/app?sslmode=require&options=-csearch_path%3Dpublic"
    )


def test_sync_migration_url_maps_sqlite_driver() -> None:
    assert to_sync_migration_url("sqlite+aiosqlite:///tmp/app.db") == "sqlite:///tmp/app.db"


def _run_upgrade(db_url: str) -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    command.upgrade(cfg, "head")


def test_migration_upgrade_head_sqlite(tmp_path) -> None:
    db_url = f"sqlite:///{tmp_path / 'migration.db'}"
    _run_upgrade(db_url)

    engine = create_engine(db_url)
    tables = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES <= tables
    assert "document_chunks" not in tables
    engine.dispose()


def test_migration_upgrade_head_postgres() -> None:
    db_url = os.getenv("TEST_DATABASE_URL", "")
    if not db_url:
        pytest.skip("TEST_DATABASE_URL is not set")

    _run_upgrade(db_url)

    engine = create_engine(db_url)
    tables = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES <= tables
    assert "document_chunks" not in tables
    engine.dispose()
