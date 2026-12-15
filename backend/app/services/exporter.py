import base64
import html
import logging
import re
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import uuid4

import markdown
import weasyprint
from jinja2 import Environment, FileSystemLoader, TemplateError, select_autoescape
from markupsafe import Markup
from weasyprint.urls import URLFetcher, URLFetcherResponse

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import get_template_spec
from app.schemas.project import ExportBusinessSection, ExportProjectRequest
from app.services.artifacts import iter_mermaid_blocks, normalize_mermaid_source
from app.services.mermaid_renderer import MermaidRenderer

logger = logging.getLogger(__name__)

JOB_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
LIST_ITEM_PATTERN = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+")
FENCE_PATTERN = re.compile(r"^\s*(?:```|~~~)")
BLOCKQUOTE_PREFIX_PATTERN = re.compile(r"^([ ]{0,3}(?:&gt;[ ]?)+)")
CODE_ELEMENT_PATTERN = re.compile(r"(<code\b[^>]*>)(.*?)(</code>)", re.DOTALL)
SAFE_BREAK_PATTERN = re.compile(r"<br\s*/?>", re.IGNORECASE)
SAFE_UNDERLINE_PATTERN = re.compile(r"<u>(.*?)</u>", re.IGNORECASE | re.DOTALL)
UNDERLINE_TOKEN_TEMPLATE = "{prefix}U{index}Z"
HTML_TOKEN_PATTERN = re.compile(
    r"(<pre\b[^>]*>.*?</pre>|<code\b[^>]*>.*?</code>|<[^>]+>)",
    re.DOTALL,
)
UNSAFE_HREF_PATTERN = re.compile(
    r'href="[\s\x00-\x1f]*(?:javascript|vbscript|data)[\s\x00-\x1f]*:[^"]*"',
    re.IGNORECASE,
)
RESIDUAL_BOLD_PATTERN = re.compile(r"\*{2,}")
RESIDUAL_UNDER_PATTERN = re.compile(r"(?<!\w)_{2,}|_{2,}(?!\w)")
RESIDUAL_HASH_PATTERN = re.compile(r"^#{2,}\s*|^#\s+", re.MULTILINE)
MERMAID_TOKEN_TEMPLATE = "MERMAIDDIAGRAM{}END{}"
MAX_DATA_IMAGE_BYTES = 8 * 1024 * 1024
TITLE_PREFIX_PATTERN = re.compile(
    r"^\s*(?:#+\s*)?(?:\*\*)?(?:Judul(?:\s+Karya)?|Title)(?:\*\*)?\s*[:\-–—]\s*(.+)$",
    re.IGNORECASE,
)
QUOTED_TITLE_PATTERN = re.compile(
    r"\bberjudul\s+[\"“'‘]([^\"”'’]+)[\"”'’]",
    re.IGNORECASE,
)
MARKDOWN_EMPHASIS_PATTERN = re.compile(r"[*_`]+")
UNSAFE_FILENAME_PATTERN = re.compile(r'[\\/?*"<>|%\x00-\x1f]')
FILENAME_DASH_PATTERN = re.compile(r"[\u2010-\u2015\u2212]")
SECTION_HEADING_PATTERN = re.compile(r"^(?:Bab\s+\d+|SECTION\s+\d+)\b", re.IGNORECASE)


def _clean_title_candidate(value: str) -> str:
    cleaned = MARKDOWN_EMPHASIS_PATTERN.sub("", value).strip()
    cleaned = cleaned.strip("\"“'‘”’").strip()
    return cleaned


def _title_from_content(content: str) -> str | None:
    normalized = content.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\r\n", "\n")
    lines = [line.strip() for line in normalized.splitlines() if line.strip()]
    for index, raw_line in enumerate(lines[:8]):
        line = re.sub(r"^#+\s*", "", raw_line).strip()
        prefix_match = TITLE_PREFIX_PATTERN.match(line)
        if prefix_match:
            candidate = _clean_title_candidate(prefix_match.group(1))
            if candidate:
                return candidate
        quoted_match = QUOTED_TITLE_PATTERN.search(line)
        if quoted_match:
            candidate = _clean_title_candidate(quoted_match.group(1))
            if candidate:
                return candidate
        if index == 0:
            if SECTION_HEADING_PATTERN.match(line):
                continue
            candidate = _clean_title_candidate(line)
            if (
                candidate
                and len(candidate) <= 140
                and not candidate.endswith(".")
                and " " in candidate
            ):
                return candidate
    return None


