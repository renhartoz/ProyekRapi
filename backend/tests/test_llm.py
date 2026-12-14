import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from groq import APIConnectionError, APIStatusError, RateLimitError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import AutonomyMode, TemplateType
from app.services.artifacts import count_gfm_tables
from app.services.llm import LLMOrchestrator, apply_hybrid_guardrails, extract_json_object
from app.services.rag import RetrievedChunk


def test_extract_json_handles_think_tags_and_fences() -> None:
    raw = (
        "<think>\nLet me analyze the repository carefully.\n</think>\n"
        "```json\n"
        '{"sections": [{"section_id": "sec_1", "content": "Ringkasan"}]}\n'
        "```"
    )
    parsed = extract_json_object(raw)
    assert parsed["sections"][0]["section_id"] == "sec_1"


def test_hybrid_guardrails_normalizes_escaped_newlines_and_tables() -> None:
    sections, _, _ = apply_hybrid_guardrails(
        [
            {
                "section_id": "sec_1",
                "title": "Tabel",
                "content": "| Dampak | Indikator |\\n| --- | --- |\\n| Risiko | Turun |",
                "confidence_score": 95.0,
            }
        ],
        language="Indonesian",
    )

    assert "\\n" not in sections[0].content
    assert count_gfm_tables(sections[0].content) == 1


def test_extract_json_handles_prose_and_rejects_malformed() -> None:
    raw = (
        '<think>Ignore {"fake": true}</think>'
        "Berikut adalah hasil JSON yang diminta:\n"
        '{"sections": [{"section_id": "sec_2", "content": "```python\\nx = 1\\n```"}]}\n'
        "Semoga membantu!"
    )
    parsed = extract_json_object(raw)
    assert parsed["sections"][0]["section_id"] == "sec_2"

    for bad_input in ("no json at all", "[1, 2, 3]", '{"broken": '):
        with pytest.raises(AppError) as exc_info:
            extract_json_object(bad_input)
        assert exc_info.value.status_code == 500
        assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


def test_hybrid_guardrails_boundaries_and_aggregate_mode() -> None:
    sections, overall, mode = apply_hybrid_guardrails(
        [
            {
                "section_id": "sec_1",
                "title": "A",
                "content": "x",
                "confidence_score": 90.1,
                "review_note": "ignored",
            },
            {
                "section_id": "sec_2",
                "title": "B",
                "content": "y",
                "confidence_score": 90.0,
                "review_note": "",
            },
            {
                "section_id": "sec_3",
                "title": "C",
                "content": "z",
                "confidence_score": 70.0,
                "review_note": "Verify",
            },
            {
                "section_id": "sec_4",
                "title": "D",
                "content": "w",
                "confidence_score": 69.9,
                "review_note": None,
            },
        ],
        language="English",
    )
    assert sections[0].mode == AutonomyMode.AUTOMATE
    assert sections[0].review_note is None
    assert sections[1].mode == AutonomyMode.AUGMENT
    assert sections[1].review_note is not None
    assert sections[2].mode == AutonomyMode.AUGMENT
    assert sections[2].review_note == "Verify"
    assert sections[3].mode == AutonomyMode.NEEDS_INPUT
    assert sections[3].review_note is not None
    assert overall == 80.0
    assert mode == AutonomyMode.NEEDS_INPUT

    all_high, overall_high, mode_high = apply_hybrid_guardrails(
        [
            {
                "section_id": "sec_1",
                "title": "A",
                "content": "x",
                "confidence_score": 95.0,
                "review_note": None,
            },
            {
                "section_id": "sec_2",
                "title": "B",
                "content": "y",
                "confidence_score": 93.0,
                "review_note": None,
            },
        ],
        language="Indonesian",
    )
    assert overall_high == 94.0
    assert mode_high == AutonomyMode.AUTOMATE
    assert all(s.mode == AutonomyMode.AUTOMATE for s in all_high)


