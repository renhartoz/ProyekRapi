import io
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest
from pypdf import PdfReader

from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.main import create_app
from app.schemas.project import ExportBusinessSection, ExportProjectRequest, TemplateType
from app.services.exporter import (
    CompiledExport,
    DocumentExporter,
    _write_staged_files,
    render_clean_html,
    safe_url_fetcher,
)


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
        "Paragraph with **bold**, __also__, `code`, and unmatched **marker.\n"
        "- Bullet one\n\n"
        "| Note |\n| --- |\n| ## residual |\n\n"
        "<script>alert('xss')</script>"
    )
    rendered = render_clean_html(raw)
    assert "<h3>Heading</h3>" in rendered
    assert "<strong>bold</strong>" in rendered
    assert "<code>code</code>" in rendered
    assert "<ul>" in rendered
    assert "<li>Bullet one</li>" in rendered
    assert "<td>residual</td>" in rendered
    assert "<script>" not in rendered
    assert "&lt;script&gt;alert('xss')&lt;/script&gt;" in rendered
    assert "**" not in rendered
    assert "__" not in rendered
    assert "##" not in rendered


class _FakeMermaidRenderer:
    def __init__(self, payload: bytes | None) -> None:
        self.payload = payload
        self.sources: list[str] = []

    def render(self, source: str) -> bytes | None:
        self.sources.append(source)
        return self.payload


def test_render_clean_html_embeds_mermaid_images() -> None:
    renderer = _FakeMermaidRenderer(b"PNGDATA")

    rendered = render_clean_html(
        "| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```mermaid\nflowchart LR\n  A --> B\n```",
        renderer,
    )

    assert "<table>" in rendered
    assert 'class="mermaid-figure"' in rendered
    assert "data:image/png;base64," in rendered
    assert renderer.sources == ["flowchart LR\n  A --> B"]


def test_render_clean_html_normalizes_mermaid_labels_before_render() -> None:
    renderer = _FakeMermaidRenderer(b"PNGDATA")

    rendered = render_clean_html(
        "```mermaid\nflowchart LR\n  Browser[Browser (React)] --> API[FastAPI]\n```",
        renderer,
    )

    assert renderer.sources == ['flowchart LR\n  Browser["Browser (React)"] --> API[FastAPI]']
    assert "data:image/png;base64," in rendered


def test_render_clean_html_falls_back_when_mermaid_fails() -> None:
    renderer = _FakeMermaidRenderer(None)

    rendered = render_clean_html(
        "```mermaid\nflowchart LR\n  A < B\n```",
        renderer,
        "English",
    )

    assert "mermaid-fallback" in rendered
    assert "could not be rendered automatically" in rendered
    assert "&lt; B" in rendered


def test_render_clean_html_without_renderer_keeps_mermaid_source() -> None:
    rendered = render_clean_html("```mermaid\nflowchart LR\n  A --> B\n```")

    assert "mermaid-fallback" in rendered
    assert "flowchart LR" in rendered
    assert "Diagram tidak dapat dirender otomatis." in rendered


def test_render_clean_html_keeps_literal_placeholder_text() -> None:
    renderer = _FakeMermaidRenderer(b"PNGDATA")
    content = "MERMAIDDIAGRAM0PLACEHOLDER\n\n```mermaid\nflowchart LR\n  A --> B\n```"

    rendered = render_clean_html(content, renderer)

    assert "MERMAIDDIAGRAM0PLACEHOLDER" in rendered
    assert rendered.count('class="mermaid-figure"') == 1


def test_render_clean_html_ignores_nested_mermaid_examples() -> None:
    renderer = _FakeMermaidRenderer(b"PNGDATA")
    content = "````\n```mermaid\nflowchart LR\n  A --> B\n```\n````"

    rendered = render_clean_html(content, renderer)

    assert renderer.sources == []
    assert "mermaid-figure" not in rendered
    assert "flowchart LR" in rendered


def test_render_clean_html_handles_crlf_and_tilde_fences() -> None:
    renderer = _FakeMermaidRenderer(b"PNGDATA")
    content = "~~~mermaid\r\nflowchart LR\r\n  A --> B\r\n~~~"

    rendered = render_clean_html(content, renderer)

    assert renderer.sources == ["flowchart LR\n  A --> B"]
    assert "data:image/png;base64," in rendered


