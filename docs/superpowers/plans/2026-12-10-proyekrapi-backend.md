# ProyekRapi AI Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the ProyekRapi AI backend (Role 1 AI Context Engineer & Role 2 Backend Security Engineer) converting a GitHub repository and voice/text business context into a grounded technical `README.md` and formatted competition/handover proposal PDF strictly conforming to Role 3's API contract.

**Architecture:** Async FastAPI host (`http://localhost:8000/api/v1`) orchestrating a standalone FastMCP GitHub server over JSON-RPC stdio (`httpx`), gated by a two-stage `SecurityFilter` (pre-fetch path block + post-fetch secret redaction) before data reaches LangChain chunking, local ChromaDB ONNX RAG (`all-MiniLM-L6-v2`), GroqCloud STT (`whisper-large-v3-turbo`), GroqCloud synthesis & Hybrid Guardrails (`qwen/qwen3.8-27b` + `openai/gpt-oss-20b`), and Jinja2/WeasyPrint document export.

**Tech Stack:** Python 3.12 (`uv`), FastAPI, Pydantic v2, pydantic-settings, FastMCP (`mcp`), httpx, pathspec, Groq Python SDK, langchain-text-splitters, ChromaDB (built-in ONNX `all-MiniLM-L6-v2`), Jinja2, Markdown, WeasyPrint, Ruff, pytest, pytest-asyncio.

**Spec:** `.docs/spec.md` and `.docs/guide.md` (single source of truth for requirements and JSON API contracts), plus user-finalized decisions on Python 3.12 via `uv`, WeasyPrint, zero Ollama, ChromaDB local ONNX embeddings, `qwen/qwen3.8-27b` primary LLM, Ruff linting (`E`, `F`, `I`, `B`, `UP`, `FAST`), fail-fast empty `GROQ_API_KEY`, and fixed template outlines/languages.

## Global Constraints

- **Python version, tooling & linting:** Pin Python `3.12` via `uv` (`.python-version` = `3.12`); provide `requirements.txt` (including `ruff`), `pyproject.toml` with `[tool.ruff.lint] select = ["E", "F", "I", "B", "UP", "FAST"]`, and `.env.example`. Run `ruff check .` (and `ruff format --check .`) as part of verification. Drop Ollama completely.
- **Strictly comment-free Python:** All `.py` files under `app/`, `tests/`, and `scripts/` MUST contain zero `#` comments and zero docstrings, zero `print()` statements in committed code, and full PEP 484 type annotations on every function, parameter, attribute, and return type.
- **Separation of concerns:** Organize strictly under `app/api/`, `app/core/`, `app/mcp_server/`, `app/services/` (`security.py`, `stt.py`, `rag.py`, `llm.py`, `exporter.py`, `pipeline.py`), `app/schemas/`, and `templates/`.
- **Exact API contract (`.docs/guide.md`):** Base URL `/api/v1`; CORS allows `http://localhost:3000` and methods `GET`, `POST`, `OPTIONS`; uppercase modes `AUTOMATE` (`> 90.0`), `AUGMENT` (`70.0 <= score <= 90.0`), `NEEDS_INPUT` (`< 70.0`); uniform error JSON `{"error_code": "...", "message": "..."}` using `INVALID_REPO_URL` (400), `MISSING_CONTEXT` (400), `INVALID_INPUT` (400), `NOT_FOUND` (404), `RATE_LIMIT_EXCEEDED` (429), `INTERNAL_SERVER_ERROR` (500).
- **Security invariant:** `.env`, `.env.*`, `.gitignore`, `.gitignore`-matched paths, `*.pem`, `*.key`, credentials, and inline secret tokens must NEVER enter chunking, ChromaDB, or any external LLM API.
- **Config via `pydantic-settings` & fail-fast secrets:** Load `GROQ_API_KEY`, `GITHUB_TOKEN`, `EMBEDDING_PROVIDER` (default `chroma_onnx`), model IDs, `EXPORT_DIR`, `CHROMA_DIR`, `CORS_ORIGINS`, and `BASE_URL` via `app/core/config.py`. Keep `groq_api_key: str = ""` for offline unit tests, but both `STTService` and `LLMOrchestrator` MUST fail fast at call time with `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, ...)` whenever `groq_api_key` is empty and no client is injected.
- **Template outlines & languages:**
  - `GEMASTIK` (Bahasa Indonesia, formal academic/competition): 1. Judul & Ringkasan Eksekutif, 2. Latar Belakang & Rumusan Masalah, 3. Solusi & Inovasi Produk, 4. Arsitektur Sistem & Implementasi Teknis, 5. Dampak, Kelayakan, & Target SDGs, 6. Kesimpulan.
  - `NASA_SPACE_APPS` (English, concise innovation pitch): 1. Project Summary & Challenge Addressed, 2. Solution Overview & Innovation, 3. Technical Architecture & Data/Tech Stack, 4. Real-World Impact & Scalability, 5. Future Roadmap.
  - `CLIENT_HANDOVER` (Bahasa Indonesia, formal B2B/freelance): 1. Ringkasan Proyek & Ruang Lingkup Deliverables, 2. Spesifikasi Teknis & Arsitektur Sistem, 3. Panduan Deployment, Konfigurasi Environment, & Akses, 4. Struktur Repositori & Daftar Endpoint/Fitur Utama, 5. Catatan Pemeliharaan & Serah Terima.
- **Performance & PDF quality:** Target `< 45s` end-to-end for repos `< 50` code files (parallelize MCP file fetches, STT + repo ingestion, and README + business synthesis); PDF output must have consistent print margins and zero leaked raw Markdown syntax.
- **Phase 1 Gate:** Stop and wait for explicit user confirmation after completing Phase 1 (Task 1) before starting Phase 2.

## Review Focus

1. **Qwen3 `<think>` blocks or fenced Markdown around JSON outputs:** `qwen/qwen3.8-27b` often emits `<think>...</think>` or ```` ```json ```` wrappers before JSON; parser must strip them reliably instead of failing with 500 — pinned in Task 6 (`test_extract_json_handles_think_tags_and_fences`).
2. **Inline secrets inside otherwise allowed source files:** A file like `src/config.py` passing the path filter may contain hardcoded `gsk_...`, `ghp_...`, `AKIA...`, or a PEM private key block; `SecurityFilter.sanitize_content` must redact inline credentials and block private-key files before RAG/LLM — pinned in Task 2 (`test_sanitize_content_redacts_inline_secrets_and_blocks_private_key_blocks`).
3. **Path traversal via `job_id` or download `filename`:** Payloads like `job_id="../../.env"` on `/projects/export` or `GET /api/v1/downloads/..%2F.env` must be strictly rejected with `400`/`404` `ErrorResponse` and never read or write outside `EXPORT_DIR` — pinned in Task 7 (`test_export_rejects_path_traversal_job_id`) and Task 8 (`test_download_rejects_path_traversal_and_missing_file`).
4. **Raw Markdown or raw HTML pasted into `business_sections` before PDF export:** User edits containing `**bold**`, `### Subheading`, or `<script>alert(1)</script>` must render into clean PDF text with zero raw `**`/`###` tokens and escaped HTML — pinned in Task 7 (`test_export_pdf_renders_markdown_cleanly_and_escapes_html`).
5. **Upstream GitHub/Groq failures, missing `GROQ_API_KEY`, and blank context validation:** Nonexistent/private GitHub repos (`404`/`401`), GitHub/Groq `429` rate limits, empty `GROQ_API_KEY` at Groq call time, and whitespace-only `text_notes` with no `audio_file` must return uniform `{error_code, message}` JSON (`INVALID_REPO_URL`, `RATE_LIMIT_EXCEEDED`, `INTERNAL_SERVER_ERROR`, `MISSING_CONTEXT`), never FastAPI's raw `{"detail": ...}` — pinned in Task 3 (`test_github_api_error_mapping`), Task 4 (`test_stt_maps_rate_limit_to_app_error`, `test_stt_fails_fast_when_groq_api_key_missing`), Task 6 (`test_orchestrator_fails_fast_when_groq_api_key_missing`), and Task 8 (`test_generate_rejects_missing_context_with_standard_error`).

## File Structure

