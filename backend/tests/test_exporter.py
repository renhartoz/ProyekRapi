from pathlib import Path

import pytest
from pypdf import PdfReader

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import ExportBusinessSection, ExportProjectRequest, TemplateType
from app.services.exporter import DocumentExporter, render_clean_html, safe_url_fetcher


@pytest.mark.parametrize(
    ("template_type", "expected_header"),
    [
        (TemplateType.GEMASTIK, "PROPOSAL GEMASTIK"),
        (TemplateType.NASA_SPACE_APPS, "NASA SPACE APPS CHALLENGE"),
        (TemplateType.CLIENT_HANDOVER, "DOKUMEN SERAH TERIMA PROYEK"),
    ],
)
def test_export_generates_valid_pdf_and_readme_for_all_templates(
    tmp_path: Path, template_type: TemplateType, expected_header: str
) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    exporter = DocumentExporter(settings=settings)
    req = ExportProjectRequest(
        job_id=f"job_{template_type.value.lower()}",
        template_type=template_type,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI\n\n## Architecture\n- FastAPI\n",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Section One",
                content="Automated **code-to-pitch** workflow with zero leaks.",
            )
        ],
    )
    artifacts = exporter.export(req)
    assert artifacts.pdf_path.exists()
    assert artifacts.readme_path.exists()
    assert artifacts.pdf_path.read_bytes().startswith(b"%PDF-")
    assert artifacts.readme_path.read_text(encoding="utf-8").startswith("# ProyekRapi AI")

    pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(artifacts.pdf_path).pages)
    assert expected_header in pdf_text
    assert "ProyekRapi AI" in pdf_text
    assert "Section One" in pdf_text


def test_export_pdf_renders_markdown_cleanly_and_escapes_html(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    exporter = DocumentExporter(settings=settings)
    req = ExportProjectRequest(
        job_id="job_md_clean",
        template_type=TemplateType.NASA_SPACE_APPS,
        project_title="Orbital Guard",
        technical_readme="# Orbital Guard",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="1. Project Summary & Challenge Addressed",
                content=(
                    "### Overview\nUses **telemetry** and `FastAPI`.\n"
                    "- Item A\n- <script>alert('xss')</script>"
                ),
            )
        ],
    )
    artifacts = exporter.export(req)
    pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(artifacts.pdf_path).pages)
    assert "**telemetry**" not in pdf_text
    assert "### Overview" not in pdf_text
    assert "telemetry" in pdf_text
    assert "Overview" in pdf_text
    assert "Item A" in pdf_text


def test_export_rejects_path_traversal_job_id(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    exporter = DocumentExporter(settings=settings)
    bad_req = ExportProjectRequest.model_construct(
        job_id="../escape",
        template_type=TemplateType.GEMASTIK,
        project_title="Bad",
        technical_readme="# Bad",
        business_sections=[],
    )
    with pytest.raises(AppError) as exc_info:
        exporter.export(bad_req)
    assert exc_info.value.status_code == 400
    assert exc_info.value.error_code == ErrorCode.INVALID_INPUT


def test_render_clean_html_preserves_semantics_escapes_html_and_strips_residuals() -> None:
    raw = (
        "### Heading\n\n"
        "Paragraph with **bold**, __also__, `code`, unmatched **marker, and ##residual.\n"
        "- Bullet one\n\n"
        "<script>alert('xss')</script>"
    )
    rendered = render_clean_html(raw)
    assert "<h3>Heading</h3>" in rendered
    assert "<strong>bold</strong>" in rendered
    assert "<code>code</code>" in rendered
    assert "<ul>" in rendered
    assert "<li>Bullet one</li>" in rendered
    assert "<script>" not in rendered
    assert "&lt;script&gt;alert('xss')&lt;/script&gt;" in rendered
    assert "**" not in rendered
    assert "__" not in rendered
    assert "##" not in rendered


def test_safe_url_fetcher_blocks_remote_schemes(tmp_path: Path) -> None:
    fetcher = safe_url_fetcher(tmp_path)
    with pytest.raises(ValueError):
        fetcher("https://example.com/evil.css")
    with pytest.raises(ValueError):
        fetcher("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        fetcher("file:///etc/passwd")
