import html
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit

import markdown
import weasyprint
from jinja2 import Environment, FileSystemLoader, TemplateError, select_autoescape
from markupsafe import Markup
from weasyprint.urls import URLFetcher, URLFetcherResponse

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import get_template_spec
from app.schemas.project import ExportProjectRequest

logger = logging.getLogger(__name__)

JOB_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
LIST_ITEM_PATTERN = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+")
FENCE_PATTERN = re.compile(r"^\s*(?:```|~~~)")
HTML_TOKEN_PATTERN = re.compile(
    r"(<pre\b[^>]*>.*?</pre>|<code\b[^>]*>.*?</code>|<[^>]+>)",
    re.DOTALL,
)
UNSAFE_HREF_PATTERN = re.compile(r'href="(?:javascript|vbscript|data):[^"]*"', re.IGNORECASE)
RESIDUAL_BOLD_PATTERN = re.compile(r"\*{2,}")
RESIDUAL_UNDER_PATTERN = re.compile(r"_{2,}")
RESIDUAL_HASH_PATTERN = re.compile(r"#{2,}\s*|^#\s+", re.MULTILINE)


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
        if parsed.scheme.lower() != "file":
            raise ValueError(f"Blocked URL scheme: {parsed.scheme}")
        local_path = Path(unquote(parsed.path)).resolve()
        if not local_path.is_relative_to(self._allowed_dir):
            raise ValueError(f"Blocked local file access outside allowed directory: {local_path}")
        return super().fetch(url, headers=headers)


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


def render_clean_html(text: str) -> str:
    normalized = _normalize_markdown_lists(text)
    escaped = html.escape(normalized, quote=False)
    rendered = markdown.markdown(escaped, extensions=["extra", "sane_lists"])
    sanitized_links = UNSAFE_HREF_PATTERN.sub('href="#"', rendered)
    return _strip_residual_markdown_markers(sanitized_links)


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

    def export(self, request: ExportProjectRequest) -> ExportArtifacts:
        self._validate_job_id(request.job_id)

        export_dir = Path(self._settings.export_dir).resolve()
        export_dir.mkdir(parents=True, exist_ok=True)

        readme_filename = f"{request.job_id}_README.md"
        pdf_filename = f"{request.job_id}_proposal.pdf"
        readme_path = self._resolve_output_path(export_dir, readme_filename)
        pdf_path = self._resolve_output_path(export_dir, pdf_filename)

        readme_text = (
            request.technical_readme
            if request.technical_readme.endswith("\n")
            else f"{request.technical_readme}\n"
        )
        readme_path.write_text(readme_text, encoding="utf-8")

        spec = get_template_spec(request.template_type)
        rendered_sections = [
            RenderedSection(
                section_id=section.section_id,
                title=section.title,
                html_content=Markup(render_clean_html(section.content)),
            )
            for section in request.business_sections
        ]

        try:
            template = self._jinja_env.get_template(spec.template_filename)
            stylesheet = self._load_stylesheet()
            rendered_html = template.render(
                job_id=request.job_id,
                project_title=request.project_title,
                sections=rendered_sections,
                stylesheet=stylesheet,
            )
            weasyprint.HTML(
                string=rendered_html,
                base_url=str(self._templates_dir),
                url_fetcher=safe_url_fetcher(self._templates_dir),
            ).write_pdf(pdf_path)
        except AppError:
            raise
        except (TemplateError, OSError, ValueError) as exc:
            logger.exception("Failed to export PDF for job_id=%s", request.job_id)
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Failed to compile export PDF",
            ) from exc

        return ExportArtifacts(
            pdf_path=pdf_path,
            readme_path=readme_path,
            pdf_filename=pdf_filename,
            readme_filename=readme_filename,
        )
