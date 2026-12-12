from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.error_handlers import register_error_handlers
from app.api.routes import health_router, me_router, router, usage_router
from app.core.config import Settings, get_settings
from app.db.engine import create_engine_and_session
from app.services.entitlements import EntitlementService
from app.services.exporter import DocumentExporter
from app.services.pipeline import ProjectPipeline
from app.services.rate_limit import RateLimiter
from app.services.storage import ExportStorage


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings if settings is not None else get_settings()
    resolved_settings.validate_required()
    application = FastAPI(title="ProyekRapi AI API", version="0.1.0")
    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_origin_regex=resolved_settings.cors_origin_regex.strip() or None,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )
    application.state.settings = resolved_settings
    application.state.pipeline = ProjectPipeline(settings=resolved_settings)
    application.state.exporter = DocumentExporter(settings=resolved_settings)
    application.state.export_storage = ExportStorage(
        settings=resolved_settings,
        exporter=application.state.exporter,
    )
    if resolved_settings.database_url:
        application.state.engine, application.state.session_factory = create_engine_and_session(
            resolved_settings
        )
    else:
        application.state.engine = None
        application.state.session_factory = None
    application.state.rate_limiter = RateLimiter(resolved_settings)
    application.state.entitlements = EntitlementService(
        resolved_settings, application.state.session_factory
    )
    register_error_handlers(application)
    application.include_router(router, prefix="/api/v1")
    application.include_router(me_router, prefix="/api/v1")
    application.include_router(health_router, prefix="/api/v1")
    application.include_router(usage_router, prefix="/api/v1")

    @application.get("/")
    async def root_health() -> dict[str, str]:
        return {"service": "proyekrapi-api", "status": "ok"}

    return application


app: FastAPI = create_app()