| Path | Responsibility |
| --- | --- |
| `.python-version`, `.gitignore`, `pyproject.toml`, `requirements.txt`, `.env.example` | Python 3.12 pin (`uv`), Ruff (`E,F,I,B,UP,FAST`) & pytest config, pinned dependencies, env template, ignore rules |
| `app/core/config.py` | `Settings` (`pydantic-settings`) and `get_settings()` |
| `app/core/exceptions.py` | `ErrorCode` enum and `AppError` carrying HTTP status + contract error code |
| `app/core/template_specs.py` | Immutable section outlines, IDs, language, and style rules per `TemplateType` |
| `app/schemas/project.py` | Exact Pydantic v2 request/response/error schemas matching `.docs/guide.md` |
| `app/services/security.py` | `SecurityFilter`: path gate (`.env`, `.gitignore`, keys, `allowed_folders`) + content secret sanitizer |
| `app/mcp_server/github_api.py` | `parse_github_url` and async `GitHubAPIClient` (`httpx`) |
| `app/mcp_server/github_server.py` | `FastMCP` stdio server exposing GitHub tree, commits, and raw file tools |
| `app/mcp_server/client.py` | `GitHubMCPClient` invoking `github_server.py` over JSON-RPC stdio |
| `app/services/stt.py` | `STTService`: audio validation (`<= 25MB`, `.mp3/.wav/.m4a`), fail-fast key guard & Groq Whisper transcription |
| `app/services/rag.py` | `RAGEngine`: LangChain `RecursiveCharacterTextSplitter` (~3000 chars) + ChromaDB ONNX (`all-MiniLM-L6-v2`) |
| `app/services/llm.py` | `LLMOrchestrator`: fail-fast key guard, Groq multi-model synthesis, Qwen JSON extraction, deterministic Hybrid Guardrails |
| `app/services/exporter.py` | `DocumentExporter`: Markdown export + HTML-safe Markdown-to-WeasyPrint PDF rendering |
| `templates/styles.css`, `templates/gemastik.html`, `templates/nasa_space_apps.html`, `templates/client_handover.html` | Rigid A4 print stylesheets and Jinja2 templates for all 3 proposal formats |
| `app/services/pipeline.py` | `ProjectPipeline`: end-to-end async orchestration enforcing security gate & parallel stages |
| `app/api/error_handlers.py` | FastAPI exception handlers enforcing uniform `ErrorResponse` JSON |
| `app/api/routes.py` | `/projects/generate`, `/projects/export`, `/downloads/{filename}`, `/health` |
| `app/main.py` | FastAPI app factory, CORS middleware, `/docs`, router & handler registration |
| `tests/test_*.py`, `scripts/smoke_test.py` | Unit, integration, and live public-repo smoke tests |

---

## Phase 1: Scaffold, Tooling, Config & Exact Schemas

### Task 1: Environment Setup, Project Layout, Config Loader & Exact API Schemas

**Files:**
- Create: `.python-version`, `.gitignore`, `pyproject.toml`, `requirements.txt`, `.env.example`
- Create: `app/__init__.py`, `app/api/__init__.py`, `app/core/__init__.py`, `app/mcp_server/__init__.py`, `app/services/__init__.py`, `app/schemas/__init__.py`
- Create: `app/core/config.py`
- Create: `app/core/exceptions.py`
- Create: `app/core/template_specs.py`
- Create: `app/schemas/project.py`
- Test: `tests/test_config_and_schemas.py`

**Interfaces:**
- Consumes: `.docs/guide.md` JSON schemas and `.docs/spec.md` rules.
- Produces:
  - `app.core.config.Settings` (`BaseSettings`), `get_settings() -> Settings`
  - `app.core.exceptions.ErrorCode(StrEnum)`, `AppError(status_code: int, error_code: ErrorCode, message: str)`
  - `app.core.template_specs.SectionSpec`, `TemplateSpec`, `TEMPLATE_SPECS: dict[TemplateType, TemplateSpec]`, `get_template_spec(template_type: TemplateType) -> TemplateSpec`
  - `app.schemas.project`: `TemplateType`, `AutonomyMode`, `SecurityReport`, `BusinessSectionOutput`, `ProjectOutputs`, `GenerateProjectResponse`, `ExportBusinessSection`, `ExportProjectRequest`, `DownloadUrls`, `ExportProjectResponse`, `ErrorResponse`

- [ ] **Step 1: Initialize git repo, Python 3.12 virtualenv via `uv`, `.gitignore`, `pyproject.toml`, `requirements.txt`, and `.env.example`**

Create:
- `.python-version`: `3.12`
- `.gitignore`: ignores `.venv/`, `__pycache__/`, `.pytest_cache/`, `.ruff_cache/`, `.env`, `data/`, `exports/`, `chroma_db/`, `*.pyc`
- `pyproject.toml`:
  ```toml
  [tool.ruff]
  target-version = "py312"
  line-length = 100

  [tool.ruff.lint]
  select = ["E", "F", "I", "B", "UP", "FAST"]

  [tool.pytest.ini_options]
  pythonpath = ["."]
  asyncio_mode = "auto"
  ```
- `requirements.txt`: pins core dependencies (`fastapi`, `uvicorn[standard]`, `python-multipart`, `pydantic>=2.7,<3`, `pydantic-settings>=2.3`, `httpx>=0.27`, `mcp>=1.3`, `groq>=0.15`, `langchain-text-splitters>=0.3`, `chromadb>=0.6`, `pathspec>=0.12`, `jinja2>=3.1`, `markdown>=3.7`, `weasyprint>=63`, `pypdf>=5.0`, `ruff>=0.8`, `pytest>=8.3`, `pytest-asyncio>=0.24`)
- `.env.example`: documents `GROQ_API_KEY`, `GITHUB_TOKEN`, `EMBEDDING_PROVIDER=chroma_onnx`, `GEMINI_API_KEY=`, `GROQ_SYNTHESIS_MODEL=qwen/qwen3.8-27b`, `GROQ_SYNTHESIS_FALLBACK_MODEL=openai/gpt-oss-120b`, `GROQ_GUARDRAIL_MODEL=openai/gpt-oss-20b`, `GROQ_STT_MODEL=whisper-large-v3-turbo`, `BASE_URL=http://localhost:8000`, `CORS_ORIGINS=http://localhost:3000`, `EXPORT_DIR=data/exports`, `CHROMA_DIR=data/chroma`.

Run: `git init && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt`
Expected: `.venv/bin/python --version` reports `Python 3.12.x`, `.venv/bin/ruff --version` succeeds, and all packages install cleanly.

- [ ] **Step 2: Write the failing test for config, exceptions, template specs, and exact `guide.md` schemas**

Create `tests/test_config_and_schemas.py`:

```python
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.core.template_specs import get_template_spec
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    DownloadUrls,
    ErrorResponse,
    ExportBusinessSection,
    ExportProjectRequest,
    ExportProjectResponse,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
    TemplateType,
)


def test_settings_defaults_without_ollama(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_key")
    monkeypatch.delenv("EMBEDDING_PROVIDER", raising=False)
    settings = Settings(_env_file=None)
    assert settings.groq_api_key == "gsk_test_key"
    assert settings.embedding_provider == "chroma_onnx"
    assert settings.groq_synthesis_model == "qwen/qwen3.8-27b"
    assert settings.groq_guardrail_model == "openai/gpt-oss-20b"
    assert settings.groq_stt_model == "whisper-large-v3-turbo"
    assert settings.cors_origins_list == ["http://localhost:3000"]


def test_generate_response_matches_guide_contract() -> None:
    payload = GenerateProjectResponse(
        job_id="job_98765abc",
        status="COMPLETED",
        overall_confidence=88.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(
            scanned_files_count=24,
            blocked_sensitive_files=[".env", ".env.local", "config/secret_key.pem"],
        ),
        audio_transcript="Transkrip contoh",
        outputs=ProjectOutputs(
            technical_readme="# ProyekRapi AI",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Judul & Ringkasan Eksekutif",
                    content="Ringkasan",
                    confidence_score=95.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
                BusinessSectionOutput(
                    section_id="sec_2",
                    title="Bab 2: Latar Belakang & Rumusan Masalah",
                    content="Latar belakang",
                    confidence_score=82.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note="Periksa kembali konfigurasi.",
                ),
            ],
        ),
    )
    dumped = payload.model_dump(mode="json")
    assert set(dumped.keys()) == {
        "job_id",
        "status",
        "overall_confidence",
        "autonomy_mode",
        "security_report",
        "audio_transcript",
        "outputs",
    }
    assert dumped["autonomy_mode"] == "AUGMENT"
    assert dumped["outputs"]["business_sections"][0]["mode"] == "AUTOMATE"
    assert dumped["outputs"]["business_sections"][0]["review_note"] is None


def test_export_request_and_response_contract() -> None:
    req = ExportProjectRequest(
        job_id="job_98765abc",
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Bab 1: Judul & Ringkasan Eksekutif",
                content="Teks final",
            )
        ],
    )
    assert req.template_type == TemplateType.GEMASTIK

    with pytest.raises(ValidationError):
        ExportProjectRequest(
            job_id="../evil",
            template_type=TemplateType.GEMASTIK,
            project_title="Bad",
            technical_readme="# Bad",
            business_sections=[
                ExportBusinessSection(section_id="sec_1", title="Bab 1", content="Isi")
            ],
        )

    resp = ExportProjectResponse(
        download_urls=DownloadUrls(
            pdf_url="http://localhost:8000/api/v1/downloads/job_98765abc_proposal.pdf",
            readme_url="http://localhost:8000/api/v1/downloads/job_98765abc_README.md",
        )
    )
    assert set(resp.model_dump(mode="json")["download_urls"].keys()) == {"pdf_url", "readme_url"}


def test_error_response_and_template_specs() -> None:
    err = AppError(400, ErrorCode.INVALID_REPO_URL, "Repo tidak ditemukan")
    body = ErrorResponse(error_code=err.error_code, message=err.message).model_dump(mode="json")
    assert body == {"error_code": "INVALID_REPO_URL", "message": "Repo tidak ditemukan"}

    gemastik = get_template_spec(TemplateType.GEMASTIK)
    nasa = get_template_spec(TemplateType.NASA_SPACE_APPS)
    handover = get_template_spec(TemplateType.CLIENT_HANDOVER)
    assert gemastik.language == "Indonesian"
    assert len(gemastik.sections) == 6
    assert nasa.language == "English"
    assert len(nasa.sections) == 5
    assert handover.language == "Indonesian"
    assert len(handover.sections) == 5
```