def test_hybrid_guardrails_clamps_scores_and_handles_empty() -> None:
    empty_sections, empty_overall, empty_mode = apply_hybrid_guardrails([], language="Indonesian")
    assert empty_sections == []
    assert empty_overall == 0.0
    assert empty_mode == AutonomyMode.NEEDS_INPUT

    sections, overall, mode = apply_hybrid_guardrails(
        [
            {
                "section_id": "sec_1",
                "title": "Bab 1",
                "content": "x",
                "confidence_score": 145.67,
                "review_note": "should be cleared",
            },
            {
                "section_id": "sec_2",
                "title": "Bab 2",
                "content": "y",
                "confidence_score": -12.4,
                "review_note": "",
            },
            {
                "section_id": "sec_3",
                "title": "Bab 3",
                "content": "z",
                "confidence_score": True,
                "review_note": None,
            },
        ],
        language="Indonesian",
    )
    assert sections[0].confidence_score == 100.0
    assert sections[0].mode == AutonomyMode.AUTOMATE
    assert sections[0].review_note is None
    assert sections[1].confidence_score == 0.0
    assert sections[1].mode == AutonomyMode.NEEDS_INPUT
    assert sections[1].review_note is not None
    assert sections[2].confidence_score == 0.0
    assert sections[2].mode == AutonomyMode.NEEDS_INPUT
    assert overall == 33.3
    assert mode == AutonomyMode.NEEDS_INPUT


@pytest.mark.asyncio
async def test_orchestrator_dual_output_and_fallback_model() -> None:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    bad_resp = httpx.Response(503, request=req)
    called_models: list[str] = []

    async def fake_create(**kwargs: object) -> object:
        model = str(kwargs["model"])
        called_models.append(model)
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        user_msg = str(messages[-1]["content"])
        if model == "qwen/qwen3.8-27b" and len(called_models) == 1:
            raise APIStatusError("unavailable", response=bad_resp, body=None)
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content="# ProyekRapi\n\n## Stack\n- FastAPI")
                    )
                ]
            )
        if "confidence_score" in user_msg:
            scores = {
                "evaluations": [
                    {
                        "section_id": f"sec_{i}",
                        "confidence_score": 92.0 if i == 1 else 84.0,
                        "review_note": None if i == 1 else "Cek detail.",
                    }
                    for i in range(1, 6)
                ]
            }
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(scores)))]
            )
        draft = {
            "sections": [
                {"section_id": f"sec_{i}", "content": f"Draft content for section {i}."}
                for i in range(1, 6)
            ]
        }
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content=f"<think>ok</think>{json.dumps(draft)}")
                )
            ]
        )

    mock_client = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=AsyncMock(side_effect=fake_create)))
    )
    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    outputs, overall, mode = await orchestrator.generate_outputs(
        template_type=TemplateType.NASA_SPACE_APPS,
        repo_summary="FastAPI project",
        business_context="Orbital debris tracker",
        readme_chunks=[RetrievedChunk("app/main.py", "code", "app = FastAPI()", 0.1)],
        section_chunks={"sec_1": [RetrievedChunk("app/main.py", "code", "app = FastAPI()", 0.1)]},
    )
    assert "# ProyekRapi" in outputs.technical_readme
    assert len(outputs.business_sections) == 5
    assert outputs.business_sections[0].title == "1. Project Summary & Challenge Addressed"
    assert outputs.business_sections[0].mode == AutonomyMode.AUTOMATE
    assert outputs.business_sections[1].mode == AutonomyMode.AUGMENT
    assert mode == AutonomyMode.AUGMENT
    assert "openai/gpt-oss-120b" in called_models
    assert "openai/gpt-oss-20b" in called_models


