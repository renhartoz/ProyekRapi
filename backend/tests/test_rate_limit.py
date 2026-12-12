import json
from datetime import UTC, datetime

import httpx
import pytest

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.services.rate_limit import RateLimiter


def _settings(**overrides: object) -> Settings:
    kwargs: dict[str, object] = {
        "upstash_redis_rest_url": "https://test.upstash.io",
        "upstash_redis_rest_token": "test-token",
        "rate_limit_enabled": True,
    }
    kwargs.update(overrides)
    return Settings(_env_file=None, **kwargs)


class _FixedWindowUpstash:
    def __init__(self, window_seconds: float) -> None:
        self.window = window_seconds
        self._keys: dict[str, tuple[int, float]] = {}
        self._now = 1000.0

    def advance(self, seconds: float) -> None:
        self._now += seconds

    def handle(self, request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        results: list[dict[str, int]] = []
        for command in payload:
            op = command[0].upper()
            key = command[1]
            if op == "INCR":
                count, expiry = self._keys.get(key, (0, self._now))
                if expiry <= self._now:
                    count = 0
                count += 1
                self._keys[key] = (count, expiry)
                results.append({"result": count})
            elif op == "EXPIRE":
                entry = self._keys.get(key)
                if entry is None:
                    results.append({"result": 0})
                    continue
                count, expiry = entry
                if expiry <= self._now:
                    self._keys[key] = (count, self._now + self.window)
                    results.append({"result": 1})
                else:
                    results.append({"result": 0})
            elif op == "PTTL":
                entry = self._keys.get(key)
                if entry is None:
                    results.append({"result": -2})
                    continue
                _, expiry = entry
                results.append({"result": int(max(0, (expiry - self._now) * 1000))})
        return httpx.Response(200, json=results)


@pytest.mark.asyncio
async def test_check_allows_when_disabled() -> None:
    limiter = RateLimiter(_settings(rate_limit_enabled=False))
    result = await limiter.check("user_1", "generate", limit=5, window_seconds=60)

    assert result.allowed is True
    assert result.remaining == 5
    assert result.reset_at > datetime.now(UTC)


@pytest.mark.asyncio
async def test_check_allows_outside_production_when_redis_is_unconfigured() -> None:
    limiter = RateLimiter(
        Settings(_env_file=None, environment="development", rate_limit_enabled=True)
    )
    result = await limiter.check("user_1", "generate", limit=5, window_seconds=60)

    assert result.allowed is True
    assert result.remaining == 5
    assert result.reset_at > datetime.now(UTC)


@pytest.mark.asyncio
async def test_burst_over_limit_is_not_allowed() -> None:
    fake = _FixedWindowUpstash(window_seconds=60)
    limiter = RateLimiter(_settings(), transport=httpx.MockTransport(fake.handle))

    results = [
        await limiter.check("user_1", "generate", limit=2, window_seconds=60) for _ in range(3)
    ]

    assert [result.allowed for result in results] == [True, True, False]
    assert results[2].remaining == 0
    assert results[2].reset_at > datetime.now(UTC)


@pytest.mark.asyncio
async def test_window_reset_allows_after_expiry() -> None:
    fake = _FixedWindowUpstash(window_seconds=1)
    limiter = RateLimiter(_settings(), transport=httpx.MockTransport(fake.handle))

    first = await limiter.check("user_1", "generate", limit=1, window_seconds=1)
    second = await limiter.check("user_1", "generate", limit=1, window_seconds=1)
    assert first.allowed is True
    assert second.allowed is False

    fake.advance(1.5)
    third = await limiter.check("user_1", "generate", limit=1, window_seconds=1)
    assert third.allowed is True
    assert third.remaining == 0


@pytest.mark.asyncio
async def test_pipeline_sends_incr_expire_pttl() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["payload"] = json.loads(request.content)
        captured["auth"] = request.headers.get("authorization")
        captured["url"] = str(request.url)
        return httpx.Response(200, json=[{"result": 1}, {"result": 1}, {"result": 60000}])

    limiter = RateLimiter(_settings(), transport=httpx.MockTransport(handler))
    result = await limiter.check("user_1", "generate", limit=5, window_seconds=60)

    assert captured["url"] == "https://test.upstash.io/pipeline"
    assert captured["auth"] == "Bearer test-token"
    payload = captured["payload"]
    assert payload[0] == ["INCR", "rate:user_1:generate"]
    assert payload[1] == ["EXPIRE", "rate:user_1:generate", 60, "NX"]
    assert payload[2] == ["PTTL", "rate:user_1:generate"]
    assert result.allowed is True
    assert result.remaining == 4
    assert result.reset_at > datetime.now(UTC)


@pytest.mark.asyncio
async def test_production_enforces_even_when_disabled() -> None:
    fake = _FixedWindowUpstash(window_seconds=60)
    limiter = RateLimiter(
        _settings(environment="production", rate_limit_enabled=False),
        transport=httpx.MockTransport(fake.handle),
    )

    first = await limiter.check("user_1", "generate", limit=1, window_seconds=60)
    second = await limiter.check("user_1", "generate", limit=1, window_seconds=60)

    assert first.allowed is True
    assert second.allowed is False


@pytest.mark.asyncio
async def test_redis_down_production_raises_503() -> None:
    def down(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    limiter = RateLimiter(
        _settings(environment="production"),
        transport=httpx.MockTransport(down),
    )

    with pytest.raises(AppError) as exc_info:
        await limiter.check("user_1", "generate", limit=5, window_seconds=60)

    assert exc_info.value.status_code == 503
    assert exc_info.value.error_code == ErrorCode.RATE_LIMITER_UNAVAILABLE


@pytest.mark.asyncio
async def test_redis_http_error_raises_503() -> None:
    limiter = RateLimiter(
        _settings(),
        transport=httpx.MockTransport(lambda _request: httpx.Response(500)),
    )

    with pytest.raises(AppError) as exc_info:
        await limiter.check("user_1", "generate", limit=5, window_seconds=60)

    assert exc_info.value.status_code == 503
    assert exc_info.value.error_code == ErrorCode.RATE_LIMITER_UNAVAILABLE
