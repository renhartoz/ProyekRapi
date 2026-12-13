import math
from unittest.mock import MagicMock, patch

import pytest
from vercel.oidc import VercelOidcTokenError

from app.core.exceptions import AppError, ErrorCode
from app.services.vector_store import (
    DEFAULT_QWEN_EMBEDDING_MODEL,
    QWEN_QUERY_INSTRUCTION,
    VercelGatewayEmbedder,
)

_API_KEY = "test-ai-gateway-key"


def _response_with_vectors(count: int, dimension: int = 4096) -> MagicMock:
    response = MagicMock()
    response.status_code = 200
    response.raise_for_status = MagicMock()
    response.headers = {}
    response.json.return_value = {
        "data": [
            {
                "object": "embedding",
                "index": index,
                "embedding": _one_hot(index, dimension),
            }
            for index in reversed(range(count))
        ]
    }
    return response


def _one_hot(index: int, dimension: int) -> list[float]:
    vector = [0.0] * dimension
    vector[index % dimension] = 1.0
    return vector


def test_vercel_gateway_embedder_truncates_and_normalizes_to_768_dimensions() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)

    with patch(
        "app.services.vector_store.httpx.post",
        return_value=_response_with_vectors(2),
    ) as mock_post:
        vectors = embedder.embed(["first chunk", "second chunk"])

    assert len(vectors) == 2
    assert all(len(vector) == 768 for vector in vectors)
    assert all(math.isclose(sum(value * value for value in vector), 1.0) for vector in vectors)
    assert vectors[0][0] > vectors[1][0]

    payload = mock_post.call_args.kwargs["json"]
    assert payload["model"] == DEFAULT_QWEN_EMBEDDING_MODEL
    assert payload["input"] == ["first chunk", "second chunk"]
    assert mock_post.call_args.kwargs["headers"]["Authorization"] == f"Bearer {_API_KEY}"


def test_vercel_gateway_embedder_prefixes_query_instruction_only_for_queries() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)

    with patch(
        "app.services.vector_store.httpx.post",
        return_value=_response_with_vectors(1),
    ) as mock_post:
        embedder.embed_query("find auth middleware")

    query = mock_post.call_args.kwargs["json"]["input"][0]
    assert query.startswith(QWEN_QUERY_INSTRUCTION)
    assert query.endswith("find auth middleware")


def test_vercel_gateway_embedder_batches_documents() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)

    def fake_post(_url: str, **kwargs: object) -> MagicMock:
        payload = kwargs["json"]
        assert isinstance(payload, dict)
        inputs = payload["input"]
        assert isinstance(inputs, list)
        return _response_with_vectors(len(inputs))

    with patch("app.services.vector_store.httpx.post", side_effect=fake_post) as mock_post:
        vectors = embedder.embed([f"chunk {index}" for index in range(45)])

    assert len(vectors) == 45
    assert [len(call.kwargs["json"]["input"]) for call in mock_post.call_args_list] == [20, 20, 5]


def test_vercel_gateway_embedder_retries_rate_limits() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)
    rate_limited = MagicMock()
    rate_limited.status_code = 429
    rate_limited.headers = {"retry-after": "1"}

    with (
        patch(
            "app.services.vector_store.httpx.post",
            side_effect=[rate_limited, _response_with_vectors(1)],
        ) as mock_post,
        patch("app.services.vector_store.time.sleep") as mock_sleep,
    ):
        vectors = embedder.embed(["chunk"])

    assert len(vectors) == 1
    assert mock_post.call_count == 2
    mock_sleep.assert_called_once_with(1.0)


def test_vercel_gateway_embedder_retries_server_errors() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)
    server_error = MagicMock()
    server_error.status_code = 503
    server_error.headers = {}

    with (
        patch(
            "app.services.vector_store.httpx.post",
            side_effect=[server_error, _response_with_vectors(1)],
        ) as mock_post,
        patch("app.services.vector_store.time.sleep") as mock_sleep,
    ):
        vectors = embedder.embed(["chunk"])

    assert len(vectors) == 1
    assert mock_post.call_count == 2
    mock_sleep.assert_called_once()


def test_vercel_gateway_embedder_requires_credentials() -> None:
    embedder = VercelGatewayEmbedder(api_key="")

    with (
        patch(
            "app.services.vector_store.get_vercel_oidc_token",
            side_effect=VercelOidcTokenError("missing OIDC"),
        ),
        pytest.raises(AppError) as exc_info,
    ):
        embedder.embed(["chunk"])

    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert "AI Gateway" in exc_info.value.message


def test_vercel_gateway_embedder_rejects_vectors_shorter_than_schema_dimension() -> None:
    embedder = VercelGatewayEmbedder(api_key=_API_KEY)

    with (
        patch(
            "app.services.vector_store.httpx.post",
            return_value=_response_with_vectors(1, dimension=512),
        ),
        pytest.raises(AppError) as exc_info,
    ):
        embedder.embed(["chunk"])

    assert exc_info.value.status_code == 500
    assert "dimension" in exc_info.value.message.lower()