@pytest.mark.asyncio
async def test_orchestrator_strips_think_tags_and_pins_indonesian_template() -> None:
    captured_prompts: list[tuple[str, str, dict[str, object]]] = []

    async def fake_create(**kwargs: object) -> object:
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        sys_msg = str(messages[0]["content"])
        user_msg = str(messages[-1]["content"])
        captured_prompts.append((sys_msg, user_msg, dict(kwargs)))
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content="<think>\nDrafting technical doc\n</think>\n# ProyekRapi"
                        )
                    )
                ]
            )
        if "confidence_score" in user_msg:
            assert "evaluations" in user_msg
            assert "section_id" in user_msg
            assert "review_note" in user_msg
            assert "Indonesian" in user_msg
            assert kwargs.get("response_format") == {"type": "json_object"}
            scores = {
                "evaluations": [
                    {"section_id": "sec_1", "confidence_score": 95.0, "review_note": None},
                    {"section_id": "sec_6", "confidence_score": 99.0, "review_note": None},
                ]
            }
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(scores)))]
            )
        assert "Indonesian" in user_msg
        assert "README.md" not in user_msg
        assert "confidence_score" not in user_msg
        draft = {
            "sections": [
                {"section_id": "sec_2", "title": "Renamed!", "content": "Latar belakang."},
                {"section_id": "sec_1", "title": "Wrong!", "content": "Ringkasan eksekutif."},
                {"section_id": "sec_99", "title": "Extra", "content": "Ignored"},
            ]
        }
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(draft)))]
        )

    mock_client = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=AsyncMock(side_effect=fake_create)))
    )
    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    outputs, _, mode = await orchestrator.generate_outputs(
        template_type=TemplateType.GEMASTIK,
        repo_summary="FastAPI + Next.js",
        business_context="Otomasi dokumentasi proyek",
        readme_chunks=[],
        section_chunks={},
    )
    assert len(captured_prompts) == 3
    assert outputs.technical_readme == "# ProyekRapi"
    assert "<think>" not in outputs.technical_readme
    assert [s.section_id for s in outputs.business_sections] == [
        "sec_1",
        "sec_2",
        "sec_3",
        "sec_4",
        "sec_5",
        "sec_6",
    ]
    assert outputs.business_sections[0].title == "Bab 1: Judul & Ringkasan Eksekutif"
    assert outputs.business_sections[0].content == "Ringkasan eksekutif."
    assert outputs.business_sections[0].mode == AutonomyMode.AUTOMATE
    assert outputs.business_sections[1].title == "Bab 2: Latar Belakang & Rumusan Masalah"
    assert outputs.business_sections[5].content == ""
    assert outputs.business_sections[5].mode == AutonomyMode.NEEDS_INPUT
    assert outputs.business_sections[5].confidence_score == 0.0
    assert mode == AutonomyMode.NEEDS_INPUT


