from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    remaining: int
    reset_at: datetime


class RateLimiter:
    def __init__(
        self,
        settings: Settings,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self._transport = transport

    async def check(
        self,
        user_id: str,
        bucket: str,
        limit: int,
        window_seconds: int,
    ) -> RateLimitResult:
        unconfigured = (
            not self.settings.upstash_redis_rest_url.strip()
            or not self.settings.upstash_redis_rest_token.strip()
        )
        if self.settings.environment != "production" and (
            not self.settings.rate_limit_enabled or unconfigured
        ):
            return RateLimitResult(
                allowed=True,
                remaining=limit,
                reset_at=datetime.now(UTC) + timedelta(seconds=window_seconds),
            )
        key = f"rate:{user_id}:{bucket}"
        try:
            count, pttl_ms = await self._pipeline(key, window_seconds)
        except Exception as exc:
            raise AppError(
                503,
                ErrorCode.RATE_LIMITER_UNAVAILABLE,
                "Rate limiter is unavailable.",
            ) from exc
        return RateLimitResult(
            allowed=count <= limit,
            remaining=max(0, limit - count),
            reset_at=datetime.now(UTC) + timedelta(milliseconds=max(0, pttl_ms)),
        )

    async def _pipeline(self, key: str, window_seconds: int) -> tuple[int, int]:
        url = f"{self.settings.upstash_redis_rest_url.rstrip('/')}/pipeline"
        payload: list[list[object]] = [
            ["INCR", key],
            ["EXPIRE", key, window_seconds, "NX"],
            ["PTTL", key],
        ]
        headers = {"Authorization": f"Bearer {self.settings.upstash_redis_rest_token}"}
        async with httpx.AsyncClient(transport=self._transport, timeout=2.0) as client:
            response = await client.post(url, json=payload, headers=headers)
        response.raise_for_status()
        results = response.json()
        count = int(results[0]["result"])
        pttl = int(results[2]["result"])
        return count, pttl
