# ProyekRapi AI — Session Handoff

## Roles 1 & 2 — Backend & AI Systems Engineer

### Achievements
- Implemented the full ProyekRapi AI backend under `backend/` on branch `feat/proyekrapi-backend`, pinned to Python `3.12` via `uv` (`backend/pyproject.toml`, `backend/uv.lock`, `backend/requirements.txt`, `backend/.env.example`), with zero Ollama dependencies.
- **API & Schemas (`backend/app/api/`, `backend/app/schemas/project.py`, `backend/app/main.py`):**
  - `POST /api/v1/projects/generate` (`multipart/form-data`)
  - `POST /api/v1/projects/export` (`application/json`)
  - `GET /api/v1/downloads/{filename}` (path-traversal-safe allowlisted PDF/Markdown downloads)
  - `GET /api/v1/health` and interactive OpenAPI docs at `/docs`
  - CORS configured for `http://localhost:3000` (`GET`, `POST`, `OPTIONS`) and uniform `{"error_code", "message"}` error responses (`INVALID_REPO_URL`, `MISSING_CONTEXT`, `INVALID_INPUT`, `NOT_FOUND`, `RATE_LIMIT_EXCEEDED`, `INTERNAL_SERVER_ERROR`).
- **Security Filter & GitHub MCP Server (`backend/app/services/security.py`, `backend/app/mcp_server/`):**
  - Two-stage `SecurityFilter` blocks `.env*`, `.gitignore` + `.gitignore` rules, `*.pem`, `*.key`, keystores, credential/secret filenames, traversal paths, and fail-closed `allowed_folders` before fetching contents, then redacts inline secrets and blocks private-key blocks before RAG/LLM.
  - Async `httpx` GitHub REST client + stdio MCP server (`mcp.server.mcpserver.MCPServer` for `mcp==2.3.0`) + `GitHubMCPClient` with `asyncio.TaskGroup` sibling cancellation.
- **STT, RAG, LLM & Hybrid Guardrails (`backend/app/services/{stt,rag,llm,pipeline}.py`):**
  - `STTService` via GroqCloud `whisper-large-v3-turbo` (`.mp3`/`.wav`/`.m4a`, <= 25MB, call-time fail-fast if `GROQ_API_KEY` empty).
  - `RAGEngine` using LangChain `RecursiveCharacterTextSplitter` (3000 chars / 300 overlap) and ChromaDB local ONNX (`all-MiniLM-L6-v2`, telemetry disabled, isolated per-job collections cleaned up in `finally`, non-blocking lock-guarded cold init).
  - `LLMOrchestrator` using GroqCloud `qwen/qwen3.8-27b` (fallback `openai/gpt-oss-120b`) and `openai/gpt-oss-20b` guardrail scorer with `<think>` stripping and deterministic Hybrid Guardrails (`> 90.0` `AUTOMATE`, `70.0–90.0` `AUGMENT`, `< 70.0` `NEEDS_INPUT`).
- **Document Exporter (`backend/app/services/exporter.py`, `backend/templates/`):**
  - Deterministic `README.md` and WeasyPrint A4 PDF generation for `GEMASTIK` (6 Indonesian chapters), `NASA_SPACE_APPS` (5 English chapters), and `CLIENT_HANDOVER` (5 Indonesian chapters) with HTML escaping, SSRF-blocking `RestrictedURLFetcher`, clean Markdown rendering, and atomic staged writes.
- **Verification & Live Smoke Tests (`backend/tests/`, `backend/scripts/smoke_test.py`):**
  - **77 unit & integration tests passing**, `ruff check .` & `ruff format --check .` clean, `uv lock --check` clean, 0 comments/docstrings/`print()` across all 32 Python files.
  - **Live end-to-end smoke test #1 (`octocat/Hello-World`, `GEMASTIK`):** `200 OK` in **10.39s** (`nfr_under_45s=True`), `overall_confidence=86.5`, `autonomy_mode=AUGMENT`, 5-page PDF (`33,480` bytes) + `README.md` (`3,314` bytes), zero raw Markdown or `<think>` leaks.
  - **Live end-to-end smoke test #2 (`fastapi/fastapi-cli`, 60 files, `NASA_SPACE_APPS`):** `200 OK` in **14.56s** (`nfr_under_45s=True`), `scanned_files_count=60`, `blocked_sensitive_files=['.gitignore']`, `overall_confidence=82.0`, `autonomy_mode=AUGMENT`, 2-page PDF (`17,383` bytes) + `README.md` (`3,910` bytes), grounded in real repo tech (`Typer`, `Uvicorn`, `src/fastapi_cli/`), zero duplicate headings or raw Markdown leaks.
  - Added bounded deduplicated prompt evidence budgets and primary-to-fallback `RateLimitError` failover (`qwen/qwen3.8-27b` -> `openai/gpt-oss-120b`) so 60-file repos stay comfortably inside GroqCloud's 8,000 TPM per-model free-tier limit.

### Current Progress
- Phases 1–5 complete, merged to `main`, and verified end-to-end against live GitHub + GroqCloud APIs with local ChromaDB ONNX (`all-MiniLM-L6-v2`, zero Gemini/Ollama required).
- Start backend locally from `backend/` via `uv run uvicorn app.main:app --reload --port 8000` (Swagger UI at `http://localhost:8000/docs`).

### Blockers
- None.

### Next Steps
1. Role 3 (Frontend) can connect directly to `http://localhost:8000/api/v1` (`/projects/generate`, `/projects/export`, `/downloads/{filename}`) and inspect live OpenAPI schemas at `http://localhost:8000/docs`.
2. Push `main` to `origin` when ready (`git push -u origin main`).