@pytest.mark.asyncio
async def test_orchestrator_maps_groq_rate_limit() -> None:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    resp = httpx.Response(429, request=req)
    mock_client = SimpleNamespace(
        chat=SimpleNamespace(
            completions=SimpleNamespace(
                create=AsyncMock(side_effect=RateLimitError("429", response=resp, body=None))
            )
        )
    )
    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    with pytest.raises(AppError) as exc_info:
        await orchestrator.generate_outputs(
            template_type=TemplateType.GEMASTIK,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert exc_info.value.status_code == 429
    assert exc_info.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_orchestrator_cancels_sibling_on_rate_limit_and_handles_fallback_failure() -> None:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    rate_resp = httpx.Response(429, request=req)
    sibling_cancelled = False

    async def rate_limited_create(**kwargs: object) -> object:
        nonlocal sibling_cancelled
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        user_msg = str(messages[-1]["content"])
        if "README.md" in user_msg:
            raise RateLimitError("429", response=rate_resp, body=None)
        try:
            await asyncio.sleep(5)
        except asyncio.CancelledError:
            sibling_cancelled = True
            raise
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="{}"))])

    mock_client = SimpleNamespace(
        chat=SimpleNamespace(
            completions=SimpleNamespace(create=AsyncMock(side_effect=rate_limited_create))
        )
    )
    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )
    with pytest.raises(AppError) as exc_info:
        await orchestrator.generate_outputs(
            template_type=TemplateType.NASA_SPACE_APPS,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert exc_info.value.status_code == 429
    assert exc_info.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED
    assert sibling_cancelled

    err_resp = httpx.Response(502, request=req)

    async def failing_fallback(**kwargs: object) -> object:
        model = str(kwargs["model"])
        if model == "qwen/qwen3.8-27b":
            raise APIConnectionError(message="secret-upstream-host", request=req)
        raise APIStatusError("secret-internal-trace", response=err_resp, body=None)

    failing_client = SimpleNamespace(
        chat=SimpleNamespace(
            completions=SimpleNamespace(create=AsyncMock(side_effect=failing_fallback))
        )
    )
    failing_orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=failing_client,
    )
    with pytest.raises(AppError) as fallback_exc:
        await failing_orchestrator.generate_outputs(
            template_type=TemplateType.NASA_SPACE_APPS,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert fallback_exc.value.status_code == 500
    assert fallback_exc.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert "secret-upstream-host" not in fallback_exc.value.message
    assert "secret-internal-trace" not in fallback_exc.value.message

    async def rate_limit_on_fallback(**kwargs: object) -> object:
        model = str(kwargs["model"])
        if model == "qwen/qwen3.8-27b":
            raise APIStatusError("unavailable", response=err_resp, body=None)
        raise RateLimitError("429 on fallback", response=rate_resp, body=None)

    rate_fallback_orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock(side_effect=rate_limit_on_fallback))
            )
        ),
    )
    with pytest.raises(AppError) as rate_fallback_exc:
        await rate_fallback_orchestrator.generate_outputs(
            template_type=TemplateType.NASA_SPACE_APPS,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert rate_fallback_exc.value.status_code == 429
    assert rate_fallback_exc.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_orchestrator_rejects_empty_readme_after_think_stripping() -> None:
    async def empty_readme_create(**kwargs: object) -> object:
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        user_msg = str(messages[-1]["content"])
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(message=SimpleNamespace(content="<think>only thinking</think>"))
                ]
            )
        draft = {
            "sections": [{"section_id": f"sec_{i}", "content": f"Content {i}"} for i in range(1, 6)]
        }
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(draft)))]
        )

    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock(side_effect=empty_readme_create))
            )
        ),
    )
    with pytest.raises(AppError) as exc_info:
        await orchestrator.generate_outputs(
            template_type=TemplateType.NASA_SPACE_APPS,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


@pytest.mark.asyncio
async def test_orchestrator_fails_fast_when_groq_api_key_missing() -> None:
    orchestrator = LLMOrchestrator(settings=Settings(_env_file=None, groq_api_key=""))
    with pytest.raises(AppError) as exc_info:
        await orchestrator.generate_outputs(
            template_type=TemplateType.GEMASTIK,
            repo_summary="summary",
            business_context="context",
            readme_chunks=[],
            section_chunks={},
        )
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


@pytest.mark.asyncio
async def test_orchestrator_deduplicates_and_bounds_prompt_size_for_groq_limits() -> None:
    prompt_lengths: list[int] = []

    async def capture_create(**kwargs: object) -> object:
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        total_chars = sum(len(str(msg.get("content", ""))) for msg in messages)
        prompt_lengths.append(total_chars)
        user_msg = str(messages[-1]["content"])
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="# Bounded README"))]
            )
        if "confidence_score" in user_msg:
            scores = {
                "evaluations": [
                    {"section_id": f"sec_{i}", "confidence_score": 92.0, "review_note": None}
                    for i in range(1, 6)
                ]
            }
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(scores)))]
            )
        draft = {
            "sections": [
                {"section_id": f"sec_{i}", "content": f"Grounded chapter {i}."} for i in range(1, 6)
            ]
        }
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(draft)))]
        )

    huge_chunks = [
        RetrievedChunk(f"src/module_{i}.py", "code", f"def fn_{i}():\n" + ("x" * 2900), 0.1 * i)
        for i in range(12)
    ]
    section_chunks = {f"sec_{s}": huge_chunks[:6] for s in range(1, 6)}

    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock(side_effect=capture_create))
            )
        ),
    )
    outputs, overall, mode = await orchestrator.generate_outputs(
        template_type=TemplateType.NASA_SPACE_APPS,
        repo_summary="Repo summary " + ("s" * 4000),
        business_context="Business context " + ("b" * 4000),
        readme_chunks=huge_chunks,
        section_chunks=section_chunks,
    )
    assert outputs.technical_readme == "# Bounded README"
    assert overall == 92.0
    assert mode == AutonomyMode.AUTOMATE
    assert len(prompt_lengths) == 3
    assert all(length <= 14_000 for length in prompt_lengths)


