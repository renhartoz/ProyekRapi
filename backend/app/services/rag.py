import hashlib
import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

import chromadb
import chromadb.config
import httpx
from chromadb.api import ClientAPI
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings, Metadata, Where
from chromadb.errors import NotFoundError
from chromadb.utils.embedding_functions import DefaultEmbeddingFunction
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode

logger = logging.getLogger(__name__)

GEMINI_API_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
GEMINI_OUTPUT_DIMENSIONALITY: int = 768
GEMINI_EMBED_BATCH_SIZE: int = 20
GEMINI_EMBED_BATCH_INTERVAL_SECONDS: float = 15.0
GEMINI_EMBED_MAX_ATTEMPTS: int = 4
GEMINI_EMBED_MAX_RETRY_DELAY_SECONDS: float = 65.0
GEMINI_EMBED_DEFAULT_RETRY_DELAY_SECONDS: float = 20.0
UPSERT_BATCH_SIZE: int = 200
CHUNK_SIZE: int = 3000
CHUNK_OVERLAP: int = 300
EMBEDDING_DIMENSION: int = 768
ONNX_EMBEDDING_DIMENSION: int = 384

_SPLITTER = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE,
    chunk_overlap=CHUNK_OVERLAP,
)


def split_text(text: str) -> list[str]:
    if text.strip() == "":
        return []
    return _SPLITTER.split_text(text)


@dataclass(frozen=True)
class RetrievedChunk:
    source: str
    kind: str
    content: str
    distance: float


def _gemini_retry_delay_seconds(response: httpx.Response) -> float:
    header = response.headers.get("retry-after", "").strip()
    if header:
        try:
            return min(max(float(header), 1.0), GEMINI_EMBED_MAX_RETRY_DELAY_SECONDS)
        except ValueError:
            pass
    try:
        body = response.json()
    except ValueError:
        body = {}
    details = body.get("error", {}).get("details", []) if isinstance(body, dict) else []
    for detail in details:
        if not isinstance(detail, dict):
            continue
        if str(detail.get("@type", "")).endswith("RetryInfo"):
            raw = str(detail.get("retryDelay", "")).strip()
            if raw.endswith("s"):
                try:
                    return min(
                        max(float(raw[:-1]), 1.0),
                        GEMINI_EMBED_MAX_RETRY_DELAY_SECONDS,
                    )
                except ValueError:
                    continue
    return GEMINI_EMBED_DEFAULT_RETRY_DELAY_SECONDS


class _GeminiEmbeddingFunction(EmbeddingFunction[Documents]):
    _api_key: str
    _model: str

    def __init__(self, api_key: str, model: str = DEFAULT_GEMINI_EMBEDDING_MODEL) -> None:
        self._api_key = api_key
        self._model = model.strip() or DEFAULT_GEMINI_EMBEDDING_MODEL

    def _post_batch(
        self,
        embed_url: str,
        payload: dict[str, object],
    ) -> dict[str, object]:
        for _attempt in range(GEMINI_EMBED_MAX_ATTEMPTS):
            try:
                response = httpx.post(
                    embed_url,
                    headers={"x-goog-api-key": self._api_key},
                    json=payload,
                    timeout=60.0,
                )
            except httpx.HTTPError as exc:
                logger.exception("Embedding provider request failed")
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider request failed.",
                ) from exc
            if response.status_code == 429:
                delay = _gemini_retry_delay_seconds(response)
                logger.warning(
                    "Gemini embedding rate limited; retrying in %.1f seconds",
                    delay,
                )
                time.sleep(delay)
                continue
            try:
                response.raise_for_status()
            except httpx.HTTPError as exc:
                logger.exception("Embedding provider request failed")
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider request failed.",
                ) from exc
            data = response.json()
            if not isinstance(data, dict):
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                )
            return cast(dict[str, object], data)
        raise AppError(
            503,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Embedding provider is rate limited. Retry later or use a paid Gemini API key.",
        )

    def __call__(self, input: Documents) -> Embeddings:
        vectors: list[list[float]] = []
        items = list(input)
        embed_url = f"{GEMINI_API_BASE_URL}/{self._model}:batchEmbedContents"
        for batch_index, start in enumerate(range(0, len(items), GEMINI_EMBED_BATCH_SIZE)):
            if batch_index > 0:
                time.sleep(GEMINI_EMBED_BATCH_INTERVAL_SECONDS)
            batch = items[start : start + GEMINI_EMBED_BATCH_SIZE]
            payload = {
                "requests": [
                    {
                        "model": f"models/{self._model}",
                        "content": {"parts": [{"text": text}]},
                        "output_dimensionality": GEMINI_OUTPUT_DIMENSIONALITY,
                    }
                    for text in batch
                ]
            }
            data = self._post_batch(embed_url, payload)
            raw_embeddings = data.get("embeddings", [])
            if not isinstance(raw_embeddings, list):
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "Embedding provider returned an invalid response.",
                )
            for item in raw_embeddings:
                if not isinstance(item, dict):
                    continue
                values = item.get("values", [])
                if isinstance(values, list):
                    vectors.append([float(v) for v in values])
        return cast(Embeddings, vectors)

    @staticmethod
    def name() -> str:
        return "gemini"

    def get_config(self) -> dict[str, Any]:
        return {"model": self._model}

    @staticmethod
    def build_from_config(config: dict[str, Any]) -> "_GeminiEmbeddingFunction":
        return _GeminiEmbeddingFunction(
            api_key=str(config.get("api_key", "")),
            model=str(config.get("model", DEFAULT_GEMINI_EMBEDDING_MODEL)),
        )

    @staticmethod
    def validate_config(config: dict[str, Any]) -> None:
        return


