import importlib.util
import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app.db import models
from app.db.base import Base
from app.db.urls import to_sync_migration_url

BACKEND_DIR = Path(__file__).resolve().parents[1]

EXPECTED_TABLES = {
    "users",
    "projects",
    "project_sections",
    "jobs",
    "job_events",
    "document_chunks",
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


def test_document_chunks_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0002_document_chunks.py"
    spec = importlib.util.spec_from_file_location("migration_0002_document_chunks", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0002"
    assert module.down_revision == "0001"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_job_progress_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0003_job_progress.py"
    spec = importlib.util.spec_from_file_location("migration_0003_job_progress", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0003"
    assert module.down_revision == "0002"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_job_dispatch_state_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0004_job_dispatch_state.py"
    spec = importlib.util.spec_from_file_location("migration_0004_job_dispatch_state", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0004"
    assert module.down_revision == "0003"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_project_readme_draft_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0005_project_readme_draft.py"
    spec = importlib.util.spec_from_file_location("migration_0005_project_readme_draft", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0005"
    assert module.down_revision == "0004"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_project_facts_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0006_project_facts.py"
    spec = importlib.util.spec_from_file_location("migration_0006_project_facts", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0006"
    assert module.down_revision == "0005"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_project_business_metrics_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0007_project_business_metrics.py"
    spec = importlib.util.spec_from_file_location("migration_0007_project_business_metrics", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0007"
    assert module.down_revision == "0006"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_billing_migration_is_importable() -> None:
    path = BACKEND_DIR / "migrations" / "versions" / "0008_billing.py"
    spec = importlib.util.spec_from_file_location("migration_0008_billing", path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0008"
    assert module.down_revision == "0007"
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_project_readme_draft_metadata_matches_migration_surface() -> None:
    table = Base.metadata.tables["projects"]
    assert {"readme_draft", "readme_version"} <= set(table.columns.keys())
    assert table.c.readme_version.server_default.arg == "0"


def test_project_facts_metadata_matches_migration_surface() -> None:
    table = Base.metadata.tables["projects"]
    assert "facts" in table.columns
    assert table.c.facts.nullable is True


def test_project_business_metrics_metadata_matches_migration_surface() -> None:
    table = Base.metadata.tables["projects"]
    assert "business_metrics" in table.columns
    assert table.c.business_metrics.nullable is True


def test_job_dispatch_state_metadata_matches_migration_surface() -> None:
    table = Base.metadata.tables["jobs"]
    assert {"idempotency_key", "dispatched_at", "retryable"} <= set(table.columns.keys())
    assert str(table.c.retryable.server_default.arg).lower() == "true"
    index = next(index for index in table.indexes if index.name == "uq_jobs_user_idempotency_key")
    assert index.unique is True
    assert index.dialect_options["postgresql"]["where"] is not None
    assert index.dialect_options["sqlite"]["where"] is not None


def test_job_progress_metadata_matches_migration_surface() -> None:
    jobs_table = Base.metadata.tables["jobs"]
    assert {
        "step",
        "progress",
        "payload",
        "error_code",
        "message",
        "result_available",
    } <= set(jobs_table.columns.keys())
    assert jobs_table.c.status.server_default.arg == "QUEUED"
    assert jobs_table.c.step.server_default.arg == "QUEUED"
    assert jobs_table.c.progress.server_default.arg == "0"

    projects_table = Base.metadata.tables["projects"]
    assert {"result", "metrics"} <= set(projects_table.columns.keys())
    assert projects_table.c.status.server_default.arg == "QUEUED"

    sections_table = Base.metadata.tables["project_sections"]
    assert "version" in sections_table.columns
    assert sections_table.c.version.server_default.arg == "0"


def test_document_chunk_metadata_matches_migration_surface() -> None:
    assert models.DocumentChunk.__tablename__ == "document_chunks"
    table = Base.metadata.tables["document_chunks"]
    assert set(table.columns.keys()) == {
        "id",
        "project_id",
        "job_id",
        "source",
        "kind",
        "content",
        "embedding",
        "created_at",
    }
    assert table.c.embedding.type.dim == 768
    assert table.c.job_id.index is True
    assert table.c.project_id.index is True

    embedding_index = next(
        index for index in table.indexes if index.name == "document_chunks_embedding_idx"
    )
    assert embedding_index.dialect_options["postgresql"]["using"] == "hnsw"
    assert embedding_index.dialect_options["postgresql"]["ops"] == {
        "embedding": "vector_cosine_ops"
    }


def test_migration_upgrade_head_sqlite(tmp_path) -> None:
    db_url = f"sqlite:///{tmp_path / 'migration.db'}"
    _run_upgrade(db_url)

    engine = create_engine(db_url)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    assert EXPECTED_TABLES <= tables

    chunk_indexes = {index["name"] for index in inspector.get_indexes("document_chunks")}
    assert {"ix_document_chunks_project_id", "ix_document_chunks_job_id"} <= chunk_indexes
    assert "document_chunks_embedding_idx" not in chunk_indexes
    chunk_columns = {column["name"] for column in inspector.get_columns("document_chunks")}
    assert {
        "id",
        "project_id",
        "job_id",
        "source",
        "kind",
        "content",
        "embedding",
        "created_at",
    } <= chunk_columns

    job_columns = {column["name"] for column in inspector.get_columns("jobs")}
    assert {
        "step",
        "progress",
        "payload",
        "error_code",
        "message",
        "result_available",
        "idempotency_key",
        "dispatched_at",
        "retryable",
    } <= job_columns
    job_indexes = {index["name"] for index in inspector.get_indexes("jobs")}
    assert "uq_jobs_user_idempotency_key" in job_indexes
    project_columns = {column["name"] for column in inspector.get_columns("projects")}
    assert {
        "result",
        "metrics",
        "readme_draft",
        "readme_version",
        "facts",
        "business_metrics",
    } <= project_columns
    section_columns = {column["name"] for column in inspector.get_columns("project_sections")}
    assert "version" in section_columns
    engine.dispose()


def test_migration_upgrade_head_postgres() -> None:
    db_url = os.getenv("TEST_DATABASE_URL", "")
    if not db_url:
        pytest.skip("TEST_DATABASE_URL is not set")

    _run_upgrade(db_url)

    engine = create_engine(db_url)
    tables = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES <= tables

    with engine.connect() as connection:
        extension_count = connection.execute(
            text("SELECT count(*) FROM pg_extension WHERE extname = 'vector'")
        ).scalar_one()
        assert extension_count == 1

        indexes = dict(
            connection.execute(
                text(
                    "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'document_chunks'"
                )
            ).all()
        )
        assert "document_chunks_embedding_idx" in indexes
        embedding_index = indexes["document_chunks_embedding_idx"].lower()
        assert "using hnsw" in embedding_index
        assert "vector_cosine_ops" in embedding_index

        embedding_type = connection.execute(
            text(
                "SELECT format_type(atttypid, atttypmod) FROM pg_attribute "
                "WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'"
            )
        ).scalar_one()
        assert embedding_type == "vector(768)"
    engine.dispose()
