from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.services.rag import RAGEngine, _GeminiEmbeddingFunction


def test_gemini_embedding_retries_429_with_retry_delay(monkeypatch: pytest.MonkeyPatch) -> None:
    url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents"
    responses = [
        httpx.Response(
            429,
            request=httpx.Request("POST", url),
            json={
                "error": {
                    "details": [
                        {
                            "@type": "type.googleapis.com/google.rpc.RetryInfo",
                            "retryDelay": "2s",
                        }
                    ]
                }
            },
        ),
        httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"embeddings": [{"values": [0.1, 0.2]}]},
        ),
    ]
    sleeps: list[float] = []

    def fake_post(_url: str, **_kwargs: object) -> httpx.Response:
        return responses.pop(0)

    monkeypatch.setattr("app.services.rag.httpx.post", fake_post)
    monkeypatch.setattr("app.services.rag.time.sleep", lambda seconds: sleeps.append(seconds))

    embed_fn = _GeminiEmbeddingFunction(api_key="secret-gemini-key")
    vectors = embed_fn(["hello"])

    assert [list(vector) for vector in vectors] == [[0.1, 0.2]]
    assert sleeps == [2.0]
    assert responses == []


def test_chunk_text_splits_around_3000_chars_with_overlap(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, chroma_dir=str(tmp_path / "chroma"))
    engine = RAGEngine(settings=settings)
    long_code = "\n".join(f"def function_{i}(): return {i} * 2" for i in range(400))
    chunks = engine.chunk_text(long_code)
    assert len(chunks) >= 3
    assert all(len(chunk) <= 3000 for chunk in chunks)
    assert chunks[0][-100:] in chunks[1]


def test_index_query_isolation_and_cleanup_with_local_onnx(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        chroma_dir=str(tmp_path / "chroma"),
        embedding_provider="chroma_onnx",
    )
    engine = RAGEngine(settings=settings)

    indexed = engine.index_project(
        job_id="job_alpha",
        safe_files={
            "app/auth.py": (
                "def verify_jwt_token(token: str) -> bool: return token.startswith('valid_')"
            ),
            "app/billing.py": (
                "def calculate_invoice_total(items: list[float]) -> float: return sum(items)"
            ),
        },
        repo_summary="FastAPI SaaS backend with JWT auth and billing engine.",
        business_context="Helps SMEs automate monthly invoicing securely.",
    )
    assert indexed >= 4

    engine.index_project(
        job_id="job_beta",
        safe_files={"app/weather.py": "def forecast_rainfall() -> str: return 'sunny'"},
        repo_summary="Weather radar service.",
        business_context="Rainfall alerts for farmers.",
    )

    hits = engine.query(
        "job_alpha",
        "JWT authentication token verification",
        top_k=2,
        kinds=["code"],
    )
    assert len(hits) >= 1
    assert hits[0].source == "app/auth.py"
    assert all(hit.source != "app/weather.py" for hit in hits)

    engine.cleanup_collection("job_alpha")
    engine.cleanup_collection("job_beta")
    assert engine.query("job_alpha", "JWT", top_k=2) == []


def test_cleanup_missing_collection_is_noop_and_blank_chunks_skipped(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        chroma_dir=str(tmp_path / "chroma"),
        embedding_provider="chroma_onnx",
    )
    engine = RAGEngine(settings=settings)

    engine.cleanup_collection("nonexistent_job")
    assert engine.query("nonexistent_job", "anything") == []

    indexed = engine.index_project(
        job_id="job_empty",
        safe_files={"empty.py": "   \n\t  "},
        repo_summary="   ",
        business_context="",
    )
    assert indexed == 0
    assert engine.query("job_empty", "anything") == []


def test_gemini_provider_requires_api_key(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        chroma_dir=str(tmp_path / "chroma"),
        embedding_provider="gemini",
        gemini_api_key="",
    )
    with pytest.raises(AppError) as exc_info:
        RAGEngine(settings=settings)

    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


def test_gemini_provider_indexes_and_queries_via_batch_embed(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        chroma_dir=str(tmp_path / "chroma"),
        embedding_provider="gemini",
        gemini_api_key="test-gemini-key",
    )

    def fake_post(url: str, **kwargs: object) -> MagicMock:
        payload = kwargs["json"]
        assert isinstance(payload, dict)
        requests_list = payload["requests"]
        assert isinstance(requests_list, list)
        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json.return_value = {
            "embeddings": [{"values": [0.1, 0.2, 0.3, 0.4]} for _ in requests_list]
        }
        return response

    with patch("app.services.rag.httpx.post", side_effect=fake_post) as mock_post:
        engine = RAGEngine(settings=settings)
        indexed = engine.index_project(
            job_id="job_gemini",
            safe_files={"main.py": "print_ok = True"},
            repo_summary="Minimal app.",
            business_context="Testing gemini embeddings.",
        )
        assert indexed == 3
        hits = engine.query("job_gemini", "Minimal app", top_k=2, kinds=["metadata", "context"])
        assert len(hits) == 2
        assert {hit.kind for hit in hits}.issubset({"metadata", "context"})
        assert mock_post.call_count >= 2


