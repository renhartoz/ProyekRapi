import time

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.logging import log_request, request_id_var, resolve_request_id

REQUEST_ID_HEADER = "X-Request-ID"

HSTS_HEADER = "Strict-Transport-Security"
HSTS_VALUE = "max-age=31536000; includeSubDomains"

BASE_SECURITY_HEADERS: dict[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
}


def _build_content_security_policy(production: bool) -> str:
    connect_src = (
        "'self' https://*.clerk.accounts.dev https://api.clerk.com"
        if production
        else "'self' http://localhost:8000 https://*.clerk.accounts.dev https://api.clerk.com"
    )
    return (
        "default-src 'self'; "
        "script-src 'self' https://*.clerk.accounts.dev; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https://img.clerk.com https://*.clerk.accounts.dev; "
        "font-src 'self' data:; "
        f"connect-src {connect_src}; "
        "frame-src https://*.clerk.accounts.dev; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'"
    )


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp, production: bool) -> None:
        self.app = app
        self.production = production
        self.security_headers = {
            **BASE_SECURITY_HEADERS,
            "Content-Security-Policy": _build_content_security_policy(production),
        }

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = resolve_request_id(Headers(scope=scope).get(REQUEST_ID_HEADER))
        token = request_id_var.set(request_id)
        status_code = 0
        started_at = time.perf_counter()

        async def send_with_headers(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                headers = MutableHeaders(scope=message)
                headers[REQUEST_ID_HEADER] = request_id
                for key, value in self.security_headers.items():
                    headers[key] = value
                if self.production:
                    headers[HSTS_HEADER] = HSTS_VALUE
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        finally:
            request_id_var.reset(token)
            log_request(
                method=scope.get("method", ""),
                path=scope.get("path", ""),
                status=status_code,
                duration_ms=(time.perf_counter() - started_at) * 1000,
                request_id=request_id,
            )
