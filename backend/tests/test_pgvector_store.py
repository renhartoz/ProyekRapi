import hashlib
import os
import re
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import cast
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.base import Base
from app.db.engine import _normalize_async_url
from app.db.repositories import ProjectRepository, UserRepository
from app.main import create_app
from app.services.rag import RetrievedChunk
from app.services.vector_store import (
    VECTOR_STORE_UNAVAILABLE_CODE,
    ChromaVectorStore,
    PostgresVectorStore,
    VectorHealth,
    build_chunks,
    build_vector_store,
)

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL", "")


class _HashingEmbedder:
    def __init__(self, dimension: int = 768) -> None:
        self.dimension = dimension

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return [self._vector(value) for value in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)

    def _vector(self, value: str) -> list[float]:
        vector = [0.0] * self.dimension
        for token in re.findall(r"[a-z0-9]+", value.lower()):
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            vector[int.from_bytes(digest[:4], "big") % self.dimension] += 1.0
        if not any(vector):
            vector[0] = 1.0
        return vector


class _QueryOnlyEmbedder:
    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        raise AssertionError("queries must use embed_query")

    def embed_query(self, text: str) -> list[float]:
        return [1.0] + [0.0] * 767


class _BrokenSessionFactory:
    def __call__(self) -> AsyncSession:
        raise RuntimeError("database unavailable")


def _async_url(url: str) -> str:
    if url.startswith("postgresql+psycopg://"):
        return url.replace("postgresql+psycopg://", "postgresql+asyncpg://", 1)
    return _normalize_async_url(url)


def test_build_vector_store_returns_postgres_with_embedder() -> None:
    settings = Settings(
        _env_file=None,
        embedding_provider="gemini",
        gemini_api_key="gemini-key",
    )
    factory = cast(async_sessionmaker[AsyncSession], object())
    store = build_vector_store(settings, factory)
    assert isinstance(store, PostgresVectorStore)


def test_build_vector_store_accepts_vercel_gateway_qwen_embeddings() -> None:
    settings = Settings(
        _env_file=None,
        embedding_provider="vercel_gateway",
        ai_gateway_api_key="ai-gateway-key",
    )
    factory = cast(async_sessionmaker[AsyncSession], object())
    store = build_vector_store(settings, factory)
    assert isinstance(store, PostgresVectorStore)


def test_build_vector_store_rejects_onnx_embeddings_for_postgres() -> None:
    settings = Settings(
        _env_file=None,
        vector_store="postgres",
        embedding_provider="chroma_onnx",
    )
    with pytest.raises(AppError) as exc_info:
        build_vector_store(settings, cast(async_sessionmaker[AsyncSession], object()))
    assert exc_info.value.status_code == 500
    assert "EMBEDDING_PROVIDER" in exc_info.value.message


def test_build_vector_store_requires_database_for_postgres() -> None:
    settings = Settings(
        _env_file=None,
        vector_store="postgres",
        embedding_provider="gemini",
        gemini_api_key="gemini-key",
    )
    with pytest.raises(AppError) as exc_info:
        build_vector_store(settings, None)
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


def test_build_vector_store_rejects_chroma_outside_development() -> None:
    for environment in ("test", "production"):
        settings = Settings(_env_file=None, environment=environment, vector_store="chroma")
        with pytest.raises(AppError):
            build_vector_store(settings, None)


def test_build_vector_store_allows_chroma_in_development() -> None:
    settings = Settings(_env_file=None, environment="development", vector_store="chroma")
    assert isinstance(build_vector_store(settings, None), ChromaVectorStore)


def test_build_vector_store_rejects_gateway_embeddings_for_chroma() -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        vector_store="chroma",
        embedding_provider="vercel_gateway",
    )
    with pytest.raises(AppError) as exc_info:
        build_vector_store(settings, None)
    assert "Chroma" in exc_info.value.message


def test_build_chunks_splits_sources_and_skips_blank_text() -> None:
    chunks = build_chunks(
        safe_files={
            "app/auth.py": "def verify_jwt_token(token: str) -> bool: return True",
            "empty.py": "   \n\t",
        },
        repo_summary="FastAPI service with JWT auth.",
        business_context="SME invoicing context.",
    )
    assert [chunk.kind for chunk in chunks] == ["code", "metadata", "context"]
    assert chunks[0].source == "app/auth.py"
    assert chunks[1].source == "repo_summary"
    assert chunks[2].source == "business_context"
    assert all(chunk.content.strip() for chunk in chunks)


