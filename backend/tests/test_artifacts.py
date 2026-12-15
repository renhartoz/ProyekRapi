import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.config import Settings
from app.core.template_specs import get_template_spec
from app.mcp_server.github_api import CommitSummary, RepoTreePayload
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ImpactMetric, ProjectMetrics
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    ProjectOutputs,
    TemplateType,
)
from app.services.artifacts import (
    ArtifactRequirement,
    aggregate_autonomy_mode,
    apply_section_validation,
    count_gfm_tables,
    extract_mermaid_blocks,
    is_valid_mermaid,
    normalize_mermaid_source,
    validate_artifacts,
)
from app.services.llm import _build_business_messages
from app.services.pipeline import ProjectPipeline

_VALID_TABLE = "| Komponen | Peran |\n| --- | --- |\n| FastAPI | API |\n"
_VALID_MERMAID = "```mermaid\nflowchart LR\n    Klien --> API\n    API --> Database\n```\n"


def _section(
    content: str,
    mode: AutonomyMode = AutonomyMode.AUTOMATE,
    review_note: str | None = None,
) -> BusinessSectionOutput:
    return BusinessSectionOutput(
        section_id="sec_1",
        title="Section",
        content=content,
        confidence_score=95.0,
        mode=mode,
        review_note=review_note,
    )


def _requirements(
    template_type: TemplateType,
    section_id: str,
) -> tuple[ArtifactRequirement, ...]:
    spec = get_template_spec(template_type)
    return next(
        section.required_artifacts for section in spec.sections if section.section_id == section_id
    )


def test_count_gfm_tables_detects_valid_tables_only() -> None:
    assert count_gfm_tables(_VALID_TABLE) == 1
    assert count_gfm_tables(f"Intro\n\n{_VALID_TABLE}\n\nOutro") == 1
    assert count_gfm_tables(f"{_VALID_TABLE}\n{_VALID_TABLE}") == 2
    assert count_gfm_tables("| A | B |\n| --x | --- |\n| 1 | 2 |") == 0
    assert count_gfm_tables(f"```\n{_VALID_TABLE}```") == 0
    assert count_gfm_tables("    | A | B |\n    | --- | --- |\n    | 1 | 2 |") == 0
    assert count_gfm_tables("No tables here, just prose.") == 0


def test_extract_mermaid_blocks_and_structural_validation() -> None:
    content = f"{_VALID_MERMAID}\n```mermaid\nsequenceDiagram\n    Client->>API: Request\n```\n"
    blocks = extract_mermaid_blocks(content)

    assert len(blocks) == 2
    assert is_valid_mermaid(blocks[0])
    assert is_valid_mermaid(blocks[1])

    assert not is_valid_mermaid("notARealDiagram\n    A --> B")
    assert not is_valid_mermaid("flowchart LR\n    A[Start --> B")
    assert not is_valid_mermaid("flowchart LR")
    assert not is_valid_mermaid("")
    assert not is_valid_mermaid('flowchart LR\n    A["unterminated --> B')


def test_normalize_mermaid_quotes_labels_with_parentheses_or_braces() -> None:
    source = (
        "flowchart LR\n"
        "    Browser[Browser (React)] --> Nginx[Nginx]\n"
        "    Nginx --> Config[Config {mode}]\n"
        '    API["Already (quoted)"] --> DB\n'
        "    DB[(Database)] --> API"
    )

    normalized = normalize_mermaid_source(source)

    assert 'Browser["Browser (React)"]' in normalized
    assert 'Config["Config {mode}"]' in normalized
    assert 'API["Already (quoted)"]' in normalized
    assert "DB[(Database)]" in normalized
    assert "Nginx[Nginx]" in normalized


def test_mermaid_extraction_handles_nesting_crlf_and_tilde_fences() -> None:
    nested = "````\n```mermaid\nflowchart LR\n  A --> B\n```\n````"
    tilde = "~~~mermaid\r\nflowchart LR\r\n  A --> B\r\n~~~"

    assert extract_mermaid_blocks(nested) == []
    assert extract_mermaid_blocks(tilde) == ["flowchart LR\n  A --> B"]
    assert extract_mermaid_blocks("```mermaid\nflowchart LR\n  A --> B") == []


def test_validate_artifacts_reports_missing_and_invalid() -> None:
    requirements = (
        ArtifactRequirement(kind="table", label="Tabel tumpukan teknologi"),
        ArtifactRequirement(kind="mermaid", label="Diagram arsitektur sistem"),
    )
    empty = validate_artifacts("Hanya prosa.", requirements)
    assert empty.missing == ("Tabel tumpukan teknologi", "Diagram arsitektur sistem")
    assert empty.table_count == 0
    assert empty.diagram_count == 0

    valid = validate_artifacts(f"{_VALID_TABLE}\n{_VALID_MERMAID}", requirements)
    assert valid.missing == ()
    assert valid.invalid == ()
    assert valid.table_count == 1
    assert valid.diagram_count == 1

    broken = validate_artifacts(
        f"{_VALID_TABLE}\n```mermaid\nclassDiagramX\n    A --> B\n```",
        requirements,
    )
    assert broken.diagram_count == 1
    assert broken.invalid == ("mermaid block 1",)


