from enum import StrEnum


class ErrorCode(StrEnum):
    INVALID_REPO_URL = "INVALID_REPO_URL"
    MISSING_CONTEXT = "MISSING_CONTEXT"
    INVALID_INPUT = "INVALID_INPUT"
    NOT_FOUND = "NOT_FOUND"
    CONFLICT = "CONFLICT"
    RATE_LIMIT_EXCEEDED = "RATE_LIMIT_EXCEEDED"
    RATE_LIMITER_UNAVAILABLE = "RATE_LIMITER_UNAVAILABLE"
    UNAUTHORIZED = "UNAUTHORIZED"
    INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR"
    JOB_TIMEOUT = "JOB_TIMEOUT"
    BILLING_UNAVAILABLE = "BILLING_UNAVAILABLE"
    PLAN_NOT_PURCHASABLE = "PLAN_NOT_PURCHASABLE"
    INVALID_WEBHOOK = "INVALID_WEBHOOK"
    AUDIT_REQUIRED = "AUDIT_REQUIRED"
    AUDIT_UNAVAILABLE = "AUDIT_UNAVAILABLE"
    REWRITE_UNAVAILABLE = "REWRITE_UNAVAILABLE"


class AppError(Exception):
    status_code: int
    error_code: ErrorCode
    message: str

    def __init__(self, status_code: int, error_code: ErrorCode, message: str) -> None:
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        super().__init__(message)