class RAGEngine:
    _settings: Settings
    _splitter: RecursiveCharacterTextSplitter
    _client: ClientAPI
    _embedding_function: EmbeddingFunction[Documents]

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._embedding_function = self._build_embedding_function(settings)
        chroma_settings = chromadb.config.Settings(anonymized_telemetry=False)
        if settings.chroma_mode == "ephemeral":
            self._client = chromadb.EphemeralClient(settings=chroma_settings)
        else:
            Path(settings.chroma_dir).mkdir(parents=True, exist_ok=True)
            self._client = chromadb.PersistentClient(
                path=settings.chroma_dir,
                settings=chroma_settings,
            )

    def _build_embedding_function(self, settings: Settings) -> EmbeddingFunction[Documents]:
        if settings.embedding_provider == "gemini":
            if settings.gemini_api_key.strip() == "":
                raise AppError(
                    500,
                    ErrorCode.INTERNAL_SERVER_ERROR,
                    "GEMINI_API_KEY is required when embedding_provider is 'gemini'.",
                )
            return _GeminiEmbeddingFunction(
                api_key=settings.gemini_api_key,
                model=settings.gemini_embedding_model.strip() or DEFAULT_GEMINI_EMBEDDING_MODEL,
            )
        return DefaultEmbeddingFunction()

    def _collection_name(self, job_id: str) -> str:
        return f"proyekrapi_{job_id}"

    def chunk_text(self, text: str) -> list[str]:
        return split_text(text)

    @property
    def dimension(self) -> int:
        if self._settings.embedding_provider == "gemini":
            return EMBEDDING_DIMENSION
        return ONNX_EMBEDDING_DIMENSION

    def count_chunks(self) -> int:
        total = 0
        for collection in self._client.list_collections():
            total += self._client.get_collection(name=collection.name).count()
        return total

    def _append_source_chunks(
        self,
        ids: list[str],
        documents: list[str],
        metadatas: list[Metadata],
        source: str,
        kind: str,
        text: str,
    ) -> None:
        for index, chunk in enumerate(self.chunk_text(text)):
            if chunk.strip() == "":
                continue
            raw_id = f"{kind}:{source}:{index}"
            chunk_id = hashlib.sha256(raw_id.encode("utf-8")).hexdigest()
            ids.append(chunk_id)
            documents.append(chunk)
            metadatas.append({"source": source, "kind": kind})

    def index_project(
        self,
        job_id: str,
        safe_files: dict[str, str],
        repo_summary: str,
        business_context: str,
    ) -> int:
        ids: list[str] = []
        documents: list[str] = []
        metadatas: list[Metadata] = []

        for file_path, content in safe_files.items():
            self._append_source_chunks(ids, documents, metadatas, file_path, "code", content)

        self._append_source_chunks(
            ids, documents, metadatas, "repo_summary", "metadata", repo_summary
        )
        self._append_source_chunks(
            ids, documents, metadatas, "business_context", "context", business_context
        )

        if not documents:
            return 0

        collection = self._client.get_or_create_collection(
            name=self._collection_name(job_id),
            embedding_function=self._embedding_function,
        )
        for start in range(0, len(documents), UPSERT_BATCH_SIZE):
            end = start + UPSERT_BATCH_SIZE
            collection.upsert(
                ids=ids[start:end],
                documents=documents[start:end],
                metadatas=metadatas[start:end],
            )
        return len(documents)

    def query(
        self,
        job_id: str,
        query_text: str,
        top_k: int = 6,
        kinds: list[str] | None = None,
    ) -> list[RetrievedChunk]:
        if top_k <= 0 or query_text.strip() == "":
            return []
        if kinds is not None and len(kinds) == 0:
            return []

        try:
            collection = self._client.get_collection(
                name=self._collection_name(job_id),
                embedding_function=self._embedding_function,
            )
        except (NotFoundError, ValueError):
            return []

        count = collection.count()
        if count == 0:
            return []

        where_filter: Where | None = None
        if kinds is not None:
            where_filter = cast(Where, {"kind": {"$in": kinds}})

        result = collection.query(
            query_texts=[query_text],
            n_results=min(top_k, count),
            where=where_filter,
            include=["documents", "metadatas", "distances"],
        )

        raw_docs: Sequence[str] = (result.get("documents") or [[]])[0]
        raw_metas: Sequence[Metadata | None] = (result.get("metadatas") or [[]])[0]
        raw_distances: Sequence[float] = (result.get("distances") or [[]])[0]

        chunks: list[RetrievedChunk] = []
        for doc, meta, dist in zip(raw_docs, raw_metas, raw_distances, strict=False):
            meta_dict = meta or {}
            chunks.append(
                RetrievedChunk(
                    source=str(meta_dict.get("source", "")),
                    kind=str(meta_dict.get("kind", "")),
                    content=doc,
                    distance=float(dist),
                )
            )
        return chunks

    def cleanup_collection(self, job_id: str) -> None:
        try:
            self._client.delete_collection(name=self._collection_name(job_id))
        except (NotFoundError, ValueError):
            return
