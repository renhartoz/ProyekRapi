import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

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