def test_safe_url_fetcher_allows_png_data_uri(tmp_path: Path) -> None:
    import base64

    png = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk"
        "+A8AAQUBAScY42YAAAAASUVORK5CYII="
    )
    url = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    fetcher = safe_url_fetcher(tmp_path)

    response = fetcher.fetch(url)

    assert response.read() == png
    assert response.content_type == "image/png"

    with pytest.raises(ValueError):
        fetcher.fetch("data:text/html;base64,PGgxPmhpPC9oMT4=")
    with pytest.raises(ValueError):
        fetcher.fetch("data:image/png;base64x,AAAA")
    with pytest.raises(ValueError):
        fetcher.fetch("data:image/png;base64,AAAA")

    huge_png = (
        b"\x89PNG\r\n\x1a\n"
        b"\x00\x00\x00\rIHDR" + (50_000).to_bytes(4, "big") + (50_000).to_bytes(4, "big")
    )
    with pytest.raises(ValueError):
        fetcher.fetch("data:image/png;base64," + base64.b64encode(huge_png).decode("ascii"))


def test_pdf_keeps_png_data_uri_image(tmp_path: Path) -> None:
    import base64

    import weasyprint

    png = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk"
        "+A8AAQUBAScY42YAAAAASUVORK5CYII="
    )
    document = (
        '<html><body><p>Diagram</p><img src="data:image/png;base64,'
        f'{base64.b64encode(png).decode("ascii")}" /></body></html>'
    )

    pdf = weasyprint.HTML(
        string=document,
        url_fetcher=safe_url_fetcher(tmp_path),
    ).write_pdf()

    assert pdf is not None
    reader = PdfReader(io.BytesIO(pdf))
    assert reader.pages[0].images


def test_safe_url_fetcher_blocks_remote_schemes(tmp_path: Path) -> None:
    allowed_css = tmp_path / "styles.css"
    allowed_css.write_text("body {}", encoding="utf-8")
    fetcher = safe_url_fetcher(tmp_path)
    with pytest.raises(ValueError):
        fetcher("https://example.com/evil.css")
    with pytest.raises(ValueError):
        fetcher("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        fetcher("file:///etc/passwd")
    with pytest.raises(ValueError):
        fetcher(f"file://attacker.example{allowed_css}")


def test_export_pdf_preserves_code_symbols_and_blockquotes_without_double_escaping(
    tmp_path: Path,
) -> None:
    content = (
        "> Quoted **guidance** & note\n\n"
        "Use `Promise<User>` and `GROQ_API_KEY=<key>`.\n\n"
        "```bash\nuv sync && pytest\n```\n\n"
        "<script>alert('xss')</script>"
    )
    rendered = render_clean_html(content)
    assert "<blockquote>" in rendered
    assert "<strong>guidance</strong>" in rendered
    assert "<code>Promise&lt;User&gt;</code>" in rendered
    assert "<code>GROQ_API_KEY=&lt;key&gt;</code>" in rendered
    assert "uv sync &amp;&amp; pytest" in rendered
    assert "&amp;lt;" not in rendered
    assert "&amp;gt;" not in rendered
    assert "&amp;amp;" not in rendered
    assert "<script>" not in rendered
    assert "&lt;script&gt;alert('xss')&lt;/script&gt;" in rendered

    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    exporter = DocumentExporter(settings=settings)
    req = ExportProjectRequest(
        job_id="job_code_entities",
        template_type=TemplateType.NASA_SPACE_APPS,
        project_title="Entity Test",
        technical_readme="# Entity Test",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="1. Code Details",
                content=content,
            )
        ],
    )
    artifacts = exporter.export(req)
    pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(artifacts.pdf_path).pages)
    assert "Promise<User>" in pdf_text
    assert "GROQ_API_KEY=<key>" in pdf_text
    assert "uv sync && pytest" in pdf_text
    assert "&lt;" not in pdf_text
    assert "&gt;" not in pdf_text
    assert "&amp;" not in pdf_text


