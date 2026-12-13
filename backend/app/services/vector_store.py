import asyncio
import logging
import math
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

import httpx
from chromadb.utils.embedding_functions import DefaultEmbeddingFunction
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from vercel.oidc import VercelOidcTokenError, get_vercel_oidc_token

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.models import DocumentChunk
from app.services.rag import (
    EMBEDDING_DIMENSION,
    ONNX_EMBEDDING_DIMENSION,
    RAGEngine,
    RetrievedChunk,
    _GeminiEmbeddingFunction,
    split_text,
)

logger = logging.getLogger(__name__)

UPSERT_BATCH_SIZE: int = 200
OVERFETCH_MULTIPLIER: int = 8
OVERFETCH_CAP: int = 200
VECTOR_STORE_UNAVAILABLE_CODE: str = "VECTOR_STORE_UNAVAILABLE"
AI_GATEWAY_BASE_URL: str = "https://ai-gateway.vercel.sh/v1"
DEFAULT_QWEN_EMBEDDING_MODEL: str = "alibaba/qwen3-embedding-8b"
QWEN_EMBEDDING_BATCH_SIZE: int = 20
QWEN_EMBEDDING_MAX_ATTEMPTS: int = 4
QWEN_EMBEDDING_MAX_RETRY_DELAY_SECONDS: float = 30.0
QWEN_EMBEDDING_DEFAULT_RETRY_DELAY_SECONDS: float = 2.0
QWEN_QUERY_INSTRUCTION: str = (
    "Instruct: Given a code repository documentation task, retrieve the most relevant "
    "code and documentation passages.\nQuery: "
)