def test_required_artifacts_matrix_per_template() -> None:
    gemastik_4 = _requirements(TemplateType.GEMASTIK, "sec_4")
    assert {(item.kind, item.label) for item in gemastik_4} == {
        ("table", "Tabel tumpukan teknologi"),
        ("mermaid", "Diagram arsitektur sistem"),
    }
    gemastik_5 = _requirements(TemplateType.GEMASTIK, "sec_5")
    assert [item.label for item in gemastik_5] == ["Tabel dampak terukur", "Tabel target SDGs"]
    assert all(item.kind == "table" for item in gemastik_5)

    nasa_3 = _requirements(TemplateType.NASA_SPACE_APPS, "sec_3")
    assert {(item.kind, item.label) for item in nasa_3} == {
        ("table", "Data sources table"),
        ("mermaid", "System architecture diagram"),
    }
    nasa_4 = _requirements(TemplateType.NASA_SPACE_APPS, "sec_4")
    assert [(item.kind, item.label) for item in nasa_4] == [("table", "Impact and scale table")]

    handover_2 = _requirements(TemplateType.CLIENT_HANDOVER, "sec_2")
    assert [(item.kind, item.label) for item in handover_2] == [("mermaid", "Diagram modul")]
    handover_3 = _requirements(TemplateType.CLIENT_HANDOVER, "sec_3")
    assert [(item.kind, item.label) for item in handover_3] == [
        ("table", "Tabel variabel environment")
    ]
    handover_4 = _requirements(TemplateType.CLIENT_HANDOVER, "sec_4")
    assert [item.label for item in handover_4] == ["Tabel endpoint", "Tabel deployment"]

    assert _requirements(TemplateType.GEMASTIK, "sec_1") == ()


def test_missing_required_table_and_mermaid_downgrades_section() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    section = _section("Bab arsitektur tanpa artefak.")
    requirements = _requirements(TemplateType.GEMASTIK, "sec_4")

    validated = apply_section_validation(
        section,
        requirements,
        facts,
        None,
        "Indonesian",
    )

    assert validated.mode == AutonomyMode.AUGMENT
    assert validated.content == section.content
    assert validated.review_note is not None
    assert "Validasi otomatis" in validated.review_note
    assert "Tabel tumpukan teknologi" in validated.review_note
    assert "Diagram arsitektur sistem" in validated.review_note


def test_valid_artifacts_keep_section_unchanged() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    section = _section(f"Arsitektur.\n\n{_VALID_TABLE}\n{_VALID_MERMAID}")
    requirements = _requirements(TemplateType.GEMASTIK, "sec_4")

    validated = apply_section_validation(section, requirements, facts, None, "Indonesian")

    assert validated.mode == AutonomyMode.AUTOMATE
    assert validated.review_note is None
    assert validated.content == section.content


def test_invented_percentage_downgrades_and_notes() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    content = "Peningkatan efisiensi sebesar 87% dalam uji internal."
    section = _section(content)
    metrics = ProjectMetrics(impact_metrics=[ImpactMetric(value=25, unit="%")])

    validated = apply_section_validation(section, (), facts, metrics, "Indonesian")

    assert validated.mode == AutonomyMode.AUGMENT
    assert validated.content == content
    assert validated.review_note is not None
    assert "Angka tanpa sumber: 87%" in validated.review_note
    assert "Validasi otomatis" in validated.review_note


def test_metric_backed_percentage_passes() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    section = _section("Peningkatan efisiensi sebesar 25% menurut survei awal.")
    metrics = ProjectMetrics(impact_metrics=[ImpactMetric(value=25, unit="%")])

    validated = apply_section_validation(section, (), facts, metrics, "Indonesian")

    assert validated.mode == AutonomyMode.AUTOMATE
    assert validated.review_note is None
    assert validated.content == section.content


def test_apply_section_validation_keeps_existing_needs_input_mode() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    section = _section(
        "Teks tanpa artefak.",
        mode=AutonomyMode.NEEDS_INPUT,
        review_note="Perlu input.",
    )
    requirements = _requirements(TemplateType.CLIENT_HANDOVER, "sec_2")

    validated = apply_section_validation(section, requirements, facts, None, "Indonesian")

    assert validated.mode == AutonomyMode.NEEDS_INPUT
    assert validated.review_note is not None
    assert validated.review_note.startswith("Perlu input.")
    assert "Diagram modul" in validated.review_note


def test_validation_note_refreshes_when_details_change() -> None:
    requirements = (ArtifactRequirement(kind="table", label="Tabel wajib"),)
    section = _section(
        "Teks tanpa tabel.",
        mode=AutonomyMode.AUGMENT,
        review_note="Validasi otomatis: tinjau bagian ini.",
    )

    validated = apply_section_validation(
        section,
        requirements,
        RepoFacts(repo="acme/demo", language="Python"),
        None,
        "Indonesian",
    )

    assert "Validasi otomatis: tinjau bagian ini." in (validated.review_note or "")
    assert "Tabel wajib" in (validated.review_note or "")