@pytest.mark.asyncio
async def test_orchestrator_fails_over_to_fallback_on_primary_rate_limit() -> None:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    rate_resp = httpx.Response(429, request=req)
    called_models: list[str] = []

    async def rate_limit_primary_once(**kwargs: object) -> object:
        model = str(kwargs["model"])
        called_models.append(model)
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        user_msg = str(messages[-1]["content"])
        if model == "qwen/qwen3.8-27b" and "README.md" in user_msg:
            raise RateLimitError("primary tpm reached", response=rate_resp, body=None)
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="# Fallback README"))]
            )
        if "confidence_score" in user_msg:
            scores = {
                "evaluations": [
                    {"section_id": f"sec_{i}", "confidence_score": 91.0, "review_note": None}
                    for i in range(1, 6)
                ]
            }
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(scores)))]
            )
        draft = {
            "sections": [
                {"section_id": f"sec_{i}", "content": f"Chapter {i} body."} for i in range(1, 6)
            ]
        }
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(draft)))]
        )

    orchestrator = LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock(side_effect=rate_limit_primary_once))
            )
        ),
    )
    outputs, overall, mode = await orchestrator.generate_outputs(
        template_type=TemplateType.NASA_SPACE_APPS,
        repo_summary="FastAPI CLI",
        business_context="CLI tool",
        readme_chunks=[],
        section_chunks={},
    )
    assert outputs.technical_readme == "# Fallback README"
    assert overall == 91.0
    assert mode == AutonomyMode.AUTOMATE
    assert "openai/gpt-oss-120b" in called_models


def _audit_orchestrator(payload: str) -> LLMOrchestrator:
    async def fake_create(**kwargs: object) -> object:
        del kwargs
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=payload))])

    mock_client = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=AsyncMock(side_effect=fake_create)))
    )
    return LLMOrchestrator(
        settings=Settings(_env_file=None, groq_api_key="gsk_test"),
        client=mock_client,
    )


@pytest.mark.asyncio
async def test_audit_sections_returns_score_and_note() -> None:
    from app.core.template_specs import get_template_spec

    spec = get_template_spec(TemplateType.GEMASTIK)
    payload = json.dumps(
        {
            "evaluations": [
                {"section_id": "sec_1", "confidence_score": 88.5, "review_note": "Baik."},
                {"section_id": "sec_5", "confidence_score": 62.0, "review_note": "Tabel kurang."},
            ]
        }
    )
    result = await _audit_orchestrator(payload).audit_sections(
        spec=spec,
        facts_markdown="## Facts",
        business_context="Konteks",
        metrics_markdown="## Metrics",
        drafts={"sec_1": "Isi satu.", "sec_5": "Isi lima."},
        deterministic={
            "sec_5": [{"code": "MISSING_TABLE", "severity": "error", "message": "Hilang"}]
        },
    )

    assert result["sec_1"] == (88.5, "Baik.")
    assert result["sec_5"] == (62.0, "Tabel kurang.")