class Embedder(Protocol):
    def embed(self, texts: Sequence[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class GeminiEmbedder:
    def __init__(self, api_key: str, model: str) -> None:
        self._function = _GeminiEmbeddingFunction(api_key=api_key, model=model)

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        vectors = self._function(list(texts))
        return [list(vector) for vector in vectors]

    def embed_query(self, text: str) -> list[float]:
        return self.embed([text])[0]


class OnnxEmbedder:
    def __init__(self) -> None:
        self._function = DefaultEmbeddingFunction()

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        vectors = self._function(list(texts))
        return [list(vector) for vector in vectors]

    def embed_query(self, text: str) -> list[float]:
        return self.embed([text])[0]


class VercelGatewayEmbedder:
    def __init__(
        self,
        api_key: str,
        model: str = DEFAULT_QWEN_EMBEDDING_MODEL,
        base_url: str = AI_GATEWAY_BASE_URL,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model.strip() or DEFAULT_QWEN_EMBEDDING_MODEL
        self._base_url = (base_url.strip() or AI_GATEWAY_BASE_URL).rstrip("/")

    def _resolve_api_key(self) -> str:
        if self._api_key:
            return self._api_key
        try:
            return get_vercel_oidc_token()
        except VercelOidcTokenError as exc:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "AI Gateway credentials are not configured.",
            ) from exc

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        items = list(texts)
        vectors: list[list[float]] = []
        for start in range(0, len(items), QWEN_EMBEDDING_BATCH_SIZE):
            batch = items[start : start + QWEN_EMBEDDING_BATCH_SIZE]
            if not batch:
                continue
            data = self._post_batch(batch)
            vectors.extend(self._parse_embeddings(data, len(batch)))
        return vectors

    def embed_query(self, text: str) -> list[float]:
        return self.embed([f"{QWEN_QUERY_INSTRUCTION}{text}"])[0]

    def _post_batch(self, batch: list[str]) -> dict[str, object]:
        payload = {"model": self._model, "input": batch}
        headers = {
            "Authorization": f"Bearer {self._resolve_api_key()}",
            "Content-Type": "application/json",
        }
        url = f"{self._base_url}/embeddings"
        for attempt in range(QWEN_EMBEDDING_MAX_ATTEMPTS):
            try:
                response = httpx.post(url, headers=headers, json=payload, timeout=60.0)
            except httpx.HTTPError as exc:
                if attempt == QWEN_EMBEDDING_MAX_ATTEMPTS - 1:
                    logger.exception("AI Gateway embedding request failed")
                    raise AppError(
                        500,
                        ErrorCode.INTERNAL_SERVER_ERROR,
                        "Embedding provider request failed.",
                    ) from exc
                self._sleep_before_retry(attempt, "request failed")
                continue
            if response.status_code == 429 or response.status_code >= 500:
                if attempt == QWEN_EMBEDDING_MAX_ATTEMPTS - 1:
                    if response.status_code == 429:
                        break
                    logger.error(
                        "AI Gateway embedding request failed with status %s",
                        response.status_code,
                    )
                    raise AppError(
                        500,
                        ErrorCode.INTERNAL_SERVER_ERROR,
                        "Embedding provider request failed.",
                    )
                self._sleep_before_retry(
                    attempt,
                    "rate limited" if response.status_code == 429 else "server error",
                    response,
                )
                continue
            try:
                response.raise_for_status()
            except httpx.HTTPError as exc:
                logger.exception("AI Gateway embedding request failed")
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider request failed.",
                ) from exc
            try:
                data = response.json()
            except ValueError as exc:
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                ) from exc
            if not isinstance(data, dict):
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                )
            return data
        raise AppError(
            503,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Embedding provider is rate limited. Retry later.",
        )

    def _sleep_before_retry(
        self,
        attempt: int,
        reason: str,
        response: httpx.Response | None = None,
    ) -> None:
        if response is not None:
            delay = self._retry_delay_seconds(response, attempt)
        else:
            delay = min(
                QWEN_EMBEDDING_DEFAULT_RETRY_DELAY_SECONDS * (2**attempt),
                QWEN_EMBEDDING_MAX_RETRY_DELAY_SECONDS,
            )
        logger.warning("AI Gateway embedding %s; retrying in %.1f seconds", reason, delay)
        time.sleep(delay)

    @staticmethod
    def _retry_delay_seconds(response: httpx.Response, attempt: int) -> float:
        header = response.headers.get("retry-after", "").strip()
        if header:
            try:
                return min(max(float(header), 1.0), QWEN_EMBEDDING_MAX_RETRY_DELAY_SECONDS)
            except ValueError:
                pass
        return min(
            QWEN_EMBEDDING_DEFAULT_RETRY_DELAY_SECONDS * (2**attempt),
            QWEN_EMBEDDING_MAX_RETRY_DELAY_SECONDS,
        )

    @classmethod
    def _parse_embeddings(cls, data: dict[str, object], expected: int) -> list[list[float]]:
        raw = data.get("data")
        if not isinstance(raw, list) or len(raw) != expected:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Embedding provider returned an invalid response.",
            )
        indexed: list[tuple[int, list[float]]] = []
        for fallback_index, item in enumerate(raw):
            if not isinstance(item, dict):
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                )
            raw_vector = item.get("embedding")
            if not isinstance(raw_vector, list):
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                )
            raw_index = item.get("index", fallback_index)
            index = raw_index if isinstance(raw_index, int) else fallback_index
            try:
                vector = [float(value) for value in raw_vector]
            except (TypeError, ValueError) as exc:
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                ) from exc
            indexed.append((index, vector))
        indexed.sort(key=lambda pair: pair[0])
        return [cls._normalize(vector) for _, vector in indexed]

    @staticmethod
    def _normalize(vector: list[float]) -> list[float]:
        if len(vector) < EMBEDDING_DIMENSION:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Embedding dimension does not match the vector store schema.",
            )
        truncated = vector[:EMBEDDING_DIMENSION]
        norm = math.sqrt(sum(value * value for value in truncated))
        if norm == 0.0:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Embedding provider returned a zero vector.",
            )
        return [value / norm for value in truncated]


@dataclass(frozen=True)
class VectorHealth:
    backend: str
    dimension: int
    chunk_count: int
    latency_ms: int
    status: str = "ok"
    code: str | None = None


@dataclass(frozen=True)
class _Chunk:
    source: str
    kind: str
    content: str


