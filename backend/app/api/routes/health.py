import logging
import time

from fastapi import APIRouter, Request

from app.core.config import Settings
from app.services.rag import EMBEDDING_DIMENSION, ONNX_EMBEDDING_DIMENSION
from app.services.vector_store import VECTOR_STORE_UNAVAILABLE_CODE, build_vector_store

logger = logging.getLogger(__name__)

health_router = APIRouter()


def _configured_dimension(settings: Settings) -> int:
    if settings.vector_store == "postgres" or settings.embedding_provider == "gemini":
        return EMBEDDING_DIMENSION
    return ONNX_EMBEDDING_DIMENSION


@health_router.get("/health")
async def health_check(request: Request) -> dict[str, object]:
    settings: Settings = request.app.state.settings
    config = "ok" if not settings.missing_config_fields() else "missing"
    return {
        "status": "ok" if config == "ok" else "degraded",
        "checks": {
            "config": config,
            "database": "configured" if settings.database_url else "not_configured",
            "storage": "configured" if settings.storage_configured else "local",
            "auth": "clerk" if settings.auth_mode == "clerk" else "dev",
        },
    }


@health_router.get("/health/vector")
async def vector_health(request: Request) -> dict[str, object]:
    settings: Settings = request.app.state.settings
    started = time.monotonic()
    backend = settings.vector_store
    dimension = _configured_dimension(settings)
    try:
        store = build_vector_store(settings, request.app.state.session_factory)
        health = await store.health()
    except Exception:
        logger.warning("Vector health probe failed", exc_info=True)
        return {
            "status": "error",
            "backend": backend,
            "dimension": dimension,
            "chunk_count": 0,
            "latency_ms": int((time.monotonic() - started) * 1000),
            "code": VECTOR_STORE_UNAVAILABLE_CODE,
        }
    payload: dict[str, object] = {
        "status": health.status,
        "backend": health.backend,
        "dimension": health.dimension,
        "chunk_count": health.chunk_count,
        "latency_ms": health.latency_ms,
    }
    if health.code is not None:
        payload["code"] = health.code
    return payload