def test_gemini_provider_sanitizes_http_error_message(
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    settings = Settings(
        _env_file=None,
        chroma_dir=str(tmp_path / "chroma"),
        embedding_provider="gemini",
        gemini_api_key="test-gemini-key",
    )
    request = httpx.Request(
        "POST",
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents",
    )

    with patch(
        "app.services.rag.httpx.post",
        side_effect=httpx.ConnectError("upstream internal trace leaked", request=request),
    ):
        engine = RAGEngine(settings=settings)
        with pytest.raises(AppError) as exc_info:
            engine.index_project(
                job_id="job_gemini_err",
                safe_files={"main.py": "print_ok = True"},
                repo_summary="Minimal app.",
                business_context="Testing gemini error.",
            )

    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert exc_info.value.message == "Embedding provider request failed."
    assert "upstream internal trace leaked" not in exc_info.value.message
    assert "Embedding provider request failed" in caplog.text


def test_ephemeral_chroma_mode_does_not_create_chroma_dir(tmp_path: Path) -> None:
    missing_dir = tmp_path / "must_not_be_created"
    settings = Settings(
        _env_file=None,
        chroma_mode="ephemeral",
        chroma_dir=str(missing_dir),
        embedding_provider="gemini",
        gemini_api_key="test-gemini-key",
    )

    def fake_post(url: str, **kwargs: object) -> MagicMock:
        assert url.endswith("/models/gemini-embedding-001:batchEmbedContents")
        payload = kwargs["json"]
        assert isinstance(payload, dict)
        requests_list = payload["requests"]
        assert isinstance(requests_list, list)
        assert requests_list[0]["model"] == "models/gemini-embedding-001"
        assert requests_list[0]["output_dimensionality"] == 768
        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json.return_value = {
            "embeddings": [{"values": [0.2, 0.3, 0.4, 0.5]} for _ in requests_list]
        }
        return response

    with patch("app.services.rag.httpx.post", side_effect=fake_post):
        engine = RAGEngine(settings=settings)
        assert not missing_dir.exists()
        count = engine.index_project(
            job_id="job_ephemeral",
            safe_files={"app/main.py": "def health(): return {'status': 'ok'}"},
            repo_summary="FastAPI backend.",
            business_context="Cloud deployment.",
        )
        assert count >= 3
        hits = engine.query("job_ephemeral", "health endpoint", top_k=2)
        assert len(hits) >= 1
        engine.cleanup_collection("job_ephemeral")


def test_custom_gemini_embedding_model_override_and_safe_config(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        chroma_mode="ephemeral",
        chroma_dir=str(tmp_path / "unused"),
        embedding_provider="gemini",
        gemini_api_key="secret-gemini-key",
        gemini_embedding_model="gemini-embedding-exp-03-07",
    )

    def fake_post(url: str, **kwargs: object) -> MagicMock:
        assert url == (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            "gemini-embedding-exp-03-07:batchEmbedContents"
        )
        payload = kwargs["json"]
        assert isinstance(payload, dict)
        requests_list = payload["requests"]
        assert isinstance(requests_list, list)
        assert requests_list[0]["model"] == "models/gemini-embedding-exp-03-07"
        assert requests_list[0]["output_dimensionality"] == 768
        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json.return_value = {
            "embeddings": [{"values": [0.1, 0.2, 0.3, 0.4]} for _ in requests_list]
        }
        return response

    with patch("app.services.rag.httpx.post", side_effect=fake_post):
        engine = RAGEngine(settings=settings)
        count = engine.index_project(
            job_id="job_custom_model",
            safe_files={"app.py": "x = 1"},
            repo_summary="Summary.",
            business_context="Context.",
        )
        assert count == 3
        engine.cleanup_collection("job_custom_model")

    embed_fn = _GeminiEmbeddingFunction(api_key="secret-gemini-key", model="custom-model")
    config = embed_fn.get_config()
    assert config == {"model": "custom-model"}
    assert "api_key" not in config
    rebuilt = _GeminiEmbeddingFunction.build_from_config(config)
    assert rebuilt.get_config() == {"model": "custom-model"}
