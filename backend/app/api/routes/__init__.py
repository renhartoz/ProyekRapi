from app.api.routes.health import health_router
from app.api.routes.me import me_router
from app.api.routes.projects import router

__all__ = ["router", "health_router", "me_router"]