- [ ] **Step 3: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_config_and_schemas.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app'`

- [ ] **Step 4: Create empty `__init__.py` package files and implement `app/core/config.py`, `app/core/exceptions.py`, `app/schemas/project.py`, and `app/core/template_specs.py`**

Implement strictly comment-free Python with full type annotations:
- `app/core/config.py`: `Settings(BaseSettings)` with `model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")`, fields `groq_api_key: str = ""`, `github_token: str = ""`, `embedding_provider: Literal["chroma_onnx", "gemini"] = "chroma_onnx"`, `gemini_api_key: str = ""`, `groq_synthesis_model: str = "qwen/qwen3.8-27b"`, `groq_synthesis_fallback_model: str = "openai/gpt-oss-120b"`, `groq_guardrail_model: str = "openai/gpt-oss-20b"`, `groq_stt_model: str = "whisper-large-v3-turbo"`, `base_url: str = "http://localhost:8000"`, `cors_origins: str = "http://localhost:3000"`, `export_dir: str = "data/exports"`, `chroma_dir: str = "data/chroma"`, `max_audio_bytes: int = 25 * 1024 * 1024`, property `cors_origins_list -> list[str]`, and `@lru_cache def get_settings() -> Settings`.
- `app/core/exceptions.py`: `ErrorCode(StrEnum)` with `INVALID_REPO_URL`, `MISSING_CONTEXT`, `INVALID_INPUT`, `NOT_FOUND`, `RATE_LIMIT_EXCEEDED`, `INTERNAL_SERVER_ERROR`, and `AppError(Exception)` storing `status_code`, `error_code`, `message`.
- `app/schemas/project.py`: exact Pydantic v2 models matching `.docs/guide.md`, with `TemplateType(StrEnum)` (`GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`), `AutonomyMode(StrEnum)` (`AUTOMATE`, `AUGMENT`, `NEEDS_INPUT`), `ExportProjectRequest.job_id` constrained to `pattern=r"^[a-zA-Z0-9_-]{1,64}$"` and `business_sections` `min_length=1`.
- `app/core/template_specs.py`: frozen dataclasses `SectionSpec(section_id, title, guidance)` and `TemplateSpec(template_type, display_name, language, tone, template_filename, sections)` with the exact 6 GEMASTIK, 5 NASA Space Apps, and 5 Client Handover sections from Global Constraints.

- [ ] **Step 5: Run tests and Ruff to verify Phase 1 passes**

Run: `.venv/bin/pytest tests/test_config_and_schemas.py -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: 4 passed, `ruff check` and `ruff format --check` exit 0

- [ ] **Step 6: Commit Phase 1 and PAUSE for user confirmation**

```bash
git add .python-version .gitignore pyproject.toml requirements.txt .env.example app/ tests/test_config_and_schemas.py
git commit -m "feat: scaffold phase 1 project layout, config loader, and exact API schemas"
```

> **PHASE 1 GATE:** Stop execution here and present the Phase 1 scaffold, config, and schemas to the user. Wait for explicit confirmation before starting Phase 2.

---

## Phase 2: Security Filter Layer & FastMCP GitHub Server

### Task 2: Hardcoded Security Filter (`SecurityFilter`)

**Files:**
- Create: `app/services/security.py`
- Test: `tests/test_security.py`

**Interfaces:**
- Consumes: `pathspec` (`GitIgnoreSpec` / `PathSpec.from_lines("gitwildmatch", ...)`).
- Produces:
  - `app.services.security.PathFilterResult(allowed_paths: list[str], blocked_sensitive_files: list[str], excluded_by_folder: list[str], skipped_non_text: list[str])`
  - `app.services.security.ContentSanitizeResult(safe_files: dict[str, str], newly_blocked_files: list[str], redacted_secret_count: int)`
  - `app.services.security.SecurityFilter` with methods:
    - `filter_paths(repo_paths: list[str], gitignore_content: str | None = None, allowed_folders: list[str] | None = None, file_sizes: dict[str, int] | None = None) -> PathFilterResult`
    - `sanitize_content(path: str, content: str) -> tuple[str | None, int]`
    - `sanitize_files(files: dict[str, str]) -> ContentSanitizeResult`
    - `parse_allowed_folders(raw: str | None) -> list[str]`

- [ ] **Step 1: Write the failing security tests covering path blocking, `.gitignore`, folder isolation, and inline secret sanitization**

Create `tests/test_security.py`:

```python
from app.services.security import SecurityFilter


def test_filter_paths_blocks_env_keys_secrets_and_gitignore_entries() -> None:
    security = SecurityFilter()
    repo_paths = [
        ".env",
        ".env.local",
        "backend/.env.production",
        ".gitignore",
        "config/secret_key.pem",
        "certs/private.key",
        "secrets/firebase-adminsdk-abc.json",
        "internal_notes/ignored_secret.txt",
        "src/main.py",
        "package.json",
        "node_modules/pkg/index.js",
        "assets/logo.png",
    ]
    gitignore = "internal_notes/\n*.log\n"
    result = security.filter_paths(repo_paths, gitignore_content=gitignore)

    assert "src/main.py" in result.allowed_paths
    assert "package.json" in result.allowed_paths
    assert "node_modules/pkg/index.js" not in result.allowed_paths
    assert "assets/logo.png" not in result.allowed_paths

    expected_blocked = {
        ".env",
        ".env.local",
        "backend/.env.production",
        ".gitignore",
        "config/secret_key.pem",
        "certs/private.key",
        "secrets/firebase-adminsdk-abc.json",
        "internal_notes/ignored_secret.txt",
    }
    assert expected_blocked.issubset(set(result.blocked_sensitive_files))
    assert expected_blocked.isdisjoint(set(result.allowed_paths))


def test_filter_paths_enforces_allowed_folders_isolation() -> None:
    security = SecurityFilter()
    repo_paths = ["src/app.py", "app/routes.py", "private/notes.md", "pyproject.toml"]
    result = security.filter_paths(repo_paths, allowed_folders=["src", "app"])
    assert set(result.allowed_paths) == {"src/app.py", "app/routes.py"}
    assert "private/notes.md" in result.excluded_by_folder
    assert "pyproject.toml" in result.excluded_by_folder


def test_sanitize_content_redacts_inline_secrets_and_blocks_private_key_blocks() -> None:
    security = SecurityFilter()
    files = {
        "src/config.py": (
            'GROQ_API_KEY = "gsk_1234567890abcdef1234567890abcdef"\n'
            'GITHUB_TOKEN = "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"\n'
            'AWS_KEY = "AKIAIOSFODNN7EXAMPLE"\n'
            'DB_URL = "postgres://admin:supersecretpass@db.internal:5432/prod"\n'
            'APP_NAME = "ProyekRapi"\n'
        ),
        "src/embedded_key.txt": (
            "-----BEGIN RSA PRIVATE KEY-----\n"
            "MIIEowIBAAKCAQEA1234567890\n"
            "-----END RSA PRIVATE KEY-----\n"
        ),
    }
    result = security.sanitize_files(files)
    assert "src/embedded_key.txt" in result.newly_blocked_files
    assert "src/embedded_key.txt" not in result.safe_files

    sanitized = result.safe_files["src/config.py"]
    assert "gsk_1234567890" not in sanitized
    assert "ghp_ABCDEF" not in sanitized
    assert "AKIAIOSFODNN7EXAMPLE" not in sanitized
    assert "supersecretpass" not in sanitized
    assert "[REDACTED_SECRET]" in sanitized
    assert 'APP_NAME = "ProyekRapi"' in sanitized
    assert result.redacted_secret_count >= 4
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_security.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.security'`