def derive_work_title(
    project_title: str,
    sections: Sequence[ExportBusinessSection],
) -> str:
    section = next((item for item in sections if item.section_id == "sec_1"), None)
    if section is not None:
        derived = _title_from_content(section.content)
        if derived:
            return derived
    return project_title.strip() or "ProyekRapi AI"


def safe_download_filename(title: str, suffix: str) -> str:
    normalized = FILENAME_DASH_PATTERN.sub("-", title.replace("\u00a0", " "))
    cleaned = UNSAFE_FILENAME_PATTERN.sub("", " ".join(normalized.split())).strip(" .")
    if not cleaned:
        cleaned = "ProyekRapi"
    return f"{cleaned[:120]}_{suffix}"


@dataclass(frozen=True)
class CompiledExport:
    pdf_bytes: bytes
    readme_bytes: bytes
    pdf_filename: str
    readme_filename: str
    pdf_download_name: str = ""
    readme_download_name: str = ""


@dataclass(frozen=True)
class ExportArtifacts:
    pdf_path: Path
    readme_path: Path
    pdf_filename: str
    readme_filename: str


@dataclass(frozen=True)
class RenderedSection:
    section_id: str
    title: str
    html_content: Markup


class RestrictedURLFetcher(URLFetcher):
    _allowed_dir: Path

    def __init__(self, allowed_dir: Path) -> None:
        super().__init__(allowed_protocols=("file",), allow_redirects=False)
        self._allowed_dir = allowed_dir.resolve()

    def fetch(self, url: str, headers: dict[str, str] | None = None) -> URLFetcherResponse:
        parsed = urlsplit(url)
        scheme = parsed.scheme.lower()
        if scheme == "data":
            return self._fetch_data_uri(url)
        if scheme != "file":
            raise ValueError(f"Blocked URL scheme: {parsed.scheme}")
        if parsed.netloc != "":
            raise ValueError(f"Blocked file URL with non-empty host: {parsed.netloc}")
        local_path = Path(unquote(parsed.path)).resolve()
        if not local_path.is_relative_to(self._allowed_dir):
            raise ValueError(f"Blocked local file access outside allowed directory: {local_path}")
        return super().fetch(url, headers=headers)

    def _fetch_data_uri(self, url: str) -> URLFetcherResponse:
        header, separator, payload = url.partition(",")
        if not separator or header.lower() != "data:image/png;base64":
            raise ValueError("Blocked data URI: only base64 PNG images are allowed")
        encoded_limit = (MAX_DATA_IMAGE_BYTES * 4 // 3) + 4
        if len(payload) > encoded_limit:
            raise ValueError("Blocked data URI: image exceeds the size limit")
        try:
            body = base64.b64decode(payload, validate=True)
        except ValueError as exc:
            raise ValueError("Blocked data URI: invalid base64 payload") from exc
        if len(body) > MAX_DATA_IMAGE_BYTES:
            raise ValueError("Blocked data URI: image exceeds the size limit")
        if not body.startswith(b"\x89PNG\r\n\x1a\n") or len(body) < 24:
            raise ValueError("Blocked data URI: payload is not a PNG image")
        width = int.from_bytes(body[16:20], "big")
        height = int.from_bytes(body[20:24], "big")
        if width <= 0 or height <= 0 or width > 20_000 or height > 20_000:
            raise ValueError("Blocked data URI: image dimensions are too large")
        if width * height > 80_000_000:
            raise ValueError("Blocked data URI: image pixel count is too large")
        return URLFetcherResponse(url, body, {"Content-Type": "image/png"}, 200)


def safe_url_fetcher(allowed_dir: Path) -> RestrictedURLFetcher:
    return RestrictedURLFetcher(allowed_dir)


def _normalize_markdown_lists(text: str) -> str:
    lines = text.splitlines()
    normalized: list[str] = []
    in_fence = False
    for line in lines:
        if FENCE_PATTERN.match(line):
            in_fence = not in_fence
            normalized.append(line)
            continue
        if (
            not in_fence
            and normalized
            and LIST_ITEM_PATTERN.match(line)
            and normalized[-1].strip() != ""
            and not LIST_ITEM_PATTERN.match(normalized[-1])
            and not FENCE_PATTERN.match(normalized[-1])
        ):
            normalized.append("")
        normalized.append(line)
    return "\n".join(normalized)


def _restore_blockquote_markers(escaped_text: str) -> str:
    lines = escaped_text.splitlines()
    restored: list[str] = []
    in_fence = False
    for line in lines:
        if FENCE_PATTERN.match(line):
            in_fence = not in_fence
            restored.append(line)
            continue
        if not in_fence:
            line = BLOCKQUOTE_PREFIX_PATTERN.sub(
                lambda match: match.group(1).replace("&gt;", ">"),
                line,
            )
        restored.append(line)
    return "\n".join(restored)


def _normalize_safe_inline_tags(
    text: str,
    token_prefix: str,
) -> tuple[str, list[str]]:
    normalized = SAFE_BREAK_PATTERN.sub("  \n", text)
    underlines: list[str] = []

    def replace_underline(match: re.Match[str]) -> str:
        index = len(underlines)
        underlines.append(html.escape(match.group(1), quote=False))
        return UNDERLINE_TOKEN_TEMPLATE.format(prefix=token_prefix, index=index)

    return SAFE_UNDERLINE_PATTERN.sub(replace_underline, normalized), underlines


def _restore_underline_tags(rendered_html: str, token_prefix: str, underlines: list[str]) -> str:
    restored = rendered_html
    for index, text in enumerate(underlines):
        token = UNDERLINE_TOKEN_TEMPLATE.format(prefix=token_prefix, index=index)
        restored = restored.replace(token, f"<u>{text}</u>")
    return restored


def _unescape_code_elements(rendered_html: str) -> str:
    return CODE_ELEMENT_PATTERN.sub(
        lambda match: f"{match.group(1)}{html.unescape(match.group(2))}{match.group(3)}",
        rendered_html,
    )


def _strip_residual_markdown_markers(rendered_html: str) -> str:
    parts = HTML_TOKEN_PATTERN.split(rendered_html)
    cleaned: list[str] = []
    for index, part in enumerate(parts):
        if index % 2 == 1:
            cleaned.append(part)
            continue
        segment = RESIDUAL_BOLD_PATTERN.sub("", part)
        segment = RESIDUAL_UNDER_PATTERN.sub("", segment)
        segment = RESIDUAL_HASH_PATTERN.sub("", segment)
        cleaned.append(segment)
    return "".join(cleaned)


def _strip_duplicate_section_title(title: str, content: str) -> str:
    normalized_title = title.strip().casefold()
    if not normalized_title:
        return content
    lines = content.splitlines()
    first_non_empty = 0
    while first_non_empty < len(lines) and not lines[first_non_empty].strip():
        first_non_empty += 1
    if first_non_empty >= len(lines):
        return content
    candidate = lines[first_non_empty].strip().lstrip("#").strip("*_ ").strip()
    if candidate.casefold() != normalized_title:
        return content
    remainder = lines[first_non_empty + 1 :]
    while remainder and not remainder[0].strip():
        remainder.pop(0)
    return "\n".join(remainder)


def _extract_mermaid_blocks(text: str, token_prefix: str) -> tuple[str, list[str]]:
    blocks = iter_mermaid_blocks(text)
    if not blocks:
        return text, []
    lines = text.splitlines()
    rebuilt: list[str] = []
    sources: list[str] = []
    cursor = 0
    for index, block in enumerate(blocks):
        rebuilt.extend(lines[cursor : block.start_line])
        rebuilt.extend(["", MERMAID_TOKEN_TEMPLATE.format(token_prefix, index), ""])
        sources.append(block.source)
        cursor = block.end_line + 1
    rebuilt.extend(lines[cursor:])
    return "\n".join(rebuilt), sources


def _mermaid_figure(source: str, image: bytes | None, language: str) -> str:
    if image is not None:
        encoded = base64.b64encode(image).decode("ascii")
        return (
            '<figure class="mermaid-figure">'
            f'<img src="data:image/png;base64,{encoded}" alt="Diagram" />'
            "</figure>"
        )
    notice = (
        "Diagram tidak dapat dirender otomatis."
        if language.strip().lower().startswith(("indonesian", "bahasa", "id"))
        else "The diagram could not be rendered automatically."
    )
    return (
        '<figure class="mermaid-figure mermaid-fallback">'
        f'<pre><code class="language-mermaid">{html.escape(source)}</code></pre>'
        f"<figcaption>{notice}</figcaption>"
        "</figure>"
    )


def _inject_mermaid_figures(
    rendered: str,
    sources: list[str],
    renderer: MermaidRenderer | None,
    language: str,
    token_prefix: str,
) -> str:
    for index, source in enumerate(sources):
        normalized_source = normalize_mermaid_source(source)
        try:
            image = renderer.render(normalized_source) if renderer is not None else None
        except Exception:
            logger.warning("Mermaid rendering failed; using the code fallback", exc_info=True)
            image = None
        figure = _mermaid_figure(normalized_source, image, language)
        rendered = rendered.replace(
            f"<p>{MERMAID_TOKEN_TEMPLATE.format(token_prefix, index)}</p>",
            figure,
        )
    return rendered


def render_clean_html(
    text: str,
    mermaid_renderer: MermaidRenderer | None = None,
    language: str = "Indonesian",
) -> str:
    token_prefix = uuid4().hex.upper()
    without_mermaid, mermaid_sources = _extract_mermaid_blocks(text, token_prefix)
    normalized = _normalize_markdown_lists(without_mermaid)
    safe_inline, underlines = _normalize_safe_inline_tags(normalized, token_prefix)
    escaped = _restore_blockquote_markers(html.escape(safe_inline, quote=False))
    rendered = markdown.markdown(
        escaped,
        extensions=["fenced_code", "tables", "sane_lists", "nl2br"],
    )
    unescaped_code = _unescape_code_elements(rendered)
    sanitized_links = UNSAFE_HREF_PATTERN.sub('href="#"', unescaped_code)
    cleaned = _strip_residual_markdown_markers(sanitized_links)
    restored = _restore_underline_tags(cleaned, token_prefix, underlines)
    return _inject_mermaid_figures(
        restored,
        mermaid_sources,
        mermaid_renderer,
        language,
        token_prefix,
    )


def _write_staged_files(file_payloads: list[tuple[Path, bytes]]) -> None:
    staged: list[tuple[Path, Path]] = []
    try:
        for target, payload in file_payloads:
            with tempfile.NamedTemporaryFile(
                mode="wb",
                dir=target.parent,
                prefix=f".{target.name}.",
                delete=False,
            ) as handle:
                temp_path = Path(handle.name)
                staged.append((temp_path, target))
                handle.write(payload)
        for temp_path, target in staged:
            temp_path.replace(target)
    except Exception:
        for temp_path, _ in staged:
            temp_path.unlink(missing_ok=True)
        raise


class DocumentExporter:
    _settings: Settings
    _templates_dir: Path
    _jinja_env: Environment

    def __init__(self, settings: Settings, templates_dir: Path | None = None) -> None:
        self._settings = settings
        resolved_templates = (
            templates_dir.resolve()
            if templates_dir is not None
            else Path(__file__).resolve().parents[2] / "templates"
        )
        self._templates_dir = resolved_templates
        self._jinja_env = Environment(
            loader=FileSystemLoader(str(self._templates_dir)),
            autoescape=select_autoescape(["html", "xml"]),
        )
        self._mermaid_renderer = MermaidRenderer(
            cli_path=settings.mermaid_cli_path,
            timeout_seconds=settings.mermaid_render_timeout_seconds,
            enabled=settings.mermaid_render_enabled,
        )

    def _validate_job_id(self, job_id: str) -> None:
        if not JOB_ID_PATTERN.fullmatch(job_id):
            raise AppError(
                status_code=400,
                error_code=ErrorCode.INVALID_INPUT,
                message="Invalid job_id format; must match ^[a-zA-Z0-9_-]{1,64}$",
            )

    def _resolve_output_path(self, export_dir: Path, filename: str) -> Path:
        target = (export_dir / filename).resolve()
        if not target.is_relative_to(export_dir):
            raise AppError(
                status_code=400,
                error_code=ErrorCode.INVALID_INPUT,
                message="Resolved export path escapes export directory",
            )
        return target

    def _load_stylesheet(self) -> Markup:
        css_path = (self._templates_dir / "styles.css").resolve()
        if not css_path.is_relative_to(self._templates_dir) or not css_path.is_file():
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Export stylesheet not found",
            )
        return Markup(css_path.read_text(encoding="utf-8"))

    def compile(self, request: ExportProjectRequest) -> CompiledExport:
        self._validate_job_id(request.job_id)

        readme_filename = f"{request.job_id}_README.md"
        pdf_filename = f"{request.job_id}_proposal.pdf"
        readme_text = (
            request.technical_readme
            if request.technical_readme.endswith("\n")
            else f"{request.technical_readme}\n"
        )

        export_title = derive_work_title(request.project_title, request.business_sections)
        template_code = request.template_type.value
        pdf_download_name = safe_download_filename(export_title, f"{template_code}.pdf")
        readme_download_name = safe_download_filename(export_title, f"{template_code}_README.md")
        spec = get_template_spec(request.template_type)
        rendered_sections = [
            RenderedSection(
                section_id=section.section_id,
                title=section.title,
                html_content=Markup(
                    render_clean_html(
                        _strip_duplicate_section_title(section.title, section.content),
                        self._mermaid_renderer,
                        spec.language,
                    )
                ),
            )
            for section in request.business_sections
        ]

        try:
            template = self._jinja_env.get_template(spec.template_filename)
            stylesheet = self._load_stylesheet()
            rendered_html = template.render(
                job_id=request.job_id,
                project_title=export_title,
                sections=rendered_sections,
                stylesheet=stylesheet,
            )
            pdf_bytes = weasyprint.HTML(
                string=rendered_html,
                base_url=str(self._templates_dir),
                url_fetcher=safe_url_fetcher(self._templates_dir),
            ).write_pdf()
            if pdf_bytes is None:
                raise AppError(
                    status_code=500,
                    error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                    message="Failed to compile export PDF",
                )
        except AppError:
            raise
        except (TemplateError, OSError, ValueError) as exc:
            logger.exception("Failed to export PDF for job_id=%s", request.job_id)
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Failed to compile export PDF",
            ) from exc

        return CompiledExport(
            pdf_bytes=pdf_bytes,
            readme_bytes=readme_text.encode("utf-8"),
            pdf_filename=pdf_filename,
            readme_filename=readme_filename,
            pdf_download_name=pdf_download_name,
            readme_download_name=readme_download_name,
        )

    def export(self, request: ExportProjectRequest) -> ExportArtifacts:
        compiled = self.compile(request)
        export_dir = Path(self._settings.export_dir).resolve()
        pdf_path = self._resolve_output_path(export_dir, compiled.pdf_filename)
        readme_path = self._resolve_output_path(export_dir, compiled.readme_filename)

        try:
            export_dir.mkdir(parents=True, exist_ok=True)
            _write_staged_files(
                [
                    (pdf_path, compiled.pdf_bytes),
                    (readme_path, compiled.readme_bytes),
                ]
            )
        except AppError:
            raise
        except OSError as exc:
            logger.exception("Failed to export PDF for job_id=%s", request.job_id)
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Failed to compile export PDF",
            ) from exc

        return ExportArtifacts(
            pdf_path=pdf_path,
            readme_path=readme_path,
            pdf_filename=compiled.pdf_filename,
            readme_filename=compiled.readme_filename,
        )