class VectorStore(Protocol):
    async def index_project(
        self,
        project_id: UUID,
        job_id: UUID,
        safe_files: dict[str, str],
        repo_summary: str,
        business_context: str,
    ) -> int: ...

    async def query(
        self,
        project_id: UUID,
        job_id: UUID,
        query_text: str,
        top_k: int = 6,
        kinds: list[str] | None = None,
    ) -> list[RetrievedChunk]: ...

    async def cleanup_job(self, job_id: UUID) -> None: ...

    async def health(self) -> VectorHealth: ...


def _source_chunks(source: str, kind: str, text: str) -> list[_Chunk]:
    return [
        _Chunk(source=source, kind=kind, content=chunk)
        for chunk in split_text(text)
        if chunk.strip() != ""
    ]


def build_chunks(
    safe_files: dict[str, str],
    repo_summary: str,
    business_context: str,
) -> list[_Chunk]:
    chunks: list[_Chunk] = []
    for file_path, content in safe_files.items():
        chunks.extend(_source_chunks(file_path, "code", content))
    chunks.extend(_source_chunks("repo_summary", "metadata", repo_summary))
    chunks.extend(_source_chunks("business_context", "context", business_context))
    return chunks


def _elapsed_ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


def _overfetch_limit(top_k: int) -> int:
    return min(top_k * OVERFETCH_MULTIPLIER, max(top_k, OVERFETCH_CAP))


def _error_health(backend: str, dimension: int, started: float) -> VectorHealth:
    return VectorHealth(
        backend=backend,
        dimension=dimension,
        chunk_count=0,
        latency_ms=_elapsed_ms(started),
        status="error",
        code=VECTOR_STORE_UNAVAILABLE_CODE,
    )


class PostgresVectorStore:
    backend = "postgres"

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        embedder: Embedder,
        dimension: int = EMBEDDING_DIMENSION,
    ) -> None:
        self._session_factory = session_factory
        self._embedder = embedder
        self._dimension = dimension

    def _validate(self, vectors: Sequence[Sequence[float]]) -> None:
        for vector in vectors:
            if len(vector) != self._dimension:
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding dimension does not match the vector store schema.",
                )

    async def _embed(self, texts: Sequence[str]) -> list[list[float]]:
        vectors = await asyncio.to_thread(self._embedder.embed, texts)
        self._validate(vectors)
        return vectors

    async def index_project(
        self,
        project_id: UUID,
        job_id: UUID,
        safe_files: dict[str, str],
        repo_summary: str,
        business_context: str,
    ) -> int:
        chunks = build_chunks(safe_files, repo_summary, business_context)
        if not chunks:
            return 0
        vectors = await self._embed([chunk.content for chunk in chunks])
        async with self._session_factory() as session:
            await session.execute(delete(DocumentChunk).where(DocumentChunk.job_id == job_id))
            rows = [
                DocumentChunk(
                    project_id=project_id,
                    job_id=job_id,
                    source=chunk.source,
                    kind=chunk.kind,
                    content=chunk.content,
                    embedding=vector,
                )
                for chunk, vector in zip(chunks, vectors, strict=True)
            ]
            for start in range(0, len(rows), UPSERT_BATCH_SIZE):
                session.add_all(rows[start : start + UPSERT_BATCH_SIZE])
            await session.commit()
        return len(rows)

    async def query(
        self,
        project_id: UUID,
        job_id: UUID,
        query_text: str,
        top_k: int = 6,
        kinds: list[str] | None = None,
    ) -> list[RetrievedChunk]:
        if top_k <= 0 or query_text.strip() == "":
            return []
        if kinds is not None and len(kinds) == 0:
            return []
        vector = await asyncio.to_thread(self._embedder.embed_query, query_text)
        self._validate([vector])
        distance = DocumentChunk.embedding.cosine_distance(vector).label("distance")
        statement = select(
            DocumentChunk.source,
            DocumentChunk.kind,
            DocumentChunk.content,
            distance,
        ).where(
            DocumentChunk.project_id == project_id,
            DocumentChunk.job_id == job_id,
        )
        if kinds is not None:
            statement = statement.where(DocumentChunk.kind.in_(kinds))
        statement = statement.order_by(distance).limit(_overfetch_limit(top_k))
        async with self._session_factory() as session:
            rows = (await session.execute(statement)).all()
        hits = [
            RetrievedChunk(
                source=str(source),
                kind=str(kind),
                content=str(content),
                distance=float(row_distance),
            )
            for source, kind, content, row_distance in rows
        ]
        return hits[:top_k]

    async def cleanup_job(self, job_id: UUID) -> None:
        async with self._session_factory() as session:
            await session.execute(delete(DocumentChunk).where(DocumentChunk.job_id == job_id))
            await session.commit()

    async def health(self) -> VectorHealth:
        started = time.monotonic()
        try:
            async with self._session_factory() as session:
                count = await session.scalar(select(func.count()).select_from(DocumentChunk))
        except Exception:
            logger.warning("Vector store health probe failed", exc_info=True)
            return _error_health(self.backend, self._dimension, started)
        return VectorHealth(
            backend=self.backend,
            dimension=self._dimension,
            chunk_count=int(count or 0),
            latency_ms=_elapsed_ms(started),
        )