def test_export_leaves_no_orphan_readme_when_pdf_compilation_fails(tmp_path: Path) -> None:
    export_dir = tmp_path / "exports"
    missing_templates = tmp_path / "missing_templates"
    missing_templates.mkdir()
    settings = Settings(_env_file=None, export_dir=str(export_dir))
    exporter = DocumentExporter(settings=settings, templates_dir=missing_templates)
    req = ExportProjectRequest(
        job_id="job_fail_atomic",
        template_type=TemplateType.GEMASTIK,
        project_title="Atomic Fail",
        technical_readme="# Atomic Fail",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Section One",
                content="Body",
            )
        ],
    )
    with pytest.raises(AppError) as exc_info:
        exporter.export(req)
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert not (export_dir / "job_fail_atomic_README.md").exists()
    assert not (export_dir / "job_fail_atomic_proposal.pdf").exists()


def test_render_clean_html_preserves_identifiers_blocks_attr_list_and_unsafe_hrefs() -> None:
    raw = (
        "Call `app.__init__` and foo__bar with C## support, remove unmatched __marker.\n\n"
        '[click](https://example.com){: onclick="alert(1)"}\n\n'
        'Paragraph\n{: onclick="alert(1)"}\n\n'
        "[x](\x01javascript:alert(1))\n\n"
        "[y](  javascript:alert(2))\n\n"
        "[z](data:text/html,hi)\n\n"
        "[ok](https://example.com/?next=javascript:safe)\n\n"
        "| Col |\n| --- |\n| Val |\n\n"
        "> Quoted text"
    )
    rendered = render_clean_html(raw)
    assert "<code>app.__init__</code>" in rendered
    assert "foo__bar" in rendered
    assert "C##" in rendered
    assert "unmatched marker" in rendered
    assert 'onclick="alert(1)"' not in rendered.split("<a ")[1].split(">")[0]
    assert "<p onclick" not in rendered
    assert '<a href="https://example.com">click</a>' in rendered
    assert "javascript:alert" not in rendered
    assert "data:text/html" not in rendered
    assert 'href="https://example.com/?next=javascript:safe"' in rendered
    assert "<table>" in rendered
    assert "<blockquote>" in rendered


def test_write_staged_files_unlinks_temp_file_when_write_fails(tmp_path: Path) -> None:
    target = tmp_path / "out.txt"

    class _FailingTempFile:
        name: str

        def __init__(self, path: Path) -> None:
            self.name = str(path)

        def __enter__(self) -> "_FailingTempFile":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def write(self, data: bytes) -> int:
            raise OSError("disk full")

    temp_candidate = tmp_path / ".out.txt.tmp"
    temp_candidate.write_bytes(b"")

    with patch(
        "app.services.exporter.tempfile.NamedTemporaryFile",
        return_value=_FailingTempFile(temp_candidate),
    ):
        with pytest.raises(OSError, match="disk full"):
            _write_staged_files([(target, b"hello")])

    assert not temp_candidate.exists()
    assert not target.exists()


def test_export_pdf_strips_duplicate_leading_section_title(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    exporter = DocumentExporter(settings=settings)
    title = "Bab 1: Judul & Ringkasan Eksekutif"
    req = ExportProjectRequest(
        job_id="job_dedup_title",
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title=title,
                content=f"## {title}\n\nIsi paragraf pertama yang rapi.",
            )
        ],
    )
    artifacts = exporter.export(req)
    pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(artifacts.pdf_path).pages)
    assert pdf_text.count(title) == 1
    assert "Isi paragraf pertama yang rapi." in pdf_text


def test_compile_produces_pdf_and_readme_bytes_without_disk_writes(tmp_path: Path) -> None:
    export_dir = tmp_path / "exports"
    settings = Settings(_env_file=None, export_dir=str(export_dir))
    exporter = DocumentExporter(settings=settings)
    req = ExportProjectRequest(
        job_id="job_in_memory",
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI\n\n## Architecture\n- FastAPI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Bab 1: Judul & Ringkasan Eksekutif",
                content="Automated **in-memory** export without disk writes.",
            )
        ],
    )
    compiled = exporter.compile(req)
    assert isinstance(compiled, CompiledExport)
    assert not export_dir.exists()
    assert compiled.pdf_filename == "job_in_memory_proposal.pdf"
    assert compiled.readme_filename == "job_in_memory_README.md"
    assert compiled.pdf_bytes.startswith(b"%PDF-")
    assert compiled.readme_bytes == b"# ProyekRapi AI\n\n## Architecture\n- FastAPI\n"
    pdf_text = "\n".join(
        page.extract_text() or "" for page in PdfReader(io.BytesIO(compiled.pdf_bytes)).pages
    )
    assert "PROPOSAL GEMASTIK" in pdf_text
    assert "ProyekRapi AI" in pdf_text
    assert "Automated in-memory export without disk writes." in pdf_text