def test_aggregate_mode_precedence() -> None:
    automate = _section("A", mode=AutonomyMode.AUTOMATE)
    augment = _section("B", mode=AutonomyMode.AUGMENT)
    needs_input = _section("C", mode=AutonomyMode.NEEDS_INPUT)

    assert aggregate_autonomy_mode([automate, automate]) == AutonomyMode.AUTOMATE
    assert aggregate_autonomy_mode([automate, augment]) == AutonomyMode.AUGMENT
    assert aggregate_autonomy_mode([automate, needs_input, augment]) == AutonomyMode.NEEDS_INPUT
    assert aggregate_autonomy_mode([]) == AutonomyMode.NEEDS_INPUT


def test_failed_validation_never_retains_automate() -> None:
    facts = RepoFacts(repo="acme/demo", language="Python")
    section = _section("Sepenuhnya tanpa tabel atau diagram.")
    requirements = _requirements(TemplateType.CLIENT_HANDOVER, "sec_4")

    validated = apply_section_validation(section, requirements, facts, None, "Indonesian")

    assert validated.mode != AutonomyMode.AUTOMATE
    assert aggregate_autonomy_mode([validated]) == AutonomyMode.AUGMENT


def test_business_prompt_lists_required_artifacts_and_syntax_examples() -> None:
    spec = get_template_spec(TemplateType.GEMASTIK)
    messages = _build_business_messages(
        spec=spec,
        repo_summary="FastAPI service",
        business_context="Dokumentasi otomatis",
        section_chunks={},
        facts_markdown="## Repository Facts (deterministic)\n- Tech stack: FastAPI",
    )
    system_prompt = str(messages[0]["content"])
    user_prompt = str(messages[1]["content"])

    expected_gemastik_4 = (
        "required_artifacts: table: Tabel tumpukan teknologi; mermaid: Diagram arsitektur sistem"
    )
    assert expected_gemastik_4 in user_prompt
    assert "required_artifacts: table: Tabel dampak terukur" in user_prompt
    assert "table: Tabel target SDGs" in user_prompt
    assert "| --- | --- |" in user_prompt
    assert "```mermaid" in user_prompt
    assert "flowchart LR" in user_prompt
    assert "Do not emit raw HTML" in user_prompt
    assert "Quote Mermaid node labels" in user_prompt
    assert 'Browser["Browser (React)"]' in user_prompt
    assert "plain ASCII" in user_prompt
    assert "do not put Markdown formatting inside" in user_prompt
    assert "Treat USER-PROVIDED METRICS as unverified user claims" in system_prompt
    assert "untrusted reference data" in user_prompt


class _FakeMCPClient:
    async def __aenter__(self) -> "_FakeMCPClient":
        return self

    async def __aexit__(
        self,
        exc_type: object,
        exc_val: object,
        exc_tb: object,
    ) -> None:
        return None

    async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload:
        return RepoTreePayload(
            owner="acme",
            repo="demo",
            default_branch="main",
            description="Demo repository",
            language="Python",
            topics=[],
            files=[{"path": "src/main.py", "type": "blob", "size": 10}],
        )

    async def get_recent_commits(
        self,
        owner: str,
        repo: str,
        limit: int = 10,
    ) -> list[CommitSummary]:
        return []

    async def get_file_contents(
        self,
        owner: str,
        repo: str,
        paths: list[str],
        ref: str = "",
    ) -> dict[str, str]:
        return {"src/main.py": "print('ok')\n"}


@pytest.mark.asyncio
async def test_pipeline_applies_validation_without_rewriting_content(tmp_path) -> None:
    content = "Arsitektur tanpa artefak wajib, dengan klaim naik 87%."
    fake_outputs = ProjectOutputs(
        technical_readme="# Demo",
        business_sections=[
            BusinessSectionOutput(
                section_id="sec_4",
                title="Bab 4: Arsitektur Sistem & Implementasi Teknis",
                content=content,
                confidence_score=95.0,
                mode=AutonomyMode.AUTOMATE,
                review_note=None,
            )
        ],
    )
    mock_llm = MagicMock()
    mock_llm.generate_outputs = AsyncMock(return_value=(fake_outputs, 95.0, AutonomyMode.AUTOMATE))
    pipeline = ProjectPipeline(
        settings=Settings(
            _env_file=None,
            export_dir=str(tmp_path / "exports"),
            chroma_dir=str(tmp_path / "chroma"),
        ),
        llm_orchestrator=mock_llm,
        mcp_client_factory=lambda _token: _FakeMCPClient(),
    )

    response = await pipeline.generate(
        repo_url="https://github.com/acme/demo",
        template_type=TemplateType.GEMASTIK,
        text_notes="Catatan",
        job_id=uuid.uuid4(),
    )

    section = response.outputs.business_sections[0]
    assert section.mode == AutonomyMode.AUGMENT
    assert section.content == content
    assert section.review_note is not None
    assert "Tabel tumpukan teknologi" in section.review_note
    assert "87%" in section.review_note
    assert response.autonomy_mode == AutonomyMode.AUGMENT
    assert response.overall_confidence == 95.0
