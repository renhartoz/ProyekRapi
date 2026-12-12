import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exceptions import AppError, ErrorCode
from app.core.logging import format_exception_redacted
from app.schemas.project import ErrorResponse

logger = logging.getLogger(__name__)


def _error_json_response(status_code: int, error_code: ErrorCode, message: str) -> JSONResponse:
    payload = ErrorResponse(error_code=error_code, message=message).model_dump(mode="json")
    return JSONResponse(status_code=status_code, content=payload)


def _format_validation_error(exc: RequestValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "Invalid request input."
    first = errors[0]
    loc_parts = [str(part) for part in first.get("loc", ()) if part != "body"]
    field = ".".join(loc_parts)
    msg = str(first.get("msg") or "Invalid request input.")
    return f"{field}: {msg}" if field else msg


def _map_http_exception(exc: StarletteHTTPException) -> tuple[int, ErrorCode, str]:
    status_code = exc.status_code
    if status_code == 404:
        return 404, ErrorCode.NOT_FOUND, str(exc.detail or "Resource not found.")
    if status_code == 429:
        return 429, ErrorCode.RATE_LIMIT_EXCEEDED, str(exc.detail or "Rate limit exceeded.")
    if status_code >= 500:
        return status_code, ErrorCode.INTERNAL_SERVER_ERROR, "Internal server error."
    return status_code, ErrorCode.INVALID_INPUT, str(exc.detail or "Invalid request.")


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return _error_json_response(exc.status_code, exc.error_code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        return _error_json_response(400, ErrorCode.INVALID_INPUT, _format_validation_error(exc))

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        _request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        status_code, error_code, message = _map_http_exception(exc)
        return _error_json_response(status_code, error_code, message)

    @app.exception_handler(Exception)
    async def handle_unexpected_exception(_request: Request, exc: Exception) -> JSONResponse:
        logger.error("Unhandled exception: %s", format_exception_redacted(exc))
        return _error_json_response(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "An unexpected internal server error occurred.",
        )
