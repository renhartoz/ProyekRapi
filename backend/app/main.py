from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from inngest import fast_api as inngest_fast_api

from app.api.error_handlers import register_error_handlers
from app.api.routes import (
    billing_router,
    clerk_webhook_router,
    health_router,
    jobs_router,
    me_router,
    projects_async_router,
    router,
    usage_router,
    webhook_router,
)
from app.core.config import Settings, get_settings
from app.core.middleware import SecurityHeadersMiddleware
from app.db.engine import create_engine_and_session
from app.services.entitlements import EntitlementService
from app.services.exporter import DocumentExporter
from app.services.jobs import InlineDispatcher, InngestDispatcher
from app.services.pipeline import ProjectPipeline
from app.services.rate_limit import RateLimiter
from app.services.storage import ExportStorage
from app.worker.inngest_functions import build_inngest_bundle

_IGNORED_SENTRY_PATHS = frozenset({"/", "/api/v1/health", "/api/v1/health/vector"})


def _drop_health_spans(span: object, _hint: dict) -> object:
    name = str(getattr(span, "name", "") or "")
    if name in _IGNORED_SENTRY_PATHS or "/health" in name:
        return None
    return span


def _init_sentry(settings: Settings) -> None:
    if not settings.sentry_dsn:
        return
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        traces_sample_rate=settings.sentry_traces_sample_rate,
        integrations=[FastApiIntegration()],
        before_send_span=_drop_health_spans,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings if settings is not None else get_settings()
    resolved_settings.validate_required()
    _init_sentry(resolved_settings)
    application = FastAPI(title="ProyekRapi AI API", version="0.1.0")
    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_origin_regex=resolved_settings.cors_origin_regex.strip() or None,
        allow_methods=["GET", "POST", "PATCH", "PUT", "OPTIONS"],
        allow_headers=["*"],
    )
    application.add_middleware(
        SecurityHeadersMiddleware,
        production=resolved_settings.environment == "production",
    )
    application.state.settings = resolved_settings
    if resolved_settings.database_url:
        application.state.engine, application.state.session_factory = create_engine_and_session(
            resolved_settings
        )
    else:
        application.state.engine = None
        application.state.session_factory = None
    application.state.pipeline = ProjectPipeline(
        settings=resolved_settings,
        session_factory=application.state.session_factory,
    )
    application.state.llm = application.state.pipeline.llm
    application.state.exporter = DocumentExporter(settings=resolved_settings)
    application.state.export_storage = ExportStorage(
        settings=resolved_settings,
        exporter=application.state.exporter,
    )
    application.state.rate_limiter = RateLimiter(resolved_settings)
    application.state.entitlements = EntitlementService(
        resolved_settings, application.state.session_factory
    )
    inngest_client, inngest_functions = build_inngest_bundle(
        resolved_settings,
        application.state.session_factory,
        application.state.pipeline,
    )
    application.state.inngest_client = inngest_client
    application.state.job_dispatcher = (
        InngestDispatcher(inngest_client)
        if resolved_settings.environment == "production"
        else InlineDispatcher(
            application.state.session_factory,
            application.state.pipeline,
            resolved_settings.job_stale_seconds,
            resolved_settings.job_max_seconds,
        )
    )
    register_error_handlers(application)
    application.include_router(router, prefix="/api/v1")
    application.include_router(me_router, prefix="/api/v1")
    application.include_router(health_router, prefix="/api/v1")
    application.include_router(usage_router, prefix="/api/v1")
    application.include_router(jobs_router, prefix="/api/v1")
    application.include_router(projects_async_router, prefix="/api/v1")
    application.include_router(billing_router, prefix="/api/v1")
    application.include_router(webhook_router, prefix="/api/v1")
    application.include_router(clerk_webhook_router, prefix="/api/v1")
    inngest_fast_api.serve(application, inngest_client, inngest_functions)

    @application.get("/")
    async def root_health() -> dict[str, str]:
        return {"service": "proyekrapi-api", "status": "ok"}

    return application


app: FastAPI = create_app()