class ChromaVectorStore:
    backend = "chroma"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._engine: RAGEngine | None = None
        self._lock = asyncio.Lock()
        self._dimension = (
            EMBEDDING_DIMENSION
            if settings.embedding_provider == "gemini"
            else ONNX_EMBEDDING_DIMENSION
        )

    async def _get_engine(self) -> RAGEngine:
        if self._engine is None:
            async with self._lock:
                if self._engine is None:
                    self._engine = await asyncio.to_thread(RAGEngine, self._settings)
        return self._engine

    async def index_project(
        self,
        project_id: UUID,
        job_id: UUID,
        safe_files: dict[str, str],
        repo_summary: str,
        business_context: str,
    ) -> int:
        engine = await self._get_engine()
        return await asyncio.to_thread(
            engine.index_project,
            str(job_id),
            safe_files,
            repo_summary,
            business_context,
        )

    async def query(
        self,
        project_id: UUID,
        job_id: UUID,
        query_text: str,
        top_k: int = 6,
        kinds: list[str] | None = None,
    ) -> list[RetrievedChunk]:
        engine = await self._get_engine()
        return await asyncio.to_thread(engine.query, str(job_id), query_text, top_k, kinds)

    async def cleanup_job(self, job_id: UUID) -> None:
        engine = await self._get_engine()
        await asyncio.to_thread(engine.cleanup_collection, str(job_id))

    async def health(self) -> VectorHealth:
        started = time.monotonic()
        try:
            engine = await self._get_engine()
            count = await asyncio.to_thread(engine.count_chunks)
        except Exception:
            logger.warning("Chroma vector store health probe failed", exc_info=True)
            return _error_health(self.backend, self._dimension, started)
        return VectorHealth(
            backend=self.backend,
            dimension=engine.dimension,
            chunk_count=count,
            latency_ms=_elapsed_ms(started),
        )


def _build_embedder(settings: Settings) -> Embedder:
    if settings.embedding_provider == "gemini":
        if settings.gemini_api_key.strip() == "":
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "GEMINI_API_KEY is required when embedding_provider is 'gemini'.",
            )
        return GeminiEmbedder(
            api_key=settings.gemini_api_key,
            model=settings.gemini_embedding_model,
        )
    if settings.embedding_provider == "vercel_gateway":
        return VercelGatewayEmbedder(
            api_key=settings.ai_gateway_api_key,
            model=settings.qwen_embedding_model,
            base_url=settings.ai_gateway_base_url,
        )
    return OnnxEmbedder()


def build_vector_store(
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession] | None,
) -> VectorStore:
    if settings.vector_store == "postgres":
        if settings.embedding_provider not in {"gemini", "vercel_gateway"}:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Postgres vector store requires EMBEDDING_PROVIDER='gemini' or "
                "'vercel_gateway' so embeddings match the vector(768) column.",
            )
        if session_factory is None:
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Vector store database is not configured.",
            )
        return PostgresVectorStore(
            session_factory=session_factory,
            embedder=_build_embedder(settings),
        )
    if settings.environment != "development":
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Chroma vector store is only available in development.",
        )
    if settings.embedding_provider == "vercel_gateway":
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Chroma vector store does not support vercel_gateway embeddings; use Postgres.",
        )
    return ChromaVectorStore(settings)