@pytest.mark.asyncio
async def test_postgres_health_reports_safe_error_when_database_unavailable() -> None:
    store = PostgresVectorStore(
        session_factory=cast(async_sessionmaker[AsyncSession], _BrokenSessionFactory()),
        embedder=_HashingEmbedder(),
    )
    health = await store.health()
    assert health.status == "error"
    assert health.code == VECTOR_STORE_UNAVAILABLE_CODE
    assert health.backend == "postgres"
    assert health.dimension == 768
    assert health.chunk_count == 0


class _FakeHealthStore:
    def __init__(self, health: VectorHealth) -> None:
        self._health = health

    async def index_project(self, *args: object) -> int:
        return 0

    async def query(self, *args: object) -> list[RetrievedChunk]:
        return []

    async def cleanup_job(self, job_id: UUID) -> None:
        return

    async def health(self) -> VectorHealth:
        return self._health


@pytest.mark.asyncio
async def test_vector_health_endpoint_returns_contract_shape(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fake = _FakeHealthStore(
        VectorHealth(backend="postgres", dimension=768, chunk_count=17, latency_ms=6)
    )
    monkeypatch.setattr("app.api.routes.health.build_vector_store", lambda *_args: fake)
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health/vector")

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "backend": "postgres",
        "dimension": 768,
        "chunk_count": 17,
        "latency_ms": 6,
    }