- [ ] **Step 3: Implement `SecurityFilter` in `app/services/security.py`**

Implement strictly comment-free, fully typed `SecurityFilter`:
- Hardcoded sensitive filename/extension/path rules: `.env`, `.env.*`, `*.env`, `.gitignore`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `id_rsa*`, `id_ed25519*`, `.npmrc`, `.pypirc`, `.netrc`, `.htpasswd`, any segment matching `secret`, `secrets`, `credential`, `credentials`, `service_account`, `firebase-adminsdk`, `.aws`, `.ssh`.
- Parse `.gitignore` using `pathspec.PathSpec.from_lines("gitwildmatch", ...)` (ignoring blank lines and `#` lines); treat `.gitignore` matches as blocked sensitive paths (excluding obvious build/vendor directories like `node_modules/`, `dist/`, `build/`, `.next/`, `__pycache__/`, `.venv/` which go to `skipped_non_text` instead so the security badge reports genuinely sensitive files accurately).
- Enforce `allowed_folders` prefix check after normalizing leading/trailing `/`.
- Skip non-text binary extensions (`.png`, `.jpg`, `.jpeg`, `.gif`, `.ico`, `.svg`, `.pdf`, `.zip`, `.tar`, `.gz`, `.woff`, `.woff2`, `.ttf`, `.mp3`, `.wav`, `.m4a`, `.mp4`, `.pyc`, `.so`, `.exe`, `.lock`) and oversized files (`> 150_000` bytes).
- Order `allowed_paths` deterministically: root/manifest/deployment configs (`package.json`, `requirements.txt`, `pyproject.toml`, `Dockerfile`, `docker-compose*`, `vercel.json`, `Makefile`, `README.md`) first, then remaining source paths sorted alphabetically, capped at `max_files = 60` for `< 45s` NFR.
- `sanitize_content`: if PEM private-key block regex matches (`-----BEGIN [A-Z ]*PRIVATE KEY-----`), return `(None, 1)` to drop the file completely into `newly_blocked_files`; otherwise apply compiled regexes for Groq (`gsk_[A-Za-z0-9]{16,}`), GitHub (`(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}` and `github_pat_[A-Za-z0-9_]{20,}`), OpenAI (`sk-[A-Za-z0-9_-]{20,}`), AWS (`AKIA[0-9A-Z]{16}`), credentialed URI (`(?:postgres|postgresql|mysql|mongodb|redis)://[^:\s]+:[^@\s]+@`), and inline secret/password/token assignments (`(?i)(api_key|secret_key|access_token|private_key|password|passwd|client_secret)\s*[:=]\s*["'][^"']{6,}["']`), replacing secrets with `[REDACTED_SECRET]`.

- [ ] **Step 4: Run tests and Ruff to verify `SecurityFilter` passes**

Run: `.venv/bin/pytest tests/test_security.py -v && .venv/bin/ruff check .`
Expected: 3 passed, `ruff check` exits 0

- [ ] **Step 5: Commit Task 2**

```bash
git add app/services/security.py tests/test_security.py
git commit -m "feat: add hardcoded SecurityFilter for sensitive files and inline secrets"
```

---

### Task 3: GitHub REST Client, FastMCP Stdio Server & Async MCP Client Bridge

**Files:**
- Create: `app/mcp_server/github_api.py`
- Create: `app/mcp_server/github_server.py`
- Create: `app/mcp_server/client.py`
- Test: `tests/test_github_mcp.py`

**Interfaces:**
- Consumes: `app.core.exceptions.AppError`, `ErrorCode`, `app.core.config.Settings`.
- Produces:
  - `app.mcp_server.github_api`: `RepoCoordinates(owner: str, repo: str)`, `RepoTreePayload(owner: str, repo: str, default_branch: str, description: str, language: str, topics: list[str], files: list[dict[str, object]])`, `CommitSummary(sha: str, message: str, author: str, date: str)`, `parse_github_url(repo_url: str) -> RepoCoordinates`, `GitHubAPIClient` (`get_repo_tree`, `get_recent_commits`, `get_file_contents`)
  - `app.mcp_server.github_server`: `mcp: FastMCP` with stdio tools `get_repo_tree`, `get_recent_commits`, `get_file_contents`
  - `app.mcp_server.client.GitHubMCPClient` with async context manager (`__aenter__`/`__aexit__`) and typed methods `get_repo_tree(owner: str, repo: str) -> RepoTreePayload`, `get_recent_commits(owner: str, repo: str, limit: int = 10) -> list[CommitSummary]`, `get_file_contents(owner: str, repo: str, paths: list[str], ref: str) -> dict[str, str]`

- [ ] **Step 1: Write the failing tests for URL parsing, GitHub API client + error mapping, and FastMCP JSON-RPC stdio round-trip**

Create `tests/test_github_mcp.py`:

```python
import httpx
import pytest

from app.core.exceptions import AppError, ErrorCode
from app.mcp_server.client import GitHubMCPClient
from app.mcp_server.github_api import GitHubAPIClient, parse_github_url


def test_parse_github_url_accepts_valid_and_rejects_invalid() -> None:
    coords = parse_github_url("https://github.com/octocat/Hello-World.git")
    assert coords.owner == "octocat"
    assert coords.repo == "Hello-World"

    coords_slash = parse_github_url("https://github.com/octocat/Hello-World/")
    assert coords_slash.repo == "Hello-World"

    for bad in ["https://gitlab.com/a/b", "not-a-url", "https://github.com/only-owner"]:
        with pytest.raises(AppError) as exc_info:
            parse_github_url(bad)
        assert exc_info.value.status_code == 400
        assert exc_info.value.error_code == ErrorCode.INVALID_REPO_URL


@pytest.mark.asyncio
async def test_github_api_client_fetches_tree_commits_and_files() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/repos/acme/demo":
            return httpx.Response(
                200,
                json={
                    "default_branch": "main",
                    "description": "Demo repo",
                    "language": "Python",
                    "topics": ["fastapi"],
                },
            )
        if path == "/repos/acme/demo/git/trees/main":
            return httpx.Response(
                200,
                json={
                    "tree": [
                        {"path": "src/main.py", "type": "blob", "size": 120},
                        {"path": "src", "type": "tree"},
                        {"path": ".env", "type": "blob", "size": 40},
                    ]
                },
            )
        if path == "/repos/acme/demo/commits":
            return httpx.Response(
                200,
                json=[
                    {
                        "sha": "abc1234",
                        "commit": {
                            "message": "Initial commit",
                            "author": {"name": "Dev", "date": "2026-01-01T00:00:00Z"},
                        },
                    }
                ],
            )
        if path == "/repos/acme/demo/contents/src/main.py":
            return httpx.Response(200, text="print('hello')")
        return httpx.Response(404, json={"message": "Not Found"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        tree = await client.get_repo_tree("acme", "demo")
        assert tree.default_branch == "main"
        assert [f["path"] for f in tree.files] == ["src/main.py", ".env"]
        commits = await client.get_recent_commits("acme", "demo", limit=5)
        assert commits[0].sha == "abc1234"
        files = await client.get_file_contents("acme", "demo", ["src/main.py"], ref="main")
        assert files == {"src/main.py": "print('hello')"}


@pytest.mark.asyncio
async def test_github_api_error_mapping() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "missing" in request.url.path:
            return httpx.Response(404, json={"message": "Not Found"})
        return httpx.Response(
            403,
            headers={"X-RateLimit-Remaining": "0"},
            json={"message": "API rate limit exceeded"},
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        with pytest.raises(AppError) as not_found:
            await client.get_repo_tree("acme", "missing")
        assert not_found.value.status_code == 400
        assert not_found.value.error_code == ErrorCode.INVALID_REPO_URL

        with pytest.raises(AppError) as rate_limited:
            await client.get_repo_tree("acme", "throttled")
        assert rate_limited.value.status_code == 429
        assert rate_limited.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_mcp_stdio_server_lists_expected_tools() -> None:
    async with GitHubMCPClient() as mcp_client:
        tool_names = await mcp_client.list_tool_names()
    assert {"get_repo_tree", "get_recent_commits", "get_file_contents"}.issubset(set(tool_names))
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_github_mcp.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.mcp_server.client'`

- [ ] **Step 3: Implement `app/mcp_server/github_api.py`, `app/mcp_server/github_server.py`, and `app/mcp_server/client.py`**