@pytest.mark.asyncio
async def test_audit_sections_rejects_missing_evaluation() -> None:
    from app.core.template_specs import get_template_spec

    spec = get_template_spec(TemplateType.GEMASTIK)
    payload = json.dumps(
        {"evaluations": [{"section_id": "sec_1", "confidence_score": 88.0, "review_note": ""}]}
    )

    with pytest.raises(AppError) as exc_info:
        await _audit_orchestrator(payload).audit_sections(
            spec=spec,
            facts_markdown="",
            business_context="",
            metrics_markdown="",
            drafts={"sec_1": "Isi satu.", "sec_5": "Isi lima."},
            deterministic={},
        )

    assert exc_info.value.status_code == 502
    assert exc_info.value.error_code == ErrorCode.AUDIT_UNAVAILABLE


@pytest.mark.asyncio
async def test_audit_sections_rejects_invalid_score() -> None:
    from app.core.template_specs import get_template_spec

    spec = get_template_spec(TemplateType.GEMASTIK)
    payload = json.dumps(
        {"evaluations": [{"section_id": "sec_1", "confidence_score": 120, "review_note": ""}]}
    )

    with pytest.raises(AppError) as exc_info:
        await _audit_orchestrator(payload).audit_sections(
            spec=spec,
            facts_markdown="",
            business_context="",
            metrics_markdown="",
            drafts={"sec_1": "Isi satu."},
            deterministic={},
        )

    assert exc_info.value.error_code == ErrorCode.AUDIT_UNAVAILABLE


@pytest.mark.asyncio
async def test_audit_sections_maps_provider_failure_to_502(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.template_specs import get_template_spec

    orchestrator = _audit_orchestrator("{}")

    async def fail(**kwargs: object) -> str:
        del kwargs
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "provider failed")

    monkeypatch.setattr(orchestrator, "_complete", fail)
    spec = get_template_spec(TemplateType.GEMASTIK)

    with pytest.raises(AppError) as exc_info:
        await orchestrator.audit_sections(
            spec=spec,
            facts_markdown="",
            business_context="",
            metrics_markdown="",
            drafts={"sec_1": "Isi."},
            deterministic={},
        )

    assert exc_info.value.status_code == 502
    assert exc_info.value.error_code == ErrorCode.AUDIT_UNAVAILABLE


@pytest.mark.asyncio
async def test_rewrite_section_cleans_markdown_and_rejects_empty_output() -> None:
    orchestrator = _audit_orchestrator("```markdown\n# Judul\n\nIsi yang runtut.\n```")
    content = await orchestrator.rewrite_section(
        section_title="Bab 1",
        guidance="Ringkas.",
        draft="Isi lama.",
        context="Referensi.",
        facts_markdown="",
        metrics_markdown="",
        review_note="",
        language="Indonesian",
    )
    assert content == "# Judul\n\nIsi yang runtut."

    empty = _audit_orchestrator("   ")
    with pytest.raises(AppError) as exc_info:
        await empty.rewrite_section(
            section_title="Bab 1",
            guidance="",
            draft="Isi.",
            context="",
            facts_markdown="",
            metrics_markdown="",
            review_note="",
            language="Indonesian",
        )
    assert exc_info.value.status_code == 502
    assert exc_info.value.error_code == ErrorCode.REWRITE_UNAVAILABLE


@pytest.mark.asyncio
async def test_business_generation_returns_work_title() -> None:
    from app.core.template_specs import get_template_spec

    payload = json.dumps(
        {
            "work_title": "KupasKontrak: MCP AI Audit Hukum untuk Pekerja Informal",
            "sections": [{"section_id": "sec_1", "content": "Isi bab satu."}],
        }
    )
    orchestrator = _audit_orchestrator(payload)
    spec = get_template_spec(TemplateType.GEMASTIK)

    title, sections = await orchestrator._generate_business_sections(
        spec=spec,
        repo_summary="repo",
        business_context="konteks",
        section_chunks={},
    )

    assert title == "KupasKontrak: MCP AI Audit Hukum untuk Pekerja Informal"
    assert sections["sec_1"] == "Isi bab satu."