@pytest.mark.asyncio
async def test_vector_health_endpoint_returns_safe_error(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    fake = _FakeHealthStore(
        VectorHealth(
            backend="postgres",
            dimension=768,
            chunk_count=0,
            latency_ms=2,
            status="error",
            code=VECTOR_STORE_UNAVAILABLE_CODE,
        )
    )
    monkeypatch.setattr("app.api.routes.health.build_vector_store", lambda *_args: fake)
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get("/api/v1/health/vector")

    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "error"
    assert body["code"] == VECTOR_STORE_UNAVAILABLE_CODE
    assert body["chunk_count"] == 0
    assert set(body) == {"status", "backend", "dimension", "chunk_count", "latency_ms", "code"}


class _FakeRows:
    def __init__(self, rows: list[tuple[str, str, str, float]]) -> None:
        self._rows = rows

    def all(self) -> list[tuple[str, str, str, float]]:
        return self._rows


class _FakeSession:
    def __init__(self, rows: list[tuple[str, str, str, float]]) -> None:
        self.rows = rows
        self.statements: list[object] = []

    async def execute(self, statement: object) -> _FakeRows:
        self.statements.append(statement)
        return _FakeRows(self.rows)

    async def __aenter__(self) -> "_FakeSession":
        return self

    async def __aexit__(self, *_args: object) -> None:
        return None


class _FakeSessionFactory:
    def __init__(self, rows: list[tuple[str, str, str, float]]) -> None:
        self.session = _FakeSession(rows)

    def __call__(self) -> _FakeSession:
        return self.session


@pytest.mark.asyncio
async def test_postgres_query_overfetches_then_returns_top_k() -> None:
    rows = [(f"src/file_{index}.py", "code", f"chunk {index}", index / 100) for index in range(20)]
    factory = _FakeSessionFactory(rows)
    store = PostgresVectorStore(
        session_factory=cast(async_sessionmaker[AsyncSession], factory),
        embedder=_HashingEmbedder(),
    )

    hits = await store.query(uuid.uuid4(), uuid.uuid4(), "chunk", top_k=2)

    assert [hit.source for hit in hits] == ["src/file_0.py", "src/file_1.py"]
    assert len(factory.session.statements) == 1
    statement = factory.session.statements[0]
    limits = [value for value in statement.compile().params.values() if isinstance(value, int)]
    assert 16 in limits


@pytest.mark.asyncio
async def test_postgres_query_uses_query_embedding_path() -> None:
    rows = [("src/file.py", "code", "chunk", 0.1)]
    factory = _FakeSessionFactory(rows)
    store = PostgresVectorStore(
        session_factory=cast(async_sessionmaker[AsyncSession], factory),
        embedder=_QueryOnlyEmbedder(),
    )

    hits = await store.query(uuid.uuid4(), uuid.uuid4(), "find auth", top_k=1)

    assert [hit.source for hit in hits] == ["src/file.py"]


@pytest.fixture
async def pg_session_factory():
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL is not set")
    engine = create_async_engine(_async_url(TEST_DATABASE_URL), pool_pre_ping=True)
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
    await engine.dispose()


async def _seed_project(
    session_factory: async_sessionmaker[AsyncSession],
    title: str,
) -> UUID:
    async with session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id(f"user_{uuid.uuid4().hex}")
        project = await ProjectRepository(session).create(
            user.id,
            title,
            repo_url=f"https://github.com/acme/{title}",
            template_type="GEMASTIK",
        )
        return project.id


@pytest.mark.asyncio
async def test_postgres_index_query_isolation_and_cleanup(pg_session_factory) -> None:
    project_alpha = await _seed_project(pg_session_factory, "alpha")
    project_beta = await _seed_project(pg_session_factory, "beta")
    job_alpha = uuid.uuid4()
    job_beta = uuid.uuid4()
    store = PostgresVectorStore(pg_session_factory, _HashingEmbedder())

    indexed = await store.index_project(
        project_alpha,
        job_alpha,
        safe_files={
            "app/auth.py": "def verify_jwt_token(token: str) -> bool: return token.startswith('v')",
            "app/billing.py": (
                "def calculate_invoice_total(items: list[float]) -> float: return sum(items)"
            ),
        },
        repo_summary="FastAPI SaaS backend with JWT authentication and billing.",
        business_context="SME invoicing automation.",
    )
    assert indexed >= 4

    await store.index_project(
        project_beta,
        job_beta,
        safe_files={"app/weather.py": "def forecast_rainfall() -> str: return 'sunny'"},
        repo_summary="Weather radar service.",
        business_context="Rainfall alerts for farmers.",
    )

    hits = await store.query(
        project_alpha,
        job_alpha,
        "JWT authentication token verification",
        top_k=2,
        kinds=["code"],
    )
    assert hits
    assert hits[0].source == "app/auth.py"
    assert all(hit.source != "app/weather.py" for hit in hits)

    assert await store.query(project_alpha, job_beta, "JWT authentication") == []
    assert await store.query(project_beta, job_alpha, "JWT authentication") == []

    health = await store.health()
    assert health.status == "ok"
    assert health.backend == "postgres"
    assert health.dimension == 768
    assert health.chunk_count >= indexed + 3

    await store.cleanup_job(job_alpha)
    assert await store.query(project_alpha, job_alpha, "JWT authentication") == []
    remaining = await store.health()
    assert remaining.chunk_count < health.chunk_count
    assert remaining.chunk_count >= 3


@pytest.mark.asyncio
async def test_postgres_query_returns_requested_job_when_other_jobs_dominate(
    pg_session_factory,
) -> None:
    project_id = await _seed_project(pg_session_factory, "recall")
    target_job = uuid.uuid4()
    noisy_job = uuid.uuid4()
    store = PostgresVectorStore(pg_session_factory, _HashingEmbedder())

    await store.index_project(
        project_id,
        target_job,
        safe_files={"app/auth.py": "def verify_jwt_token(token: str) -> bool: return True"},
        repo_summary="JWT authentication service.",
        business_context="SME invoicing automation.",
    )
    noisy_files = {
        f"noise/file_{index}.py": "def verify_jwt_token(token: str) -> bool: return True"
        for index in range(60)
    }
    await store.index_project(
        project_id,
        noisy_job,
        safe_files=noisy_files,
        repo_summary="JWT authentication service.",
        business_context="SME invoicing automation.",
    )

    hits = await store.query(project_id, target_job, "verify jwt token authentication", top_k=2)

    assert hits
    assert all(hit.source.startswith(("app/", "repo_summary", "business_context")) for hit in hits)
    assert all(hit.source != "noise/file_0.py" for hit in hits)


@pytest.mark.asyncio
async def test_postgres_rejects_wrong_embedding_dimension(pg_session_factory) -> None:
    project_id = await _seed_project(pg_session_factory, "dimension")
    job_id = uuid.uuid4()
    store = PostgresVectorStore(pg_session_factory, _HashingEmbedder(dimension=384))

    with pytest.raises(AppError) as exc_info:
        await store.index_project(
            project_id,
            job_id,
            safe_files={"app/main.py": "def main() -> None: return None"},
            repo_summary="",
            business_context="",
        )
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    with pytest.raises(AppError):
        await store.query(project_id, job_id, "main")
