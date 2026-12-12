from pathlib import Path

import pytest

from app.core.template_specs import TEMPLATE_SPECS
from app.mcp_server.github_api import RepoTreePayload
from app.schemas.artifacts import ArtifactRequirement
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ImpactMetric, ProjectMetrics
from app.schemas.project import AutonomyMode, BusinessSectionOutput, TemplateType
from app.services.artifacts import apply_section_validation
from app.services.fact_pack import build_repo_facts, facts_to_markdown
from app.services.llm import _build_business_messages

SAMPLE_REPO = Path(__file__).parent / "fixtures/repos/sample"


def _sample_files() -> dict[str, str]:
    return {
        path.relative_to(SAMPLE_REPO).as_posix(): path.read_text(encoding="utf-8")
        for path in SAMPLE_REPO.rglob("*")
        if path.is_file() and "__pycache__" not in path.parts and path.suffix != ".pyc"
    }


def _tree(paths: list[str]) -> RepoTreePayload:
    return RepoTreePayload(
        owner="acme",
        repo="sample",
        default_branch="main",
        description="Sample SaaS",
        language="Python",
        topics=["saas"],
        files=[{"path": path, "type": "blob", "size": 10} for path in paths],
    )


def _sample_facts() -> RepoFacts:
    files = _sample_files()
    return build_repo_facts(_tree(sorted(files)), [], files, [])


def _section(content: str, mode: AutonomyMode = AutonomyMode.AUTOMATE) -> BusinessSectionOutput:
    return BusinessSectionOutput(
        section_id="sec_eval",
        title="Eval Section",
        content=content,
        confidence_score=95.0,
        mode=mode,
        review_note=None,
    )


def _artifact_content(requirements: tuple[ArtifactRequirement, ...]) -> str:
    blocks: list[str] = []
    tables = 0
    diagrams = 0
    for requirement in requirements:
        if requirement.kind == "table":
            tables += 1
            blocks.append(
                f"| Kolom {tables} | Nilai |\n| --- | --- |\n| Modul {tables} | Terverifikasi |"
            )
        else:
            diagrams += 1
            blocks.append(
                f"```mermaid\nflowchart LR\n  Client{diagrams} --> API{diagrams}\n```"
            )
    return "\n\n".join(blocks)


def test_sample_repo_facts_are_deterministic() -> None:
    facts = _sample_facts()

    assert facts.repo == "acme/sample"
    assert {"FastAPI", "Uvicorn", "SQLAlchemy"} <= set(facts.tech_stack)
    assert {"React", "Vite"} <= set(facts.tech_stack)
    assert {(endpoint.method, endpoint.path) for endpoint in facts.endpoints} == {
        ("GET", "/health"),
        ("POST", "/projects"),
    }
    assert {"Docker", "GitHub Actions"} <= set(facts.deployment)
    assert facts.tests.files == 1
    first = facts_to_markdown(_sample_facts())
    second = facts_to_markdown(_sample_facts())
    assert first == second
    assert "Tech stack: FastAPI" in first


@pytest.mark.parametrize("template_type", list(TemplateType))
def test_each_template_accepts_valid_required_artifacts(template_type: TemplateType) -> None:
    spec = TEMPLATE_SPECS[template_type]
    facts = _sample_facts()
    required_sections = [section for section in spec.sections if section.required_artifacts]

    assert required_sections

    for section_spec in required_sections:
        content = _artifact_content(section_spec.required_artifacts)
        validated = apply_section_validation(
            _section(content),
            section_spec.required_artifacts,
            facts,
            None,
            spec.language,
        )

        assert validated.mode == AutonomyMode.AUTOMATE
        assert validated.review_note is None
        assert validated.content == content


@pytest.mark.parametrize("template_type", list(TemplateType))
def test_each_template_downgrades_missing_artifacts(template_type: TemplateType) -> None:
    spec = TEMPLATE_SPECS[template_type]
    facts = _sample_facts()
    required_sections = [section for section in spec.sections if section.required_artifacts]

    assert required_sections

    for section_spec in required_sections:
        content = "Ringkasan naratif tanpa tabel atau diagram."
        validated = apply_section_validation(
            _section(content),
            section_spec.required_artifacts,
            facts,
            None,
            spec.language,
        )

        assert validated.mode == AutonomyMode.AUGMENT
        assert validated.review_note
        assert validated.content == content


def test_unsupported_metric_downgrades_and_supported_metric_passes() -> None:
    spec = TEMPLATE_SPECS[TemplateType.GEMASTIK]
    section_spec = next(section for section in spec.sections if section.section_id == "sec_5")
    facts = _sample_facts()
    content = (
        f"{_artifact_content(section_spec.required_artifacts)}\n\n"
        "Peningkatan 40% pada tahun pertama."
    )

    unsupported = apply_section_validation(
        _section(content),
        section_spec.required_artifacts,
        facts,
        None,
        spec.language,
    )
    supported = apply_section_validation(
        _section(content),
        section_spec.required_artifacts,
        facts,
        ProjectMetrics(
            impact_metrics=[ImpactMetric(value=40, unit="%", source="survei awal")]
        ),
        spec.language,
    )

    assert unsupported.mode == AutonomyMode.AUGMENT
    assert "40%" in (unsupported.review_note or "")
    assert supported.mode == AutonomyMode.AUTOMATE
    assert supported.review_note is None


@pytest.mark.parametrize("template_type", list(TemplateType))
def test_prompt_lists_every_required_artifact(template_type: TemplateType) -> None:
    spec = TEMPLATE_SPECS[template_type]
    messages = _build_business_messages(
        spec=spec,
        repo_summary="Sample SaaS",
        business_context="Konteks pengguna",
        section_chunks={},
        facts_markdown="## Repository Facts (deterministic)\n- Tech stack: FastAPI",
        metrics_markdown="## USER-PROVIDED METRICS (unverified; do not call these facts)",
    )
    prompt = str(messages[-1]["content"])

    for section in spec.sections:
        for requirement in section.required_artifacts:
            assert requirement.label in prompt

    assert "| --- | --- |" in prompt
    assert "flowchart LR" in prompt


def test_nasa_prompt_uses_english_artifact_labels() -> None:
    spec = TEMPLATE_SPECS[TemplateType.NASA_SPACE_APPS]
    messages = _build_business_messages(
        spec=spec,
        repo_summary="Sample SaaS",
        business_context="User context",
        section_chunks={},
        facts_markdown="",
        metrics_markdown="",
    )
    prompt = str(messages[-1]["content"])

    assert "Data sources table" in prompt
    assert "Impact and scale table" in prompt
    assert "Tabel sumber data" not in prompt
    assert "Tabel dampak dan skala" not in prompt