Implement strictly comment-free, fully typed modules:
- `app/mcp_server/github_api.py`:
  - `parse_github_url(repo_url: str) -> RepoCoordinates`: accepts `https://github.com/{owner}/{repo}` (optional `.git` suffix or trailing `/`, rejects extra query/invalid host/missing segments with `AppError(400, ErrorCode.INVALID_REPO_URL, ...)`).
  - `GitHubAPIClient(token: str = "", http_client: httpx.AsyncClient | None = None)`: attaches `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: ProyekRapi-AI`, and optional `Authorization: Bearer {token}`. Maps `401`/`404` -> `AppError(400, ErrorCode.INVALID_REPO_URL, ...)`, `429` or `403` with `X-RateLimit-Remaining == "0"` or `"rate limit"` in body -> `AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED, ...)`, other `403` -> `AppError(400, ErrorCode.INVALID_REPO_URL, ...)`. Fetches files concurrently with `asyncio.Semaphore(8)` using `Accept: application/vnd.github.raw+json`.
- `app/mcp_server/github_server.py`:
  - `mcp = FastMCP("proyekrapi-github")` exposing async tools `get_repo_tree`, `get_recent_commits`, and `get_file_contents`. Each tool catches `AppError` and returns structured JSON `{"error": {"status_code": ..., "error_code": ..., "message": ...}}` so error fidelity survives JSON-RPC stdio transport; `if __name__ == "__main__": mcp.run(transport="stdio")`.
- `app/mcp_server/client.py`:
  - `GitHubMCPClient(github_token: str = "", python_executable: str = sys.executable)`: spawns `python -m app.mcp_server.github_server` over `mcp.client.stdio.stdio_client(StdioServerParameters(...))` with `GITHUB_TOKEN` forwarded in env, parses tool JSON responses, and re-raises `AppError` when `"error"` is returned.

- [ ] **Step 4: Run tests and Ruff to verify Task 3 passes**

Run: `.venv/bin/pytest tests/test_github_mcp.py -v && .venv/bin/ruff check .`
Expected: 4 passed (including live stdio MCP handshake), `ruff check` exits 0

- [ ] **Step 5: Commit Task 3**

```bash
git add app/mcp_server/ tests/test_github_mcp.py
git commit -m "feat: implement FastMCP GitHub stdio server, httpx REST client, and MCP client bridge"
```

---

## Phase 3: Speech-to-Text (`STTService`) & RAG Engine (`RAGEngine`)

### Task 4: Groq Whisper Speech-to-Text Service (`STTService`)

**Files:**
- Create: `app/services/stt.py`
- Test: `tests/test_stt.py`

**Interfaces:**
- Consumes: `app.core.config.Settings`, `app.core.exceptions.AppError`, `ErrorCode`, `groq.AsyncGroq`.
- Produces:
  - `app.services.stt.STTService(settings: Settings, client: AsyncGroq | None = None)` with `async def transcribe(filename: str, content: bytes) -> str`

- [ ] **Step 1: Write the failing unit tests for `STTService`**

Create `tests/test_stt.py`:

```python
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from groq import RateLimitError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.services.stt import STTService


@pytest.mark.asyncio
async def test_stt_transcribes_valid_audio() -> None:
    mock_client = SimpleNamespace(
        audio=SimpleNamespace(
            transcriptions=SimpleNamespace(
                create=AsyncMock(return_value=SimpleNamespace(text="  Memo produk ProyekRapi  "))
            )
        )
    )
    service = STTService(settings=Settings(_env_file=None, groq_api_key="gsk_test"), client=mock_client)
    transcript = await service.transcribe("interview.m4a", b"fake-audio-bytes")
    assert transcript == "Memo produk ProyekRapi"
    call_kwargs = mock_client.audio.transcriptions.create.await_args.kwargs
    assert call_kwargs["model"] == "whisper-large-v3-turbo"


@pytest.mark.asyncio
async def test_stt_rejects_bad_extension_empty_and_oversized_files() -> None:
    service = STTService(settings=Settings(_env_file=None, groq_api_key="gsk_test"))
    with pytest.raises(AppError) as bad_ext:
        await service.transcribe("notes.ogg", b"abc")
    assert bad_ext.value.status_code == 400
    assert bad_ext.value.error_code == ErrorCode.INVALID_INPUT

    with pytest.raises(AppError) as empty_file:
        await service.transcribe("memo.mp3", b"")
    assert empty_file.value.status_code == 400
    assert empty_file.value.error_code == ErrorCode.INVALID_INPUT

    with pytest.raises(AppError) as too_large:
        await service.transcribe("memo.wav", b"x" * (25 * 1024 * 1024 + 1))
    assert too_large.value.status_code == 400
    assert too_large.value.error_code == ErrorCode.INVALID_INPUT


@pytest.mark.asyncio
async def test_stt_maps_rate_limit_to_app_error() -> None:
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/audio/transcriptions")
    response = httpx.Response(429, request=request)
    mock_client = SimpleNamespace(
        audio=SimpleNamespace(
            transcriptions=SimpleNamespace(
                create=AsyncMock(side_effect=RateLimitError("rate limited", response=response, body=None))
            )
        )
    )
    service = STTService(settings=Settings(_env_file=None, groq_api_key="gsk_test"), client=mock_client)
    with pytest.raises(AppError) as exc_info:
        await service.transcribe("memo.mp3", b"audio")
    assert exc_info.value.status_code == 429
    assert exc_info.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_stt_fails_fast_when_groq_api_key_missing() -> None:
    service = STTService(settings=Settings(_env_file=None, groq_api_key=""))
    with pytest.raises(AppError) as exc_info:
        await service.transcribe("memo.mp3", b"audio")
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_stt.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.stt'`

- [ ] **Step 3: Implement `STTService` in `app/services/stt.py`**

Implement strictly comment-free `STTService`:
- Allowed extensions: `{".mp3", ".wav", ".m4a"}` (case-insensitive via `Path(filename).suffix.lower()`).
- Reject empty bytes or bytes `> settings.max_audio_bytes` with `AppError(400, ErrorCode.INVALID_INPUT, ...)`.
- Fail fast at call time inside `_get_client()`: when no injected client is present and `self._settings.groq_api_key.strip() == ""`, immediately raise `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "GROQ_API_KEY is not configured.")` before touching the Groq SDK; otherwise lazy-initialize `AsyncGroq(api_key=settings.groq_api_key)` and call `audio.transcriptions.create(file=(filename, content), model=settings.groq_stt_model)`.
- Catch `groq.RateLimitError` -> `AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED, ...)`, generic `groq.APIError` -> `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, ...)`.

- [ ] **Step 4: Run tests and Ruff to verify Task 4 passes**

Run: `.venv/bin/pytest tests/test_stt.py -v && .venv/bin/ruff check .`
Expected: 4 passed, `ruff check` exits 0

- [ ] **Step 5: Commit Task 4**

```bash
git add app/services/stt.py tests/test_stt.py
git commit -m "feat: implement Groq Whisper STTService with format and size guardrails"
```

---

### Task 5: LangChain Chunker & ChromaDB Local ONNX RAG Engine (`RAGEngine`)

**Files:**
- Create: `app/services/rag.py`
- Test: `tests/test_rag.py`

**Interfaces:**
- Consumes: `app.core.config.Settings`, `langchain_text_splitters.RecursiveCharacterTextSplitter`, `chromadb`.
- Produces:
  - `app.services.rag.RetrievedChunk(source: str, kind: str, content: str, distance: float)`
  - `app.services.rag.RAGEngine(settings: Settings)` with methods:
    - `chunk_text(text: str) -> list[str]`
    - `index_project(job_id: str, safe_files: dict[str, str], repo_summary: str, business_context: str) -> int`
    - `query(job_id: str, query_text: str, top_k: int = 6, kinds: list[str] | None = None) -> list[RetrievedChunk]`
    - `cleanup_collection(job_id: str) -> None`

- [ ] **Step 1: Write the failing tests for chunking (~3000 chars with overlap), local ONNX ChromaDB indexing, retrieval, isolation, and cleanup**

Create `tests/test_rag.py`:

```python
from pathlib import Path

from app.core.config import Settings
from app.services.rag import RAGEngine


def test_chunk_text_splits_around_3000_chars_with_overlap(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, chroma_dir=str(tmp_path / "chroma"))
    engine = RAGEngine(settings=settings)
    long_code = "\n".join(f"def function_{i}(): return {i} * 2" for i in range(400))
    chunks = engine.chunk_text(long_code)
    assert len(chunks) >= 3
    assert all(len(chunk) <= 3000 for chunk in chunks)
    assert chunks[0][-100:] in chunks[1]


def test_index_query_isolation_and_cleanup_with_local_onnx(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, chroma_dir=str(tmp_path / "chroma"), embedding_provider="chroma_onnx")
    engine = RAGEngine(settings=settings)

    indexed = engine.index_project(
        job_id="job_alpha",
        safe_files={
            "app/auth.py": "def verify_jwt_token(token: str) -> bool: return token.startswith('valid_')",
            "app/billing.py": "def calculate_invoice_total(items: list[float]) -> float: return sum(items)",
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

    hits = engine.query("job_alpha", "JWT authentication token verification", top_k=2, kinds=["code"])
    assert len(hits) >= 1
    assert hits[0].source == "app/auth.py"
    assert all(hit.source != "app/weather.py" for hit in hits)

    engine.cleanup_collection("job_alpha")
    engine.cleanup_collection("job_beta")
    assert engine.query("job_alpha", "JWT", top_k=2) == []
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_rag.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.rag'`

- [ ] **Step 3: Implement `RAGEngine` in `app/services/rag.py`**

Implement strictly comment-free `RAGEngine`:
- Splitter: `RecursiveCharacterTextSplitter(chunk_size=3000, chunk_overlap=300)`.
- ChromaDB client: `chromadb.PersistentClient(path=settings.chroma_dir)` with per-job collection name `f"proyekrapi_{job_id}"`.
- Embedding function builder:
  - `"chroma_onnx"` (default): `chromadb.utils.embedding_functions.DefaultEmbeddingFunction()` (ChromaDB built-in local ONNX `all-MiniLM-L6-v2`).
  - `"gemini"`: lightweight `EmbeddingFunction` subclass posting to Gemini `text-embedding-004` (`https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents`) when `settings.gemini_api_key` is set.
- `index_project`: chunks each safe file, repo summary, and business context; skips blank chunks; upserts with deterministic IDs and metadata `{"source": source, "kind": kind}` (`"code"`, `"metadata"`, `"context"`).
- `query`: returns `[]` if collection does not exist or is empty; applies Chroma `where={"kind": {"$in": kinds}}` when `kinds` is provided; caps `n_results` to `min(top_k, count)`.
- `cleanup_collection`: safely deletes collection if present, ignoring `NotFoundError`/`ValueError`.

- [ ] **Step 4: Run tests and Ruff to verify Task 5 passes**

