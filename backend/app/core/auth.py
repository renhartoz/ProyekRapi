import uuid
from functools import cache
from typing import Annotated, TypedDict

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from pydantic import BaseModel

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.repositories import UserRepository

ALGORITHMS = ["RS256"]
DEV_USER_ID = "00000000-0000-0000-0000-000000000000"
DEV_USER_CLERK_ID = "dev_user"
DEV_USER_EMAIL = "dev@proyekrapi.local"
DEV_USER_NAME = "Pengguna Lokal"


class ClerkClaims(TypedDict):
    sub: str
    email: str | None
    name: str | None


class CurrentUser(BaseModel):
    id: str
    clerk_user_id: str
    email: str | None = None
    name: str | None = None
    plan: str = "free"


_bearer_scheme = HTTPBearer(auto_error=False)


@cache
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url)


def _parse_authorized_parties(raw: str) -> set[str]:
    return {party.strip() for party in raw.split(",") if party.strip()}


def _resolve_signing_key(settings: Settings, token: str) -> object:
    return _get_jwks_client(settings.clerk_jwks_url).get_signing_key_from_jwt(token).key


def verify_clerk_token(token: str, settings: Settings) -> ClerkClaims:
    if not settings.clerk_jwks_url:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "Clerk JWKS URL is not configured.")
    try:
        signing_key = _resolve_signing_key(settings, token)
    except AppError:
        raise
    except Exception as exc:
        raise AppError(
            401, ErrorCode.UNAUTHORIZED, "Token signature could not be verified."
        ) from exc

    try:
        payload = jwt.decode(
            token,
            signing_key,
            algorithms=ALGORITHMS,
            issuer=settings.clerk_issuer,
            options={"require": ["sub", "exp", "azp"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, ErrorCode.UNAUTHORIZED, "Token has expired.") from exc
    except jwt.InvalidIssuerError as exc:
        raise AppError(401, ErrorCode.UNAUTHORIZED, "Token issuer is not trusted.") from exc
    except jwt.PyJWTError as exc:
        raise AppError(401, ErrorCode.UNAUTHORIZED, "Token is invalid.") from exc

    authorized_parties = _parse_authorized_parties(settings.clerk_authorized_parties)
    if payload["azp"] not in authorized_parties:
        raise AppError(401, ErrorCode.UNAUTHORIZED, "Token authorized party is not allowed.")

    email = payload.get("email")
    name = payload.get("name")
    return ClerkClaims(
        sub=str(payload["sub"]),
        email=email if isinstance(email, str) else None,
        name=name if isinstance(name, str) else None,
    )


def _dev_user() -> CurrentUser:
    return CurrentUser(
        id=DEV_USER_ID,
        clerk_user_id=DEV_USER_CLERK_ID,
        email=DEV_USER_EMAIL,
        name=DEV_USER_NAME,
        plan="free",
    )


async def _upsert_dev_user(request: Request) -> CurrentUser:
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        return _dev_user()
    async with session_factory() as session:
        repository = UserRepository(session)
        user = await repository.upsert_dev_user(
            uuid.UUID(DEV_USER_ID),
            clerk_user_id=DEV_USER_CLERK_ID,
            email=DEV_USER_EMAIL,
            name=DEV_USER_NAME,
        )
        return CurrentUser(
            id=str(user.id),
            clerk_user_id=user.clerk_user_id,
            email=user.email,
            name=user.name,
            plan=user.plan,
        )


async def _upsert_clerk_user(request: Request, claims: ClerkClaims) -> CurrentUser:
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise AppError(
            500,
            ErrorCode.INTERNAL_SERVER_ERROR,
            "Database is not configured. Set DATABASE_URL to enable persistence.",
        )
    async with session_factory() as session:
        repository = UserRepository(session)
        user = await repository.upsert_by_clerk_id(
            claims["sub"], email=claims["email"], name=claims["name"]
        )
        return CurrentUser(
            id=str(user.id),
            clerk_user_id=user.clerk_user_id,
            email=user.email,
            name=user.name,
            plan=user.plan,
        )


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
) -> CurrentUser:
    settings: Settings = request.app.state.settings
    if settings.auth_mode == "dev":
        if settings.environment == "production":
            raise AppError(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                "Development authentication is disabled in production.",
            )
        return await _upsert_dev_user(request)

    token = credentials.credentials if credentials is not None else None
    if not token:
        raise AppError(401, ErrorCode.UNAUTHORIZED, "Authentication is required.")
    claims = verify_clerk_token(token, settings)
    return await _upsert_clerk_user(request, claims)