@pytest.mark.asyncio
async def test_download_route_scopes_files_to_authenticated_user(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    app = create_app(settings=settings)

    async def _as_user_a() -> CurrentUser:
        return CurrentUser(id="user-a", clerk_user_id="clerk_user_a")

    async def _as_user_b() -> CurrentUser:
        return CurrentUser(id="user-b", clerk_user_id="clerk_user_b")

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        app.dependency_overrides[get_current_user] = _as_user_a
        resp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": "job_scoped",
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {"section_id": "sec_1", "title": "Bab 1", "content": "Teks final."}
                ],
            },
        )
        assert resp.status_code == 200
        assert resp.json()["download_urls"]["pdf_url"] == (
            "http://localhost:8000/api/v1/downloads/job_scoped_proposal.pdf"
        )

        own = await client.get("/api/v1/downloads/job_scoped_proposal.pdf")
        assert own.status_code == 200
        assert own.content.startswith(b"%PDF-")

        app.dependency_overrides[get_current_user] = _as_user_b
        denied = await client.get("/api/v1/downloads/job_scoped_proposal.pdf")
        assert denied.status_code == 404
        assert denied.json()["error_code"] == "NOT_FOUND"

    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_download_route_rejects_path_traversal_filename(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"))
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.get("/api/v1/downloads/..%2F..%2F.env")
        assert resp.status_code in {400, 404}
        assert "error_code" in resp.json()


def test_render_clean_html_turns_single_newlines_into_breaks() -> None:
    rendered = render_clean_html("Baris satu\nBaris dua")

    assert "<br" in rendered
    assert "Baris satu" in rendered
    assert "Baris dua" in rendered


def test_render_clean_html_preserves_underline_and_normalizes_br() -> None:
    rendered = render_clean_html("<u>bergaris</u><br>baris kedua<script>alert(1)</script>")

    assert "<u>bergaris</u>" in rendered
    assert "<br" in rendered
    assert "<script>" not in rendered
    assert "&lt;script&gt;" in rendered


def test_derive_work_title_prefers_judul_karya_and_falls_back_to_repo() -> None:
    from app.schemas.project import ExportBusinessSection
    from app.services.exporter import derive_work_title, safe_download_filename

    sections = [
        ExportBusinessSection(
            section_id="sec_1",
            title="Bab 1",
            content="NewsBit: Platform Ringkas Berita Harian Berbasis AI\n\nRingkasan isi.",
        )
    ]
    title = derive_work_title("org/repo", sections)
    assert title == "NewsBit: Platform Ringkas Berita Harian Berbasis AI"
    assert safe_download_filename(title, "GEMASTIK.pdf") == (
        "NewsBit: Platform Ringkas Berita Harian Berbasis AI_GEMASTIK.pdf"
    )
    assert (
        safe_download_filename("Zero\u2011Hallucination\u00a0Engine", "GEMASTIK.pdf")
        == "Zero-Hallucination Engine_GEMASTIK.pdf"
    )

    prefixed = [
        ExportBusinessSection(
            section_id="sec_1",
            title="Bab 1",
            content="Judul: KupasKontrak – AI Legal Assistant\n\nIsi.",
        )
    ]
    assert derive_work_title("org/repo", prefixed) == "KupasKontrak – AI Legal Assistant"

    fallback = [
        ExportBusinessSection(
            section_id="sec_1",
            title="Bab 1",
            content=(
                "AyokMatch addresses the challenge of student isolation by creating a structured "
                "platform for university students to find study partners and social events."
            ),
        )
    ]
    assert derive_work_title("org/repo", fallback) == "org/repo"
