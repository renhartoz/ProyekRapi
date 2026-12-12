from fastapi import APIRouter, Request

from app.core.config import Settings

health_router = APIRouter()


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