Run: `.venv/bin/pytest tests/test_rag.py -v && .venv/bin/ruff check .`
Expected: 2 passed (first run downloads Chroma's ~80MB local ONNX `all-MiniLM-L6-v2` model once and caches it locally), `ruff check` exits 0

- [ ] **Step 5: Commit Task 5**

```bash
git add app/services/rag.py tests/test_rag.py
git commit -m "feat: implement RAGEngine with LangChain 3000-char chunker and ChromaDB ONNX"
```

---

## Phase 4: LLM Orchestrator (Hybrid Guardrails) & Document Exporter

### Task 6: Groq Multi-Model `LLMOrchestrator` & Deterministic Hybrid Guardrails

**Files:**
- Create: `app/services/llm.py`
- Test: `tests/test_llm.py`

**Interfaces:**
- Consumes: `app.core.config.Settings`, `app.core.template_specs.TemplateSpec`, `get_template_spec`, `app.core.exceptions.AppError`, `ErrorCode`, `app.schemas.project` (`AutonomyMode`, `BusinessSectionOutput`, `ProjectOutputs`, `TemplateType`), `app.services.rag.RetrievedChunk`.
- Produces:
  - `app.services.llm.extract_json_object(raw_text: str) -> dict[str, object]`
  - `app.services.llm.apply_hybrid_guardrails(sections: list[dict[str, object]], language: str) -> tuple[list[BusinessSectionOutput], float, AutonomyMode]`
  - `app.services.llm.LLMOrchestrator(settings: Settings, client: AsyncGroq | None = None)` with:
    - `async def generate_outputs(template_type: TemplateType, repo_summary: str, business_context: str, readme_chunks: list[RetrievedChunk], section_chunks: dict[str, list[RetrievedChunk]]) -> tuple[ProjectOutputs, float, AutonomyMode]`

- [ ] **Step 1: Write the failing tests for Qwen `<think>` JSON extraction, guardrail boundary rules, aggregate autonomy mode, failover, and rate-limit mapping**

Create `tests/test_llm.py`:

```python
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from groq import APIStatusError, RateLimitError

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import AutonomyMode, TemplateType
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


def test_hybrid_guardrails_boundaries_and_aggregate_mode() -> None:
    sections, overall, mode = apply_hybrid_guardrails(
        [
            {"section_id": "sec_1", "title": "A", "content": "x", "confidence_score": 90.1, "review_note": "ignored"},
            {"section_id": "sec_2", "title": "B", "content": "y", "confidence_score": 90.0, "review_note": ""},
            {"section_id": "sec_3", "title": "C", "content": "z", "confidence_score": 70.0, "review_note": "Verify"},
            {"section_id": "sec_4", "title": "D", "content": "w", "confidence_score": 69.9, "review_note": None},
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
            {"section_id": "sec_1", "title": "A", "content": "x", "confidence_score": 95.0, "review_note": None},
            {"section_id": "sec_2", "title": "B", "content": "y", "confidence_score": 93.0, "review_note": None},
        ],
        language="Indonesian",
    )
    assert overall_high == 94.0
    assert mode_high == AutonomyMode.AUTOMATE
    assert all(s.mode == AutonomyMode.AUTOMATE for s in all_high)


@pytest.mark.asyncio
async def test_orchestrator_dual_output_and_fallback_model() -> None:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    bad_resp = httpx.Response(503, request=req)
    called_models: list[str] = []

    async def fake_create(**kwargs: object) -> object:
        model = str(kwargs["model"])
        called_models.append(model)
        messages = kwargs["messages"]
        user_msg = str(messages[-1]["content"])
        if model == "qwen/qwen3.8-27b" and len(called_models) == 1:
            raise APIStatusError("unavailable", response=bad_resp, body=None)
        if "README.md" in user_msg:
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="# ProyekRapi\n\n## Stack\n- FastAPI"))]
            )
        if "confidence_score" in user_msg:
            scores = {
                "evaluations": [
                    {"section_id": f"sec_{i}", "confidence_score": 92.0 if i == 1 else 84.0, "review_note": None if i == 1 else "Cek detail."}
                    for i in range(1, 6)
                ]
            }
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(scores)))])
        draft = {
            "sections": [
                {"section_id": f"sec_{i}", "content": f"Draft content for section {i}."}
                for i in range(1, 6)
            ]
        }
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=f"<think>ok</think>{json.dumps(draft)}"))])

    mock_client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=AsyncMock(side_effect=fake_create))))
    orchestrator = LLMOrchestrator(settings=Settings(_env_file=None, groq_api_key="gsk_test"), client=mock_client)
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
    orchestrator = LLMOrchestrator(settings=Settings(_env_file=None, groq_api_key="gsk_test"), client=mock_client)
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_llm.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.llm'`

- [ ] **Step 3: Implement `LLMOrchestrator` and `apply_hybrid_guardrails` in `app/services/llm.py`**

Implement strictly comment-free `app/services/llm.py`:
- `extract_json_object(raw_text: str) -> dict[str, object]`: strips `<think>...</think>` (`re.DOTALL`), strips Markdown code fences (` ```json ... ``` `), parses JSON, and falls back to locating the outermost `{...}` span if leading/trailing prose exists.
- `apply_hybrid_guardrails`: clamps scores to `[0.0, 100.0]` rounded to 1 decimal; assigns `AUTOMATE` (`> 90.0`, forces `review_note = None`), `AUGMENT` (`70.0 <= score <= 90.0`, guarantees non-empty `review_note`), `NEEDS_INPUT` (`< 70.0`, guarantees non-empty `review_note`); computes `overall_confidence = round(mean, 1)` and aggregate `autonomy_mode` (`NEEDS_INPUT` if any section is `NEEDS_INPUT`, else `AUGMENT` if any section is `AUGMENT`, else `AUTOMATE`).
- `LLMOrchestrator`:
  - Fail fast at call time inside `_get_client()`: when no injected client is present and `self._settings.groq_api_key.strip() == ""`, immediately raise `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "GROQ_API_KEY is not configured.")` before touching the Groq SDK.
  - Helper `_complete(messages, primary_model, fallback_model, json_mode)` retries once on `fallback_model` when `APIStatusError` / `APIConnectionError` occurs; always converts `RateLimitError` immediately into `AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED, ...)`.
  - Runs technical `README.md` synthesis (prompt explicitly references `README.md`) and template-constrained business section synthesis concurrently via `asyncio.gather` using `settings.groq_synthesis_model` (`qwen/qwen3.8-27b`) with fallback `settings.groq_synthesis_fallback_model` (`openai/gpt-oss-120b`).
  - Pins exact `section_id` and `title` from `get_template_spec(template_type)` (never lets LLM rename or omit required chapters).
  - Runs confidence scoring (prompt explicitly requests JSON with `evaluations` containing `section_id`, `confidence_score`, and `review_note`) via `settings.groq_guardrail_model` (`openai/gpt-oss-20b`, fallback `settings.groq_synthesis_model`) with `json_mode=True`, then passes raw scores through `apply_hybrid_guardrails`.

- [ ] **Step 4: Run tests and Ruff to verify Task 6 passes**

Run: `.venv/bin/pytest tests/test_llm.py -v && .venv/bin/ruff check .`
Expected: 5 passed, `ruff check` exits 0

- [ ] **Step 5: Commit Task 6**

```bash
git add app/services/llm.py tests/test_llm.py
git commit -m "feat: implement Groq LLMOrchestrator with multi-model fallback and Hybrid Guardrails"
```

---

### Task 7: Deterministic `DocumentExporter` (Markdown + WeasyPrint PDF Templates)

**Files:**
- Create: `templates/styles.css`
- Create: `templates/gemastik.html`
- Create: `templates/nasa_space_apps.html`
- Create: `templates/client_handover.html`
- Create: `app/services/exporter.py`
- Test: `tests/test_exporter.py`

**Interfaces:**
- Consumes: `app.core.config.Settings`, `app.core.exceptions.AppError`, `ErrorCode`, `app.core.template_specs.get_template_spec`, `app.schemas.project` (`ExportProjectRequest`, `TemplateType`).
- Produces:
  - `app.services.exporter.ExportArtifacts(pdf_path: Path, readme_path: Path, pdf_filename: str, readme_filename: str)`
  - `app.services.exporter.render_clean_html(text: str) -> str`
  - `app.services.exporter.DocumentExporter(settings: Settings, templates_dir: Path | None = None)` with `export(request: ExportProjectRequest) -> ExportArtifacts`

- [ ] **Step 1: Write the failing tests for all 3 PDF templates, Markdown cleanup/HTML escaping, README output, and path-traversal defense**

Create `tests/test_exporter.py`:

```python
from pathlib import Path

import pytest
from pypdf import PdfReader

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.schemas.project import ExportBusinessSection, ExportProjectRequest, TemplateType
from app.services.exporter import DocumentExporter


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
                content="### Overview\nUses **telemetry** and `FastAPI`.\n- Item A\n- <script>alert('xss')</script>",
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_exporter.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.exporter'`

- [ ] **Step 3: Create `templates/styles.css`, `templates/gemastik.html`, `templates/nasa_space_apps.html`, `templates/client_handover.html`, and implement `app/services/exporter.py`**

- `templates/styles.css`: A4 `@page` rules with consistent margins (`2.5cm` academic layout for `.doc-gemastik`, `2cm` clean layout for `.doc-nasa` and `.doc-handover`), running page header & `Page counter(page) / counter(pages)` footer, clean typography, `page-break-inside: avoid` on headings/cards, styled code spans and bullet lists.
- `templates/gemastik.html`: header badge `PROPOSAL GEMASTIK`, formal academic Indonesian cover banner, structured numbered chapters.
- `templates/nasa_space_apps.html`: header badge `NASA SPACE APPS CHALLENGE`, crisp dark-navy accent pitch banner, scannable innovation sections.
- `templates/client_handover.html`: header badge `DOKUMEN SERAH TERIMA PROYEK`, formal B2B handover metadata block and structured deliverables chapters.
- `app/services/exporter.py`:
  - Validates `job_id` against `^[a-zA-Z0-9_-]{1,64}$` and verifies resolved output paths stay strictly under `export_dir.resolve()`.
  - `render_clean_html(text: str) -> str`: escapes raw HTML via `html.escape(text, quote=False)`, converts Markdown safely via `markdown.markdown(escaped, extensions=["extra", "sane_lists"])`, strips any residual unmatched `**`/`__`/`##` artifacts.
  - Writes `{job_id}_README.md` (UTF-8, trailing newline) and renders `{job_id}_proposal.pdf` via `weasyprint.HTML(string=rendered_html, base_url=str(templates_dir)).write_pdf(pdf_path)`.

- [ ] **Step 4: Run tests and Ruff to verify Task 7 passes**

Run: `.venv/bin/pytest tests/test_exporter.py -v && .venv/bin/ruff check .`
Expected: 5 passed, `ruff check` exits 0

- [ ] **Step 5: Commit Task 7**

```bash
git add templates/ app/services/exporter.py tests/test_exporter.py
git commit -m "feat: implement deterministic DocumentExporter with WeasyPrint PDF templates"
```

---

## Phase 5: Pipeline Wiring, FastAPI Routes, `/docs` & End-to-End Smoke Test

### Task 8: Pipeline Orchestrator, FastAPI App, Routes & Uniform Error Handlers

**Files:**
- Create: `app/services/pipeline.py`
- Create: `app/api/error_handlers.py`
- Create: `app/api/routes.py`
- Create: `app/main.py`
- Test: `tests/test_api.py`

**Interfaces:**
- Consumes: `Settings`, `AppError`, `ErrorCode`, `SecurityFilter`, `GitHubMCPClient`, `STTService`, `RAGEngine`, `LLMOrchestrator`, `DocumentExporter`, all schemas in `app.schemas.project`.
- Produces:
  - `app.services.pipeline.ProjectPipeline.generate(repo_url, template_type, audio_filename, audio_bytes, text_notes, allowed_folders) -> GenerateProjectResponse`
  - `app.main.create_app() -> FastAPI`, `app: FastAPI`
  - Endpoints:
    - `POST /api/v1/projects/generate` (`multipart/form-data`) -> `GenerateProjectResponse`
    - `POST /api/v1/projects/export` (`application/json`) -> `ExportProjectResponse`
    - `GET /api/v1/downloads/{filename}` -> `FileResponse`
    - `GET /api/v1/health` -> `{"status": "ok"}`
    - `GET /docs` -> Swagger UI

- [ ] **Step 1: Write the failing FastAPI integration tests verifying exact `guide.md` contract, CORS, errors, downloads, and `/docs`**

Create `tests/test_api.py`:

```python
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest

from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.main import create_app
from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    GenerateProjectResponse,
    ProjectOutputs,
    SecurityReport,
)


@pytest.mark.asyncio
async def test_cors_and_docs_and_generate_contract(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"), chroma_dir=str(tmp_path / "chroma"))
    fake_response = GenerateProjectResponse(
        job_id="job_test1234",
        status="COMPLETED",
        overall_confidence=88.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(scanned_files_count=12, blocked_sensitive_files=[".env"]),
        audio_transcript="",
        outputs=ProjectOutputs(
            technical_readme="# Sample Repo",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Judul & Ringkasan Eksekutif",
                    content="Ringkasan proyek.",
                    confidence_score=95.0,
                    mode=AutonomyMode.AUTOMATE,
                    review_note=None,
                ),
                BusinessSectionOutput(
                    section_id="sec_2",
                    title="Bab 2: Latar Belakang & Rumusan Masalah",
                    content="Masalah utama.",
                    confidence_score=82.0,
                    mode=AutonomyMode.AUGMENT,
                    review_note="Tambahkan data kuantitatif.",
                ),
            ],
        ),
    )
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(return_value=fake_response)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        preflight = await client.options(
            "/api/v1/projects/generate",
            headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"},
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "http://localhost:3000"

        docs = await client.get("/docs")
        assert docs.status_code == 200

        gen = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "Proposal lomba GEMASTIK",
            },
        )
        assert gen.status_code == 200
        body = gen.json()
        assert body["job_id"] == "job_test1234"
        assert body["autonomy_mode"] == "AUGMENT"
        assert body["security_report"]["blocked_sensitive_files"] == [".env"]

        exp = await client.post(
            "/api/v1/projects/export",
            json={
                "job_id": "job_test1234",
                "template_type": "GEMASTIK",
                "project_title": "ProyekRapi AI",
                "technical_readme": "# ProyekRapi AI",
                "business_sections": [
                    {
                        "section_id": "sec_1",
                        "title": "Bab 1: Judul & Ringkasan Eksekutif",
                        "content": "Teks final",
                    }
                ],
            },
        )
        assert exp.status_code == 200
        urls = exp.json()["download_urls"]
        assert urls["pdf_url"] == "http://localhost:8000/api/v1/downloads/job_test1234_proposal.pdf"
        assert urls["readme_url"] == "http://localhost:8000/api/v1/downloads/job_test1234_README.md"

        pdf_resp = await client.get("/api/v1/downloads/job_test1234_proposal.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"].startswith("application/pdf")
        assert pdf_resp.content.startswith(b"%PDF-")

        md_resp = await client.get("/api/v1/downloads/job_test1234_README.md")
        assert md_resp.status_code == 200
        assert "# ProyekRapi AI" in md_resp.text


@pytest.mark.asyncio
async def test_generate_rejects_missing_context_with_standard_error(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"), chroma_dir=str(tmp_path / "chroma"))
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/octocat/Hello-World",
                "template_type": "GEMASTIK",
                "text_notes": "   ",
            },
        )
        assert resp.status_code == 400
        assert resp.json()["error_code"] == "MISSING_CONTEXT"
        assert "message" in resp.json()


@pytest.mark.asyncio
async def test_download_rejects_path_traversal_and_missing_file(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"), chroma_dir=str(tmp_path / "chroma"))
    app = create_app(settings=settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        bad = await client.get("/api/v1/downloads/..%2F.env")
        assert bad.status_code in {400, 404}
        assert "error_code" in bad.json()

        missing = await client.get("/api/v1/downloads/job_missing_proposal.pdf")
        assert missing.status_code == 404
        assert missing.json()["error_code"] == "NOT_FOUND"


@pytest.mark.asyncio
async def test_app_error_handler_preserves_invalid_repo_error(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, export_dir=str(tmp_path / "exports"), chroma_dir=str(tmp_path / "chroma"))
    app = create_app(settings=settings)
    app.state.pipeline.generate = AsyncMock(
        side_effect=AppError(400, ErrorCode.INVALID_REPO_URL, "Repositori tidak ditemukan.")
    )
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        resp = await client.post(
            "/api/v1/projects/generate",
            data={
                "repo_url": "https://github.com/nope/nope",
                "template_type": "GEMASTIK",
                "text_notes": "context",
            },
        )
        assert resp.status_code == 400
        assert resp.json() == {
            "error_code": "INVALID_REPO_URL",
            "message": "Repositori tidak ditemukan.",
        }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/pytest tests/test_api.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.main'`

- [ ] **Step 3: Implement `app/services/pipeline.py`, `app/api/error_handlers.py`, `app/api/routes.py`, and `app/main.py`**

- `app/services/pipeline.py`:
  - `ProjectPipeline.generate(...)`:
    1. Validate `parse_github_url(repo_url)` and require non-empty `audio_bytes` or non-blank `text_notes` (else `AppError(400, ErrorCode.MISSING_CONTEXT, ...)`).
    2. Generate `job_id = f"job_{uuid4().hex[:8]}"`.
    3. Run `STTService.transcribe` (if `audio_bytes` provided) in parallel with GitHub MCP extraction via `asyncio.gather`.
    4. Inside GitHub MCP session: fetch `get_repo_tree` and `get_recent_commits` concurrently; if `.gitignore` is in the tree, fetch `.gitignore` solely to parse rules (never passed to RAG/LLM); run `SecurityFilter.filter_paths` BEFORE calling `get_file_contents` on `allowed_paths`; run `SecurityFilter.sanitize_files` on fetched contents and merge `newly_blocked_files` into `blocked_sensitive_files`.
    5. Run `RAGEngine.index_project` inside `try ... finally: rag.cleanup_collection(job_id)` (run synchronous Chroma/ONNX work via `asyncio.to_thread` so the FastAPI event loop stays non-blocking).
    6. Retrieve README chunks (`top_k=12`) and per-section chunks (`top_k=6` per `SectionSpec`), invoke `LLMOrchestrator.generate_outputs`, and return `GenerateProjectResponse`.
- `app/api/error_handlers.py`:
  - Registers handlers on FastAPI app for `AppError`, `RequestValidationError` (`400 INVALID_INPUT` with concise message), `StarletteHTTPException` (mapped to `NOT_FOUND` on 404 else `INVALID_INPUT`/`INTERNAL_SERVER_ERROR`), and unhandled `Exception` (`500 INTERNAL_SERVER_ERROR`).
- `app/api/routes.py`:
  - `POST /projects/generate` reading form fields using `Annotated[str, Form()]`, `Annotated[TemplateType, Form()]`, `Annotated[str | None, Form()] = None` (`text_notes`, `allowed_folders`), and `Annotated[UploadFile | None, File()] = None` (`audio_file`) so Ruff `B008` and `FAST002` pass cleanly.
  - `POST /projects/export` delegating to `DocumentExporter.export` and building absolute `pdf_url`/`readme_url` from `settings.base_url.rstrip("/")`.
  - `GET /downloads/{filename}` validating `^[a-zA-Z0-9_-]{1,64}_(proposal\.pdf|README\.md)$`, verifying `target.resolve().is_relative_to(export_dir.resolve())`, and returning `FileResponse` or raising `AppError(404, ErrorCode.NOT_FOUND, ...)`.
  - `GET /health` returning `{"status": "ok"}`.
- `app/main.py`:
  - `create_app(settings: Settings | None = None) -> FastAPI` mounting `CORSMiddleware` (`allow_origins=settings.cors_origins_list`, `allow_methods=["GET", "POST", "OPTIONS"]`, `allow_headers=["*"]`), attaching `pipeline` and `exporter` onto `app.state`, registering error handlers, and including router under `/api/v1`. Module-level `app = create_app()` for `uvicorn app.main:app --reload`.

- [ ] **Step 4: Run full unit + integration test suite and Ruff checks to verify Task 8 passes**

Run: `.venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: All tests across `test_config_and_schemas.py`, `test_security.py`, `test_github_mcp.py`, `test_stt.py`, `test_rag.py`, `test_llm.py`, `test_exporter.py`, and `test_api.py` PASS, and `ruff check` + `ruff format --check` exit 0 with zero violations.

- [ ] **Step 5: Verify zero comments and zero docstrings across all Python files**

Run: `.venv/bin/python -c "import ast, io, pathlib, tokenize; files = [p for p in sorted(pathlib.Path('.').glob('**/*.py')) if '.venv' not in p.parts]; comments = [f'{p}:{t.start[0]}' for p in files for t in tokenize.generate_tokens(io.StringIO(p.read_text()).readline) if t.type == tokenize.COMMENT]; docs = [f'{p}:{n.lineno}' for p in files for n in ast.walk(ast.parse(p.read_text())) if isinstance(n, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and ast.get_docstring(n) is not None]; print('COMMENTS:', comments, 'DOCSTRINGS:', docs); assert not comments and not docs"`
Expected: `COMMENTS: [] DOCSTRINGS: []` with exit code 0.

- [ ] **Step 6: Commit Task 8**

```bash
git add app/services/pipeline.py app/api/ app/main.py tests/test_api.py
git commit -m "feat: wire FastAPI routes, error handlers, CORS, and end-to-end ProjectPipeline"
```

---

### Task 9: End-to-End Live Smoke Test Against a Public GitHub Repository

**Files:**
- Create: `scripts/smoke_test.py`

**Interfaces:**
- Consumes: Running FastAPI app (in-process `ASGITransport` or live `http://localhost:8000`) and real `.env` (`GROQ_API_KEY`, optional `GITHUB_TOKEN`).
- Produces: Executable CLI smoke test returning exit code `0` on full generate -> export -> PDF/README download verification and logging elapsed duration, `autonomy_mode`, `overall_confidence`, `security_report`, and output file sizes via `logging`.

- [ ] **Step 1: Implement comment-free `scripts/smoke_test.py`**

Accepts `--repo-url` (default `https://github.com/octocat/Hello-World` or a small public Python repo), `--template` (default `GEMASTIK`), `--notes` (default project summary), and optional `--audio` path. Calls `/api/v1/projects/generate`, asserts HTTP 200 and schema compliance, logs security report + per-section confidence/modes + elapsed seconds (`< 45s` check) via `logging` (no `print()`), calls `/api/v1/projects/export`, downloads both PDF (`%PDF-` verified) and `README.md`, and exits `0`.

- [ ] **Step 2: Run full offline pytest + Ruff verification AND live smoke test (if `GROQ_API_KEY` is configured in `.env`)**

Run: `.venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: All unit & integration tests PASS and Ruff exits 0.

Run (when `.env` has valid `GROQ_API_KEY`): `.venv/bin/python scripts/smoke_test.py --repo-url https://github.com/tiangolo/full-stack-fastapi-template --template GEMASTIK` (or smaller public repo `< 50` files like `https://github.com/octocat/Hello-World`)
Expected: Exit code `0`, valid PDF + README downloaded, elapsed time `< 45s`.

- [ ] **Step 3: Commit Task 9**

```bash
git add scripts/smoke_test.py
git commit -m "chore: add end-to-end smoke test script for public GitHub repo verification"
```
