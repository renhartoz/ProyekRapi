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

## Frontend Integration Audit & Full-Stack Verification

### Achievements
- **Task 1 — Frontend Toolchain & Quality Gates (`frontend/`):** Configured `Vite` + `React 19` + `TypeScript` + `Tailwind CSS v4` with `Vitest` + `jsdom` (`frontend/vitest.config.ts`), `Prettier` (`frontend/.prettierrc.json`), type-aware `oxlint` (`frontend/.oxlintrc.json`), and live backend API defaults (`VITE_API_MODE=api`, `VITE_API_BASE_URL=http://localhost:8000/api/v1` in `frontend/.env.example`), with pinned lockfile (`frontend/package-lock.json`).
- **Task 2 — Additive `safe_files` Contract Update (`.docs/guide.md`, `backend/`):** Added `safe_files: list[str]` to `SecurityReport` in `.docs/guide.md`, `backend/app/schemas/project.py`, and `backend/app/services/pipeline.py` with dedicated schema and API contract unit tests so the frontend security audit badge displays real scanned files.
- **Task 3 — API Client Alignment, Audio & Runtime Normalization (`frontend/src/services/projectApi.ts`, `frontend/src/lib/`, `frontend/src/types.ts`):** Aligned `POST /api/v1/projects/generate`, `POST /api/v1/projects/export`, and `GET /api/v1/downloads/{filename}` payloads and uniform `{"error_code", "message"}` handling with `.docs/guide.md`; added strict runtime validators (`normalizeProjectResult`, `normalizeExportResult`), audio validation/recording utilities (`frontend/src/lib/audio.ts`), and pure helpers (`frontend/src/lib/projectHelpers.ts`).
- **Task 4 — Modular UI Refactor & Guardrail UX Fixes (`frontend/src/App.tsx`, `frontend/src/components/`, `frontend/src/features/`):** Decomposed the monolithic `App.tsx` into `AppHeader`, `CreateProjectView`, `GeneratingView`, `WorkspaceView`, and `PortalViews`; fixed `NEEDS_INPUT` clarification gating, live progress tracker, real-time state updates, and export artifact download orchestration.
- **Task 5 — Policy Audit & Full-Stack Verification:**
  - **Policy & Security Compliance:** Verified across all 19 files in `frontend/src/` (`.ts`/`.tsx`/`.css`): 0 prose comments (only narrow zero-prose tool directives: `// @vitest-environment jsdom` and `/// <reference types="vite/client" />`), 0 `console.*` calls, 0 `dangerouslySetInnerHTML`, and 0 `any` type annotations. Verified across all 32 Python files in `backend/`: 0 comments, 0 docstrings, and 0 `print()` calls. Verified `git ls-files` tracks 0 forbidden paths (`backend/.env`, `backend/data/`, `frontend/node_modules/`, `frontend/dist/`, `.superpowers/`).
  - **Automated Verification Suites:**
    - Backend (`backend/`): `uv lock --check` clean, **78/78 `pytest` tests passing**, `ruff check .` clean, `ruff format --check .` clean (32 files).
    - Frontend (`frontend/`): `npm run typecheck` (`tsc --noEmit`) clean, `npm run lint` (`oxlint --type-aware`, 19 files / 104 rules) 0 warnings / 0 errors, `npm run format:check` (`prettier --check src vite.config.ts vitest.config.ts`) clean, **62/62 `Vitest` tests passing** (4 test files), `npm run build` (`vite build`) clean.
  - **Live Full-Stack Integration Smoke Check (Backend `:8000` + Frontend `:3000`):**
    - `GET http://127.0.0.1:3000/` -> `200 OK` (ProyekRapi HTML with `<div id="root">`, 620 bytes).
    - `GET http://127.0.0.1:8000/api/v1/health` -> `200 OK` (`{"status":"ok"}`).
    - `OPTIONS http://127.0.0.1:8000/api/v1/projects/generate` (`Origin: http://localhost:3000`) -> `200 OK` (`access-control-allow-origin: http://localhost:3000`, `GET, POST, OPTIONS`).
    - `POST http://127.0.0.1:8000/api/v1/projects/generate` (`octocat/Hello-World`, `GEMASTIK`, `text_notes`) -> `200 OK` in **7.87s** with CORS header, `security_report.safe_files=["README"]`, `overall_confidence=81.7`, `autonomy_mode=NEEDS_INPUT`, 6 business sections, validated directly through `normalizeProjectResult`.
    - `POST http://127.0.0.1:8000/api/v1/projects/export` -> `200 OK` with CORS header, validated directly through `normalizeExportResult`.
    - `GET` live download URLs -> `200 OK` with CORS header; PDF valid (`%PDF-`, `29,971` bytes) and `README.md` valid non-empty Markdown (`3,008` bytes).

### Current Progress
- Tasks 1–5 complete on branch `feat/frontend-integration-fixes` with all backend, frontend, policy, and live CORS/API roundtrip checks passing.
- **Run Backend (`:8000`):** from `backend/`, run `uv run uvicorn app.main:app --reload --port 8000` (requires `backend/.env` with `GROQ_API_KEY`; optional `GITHUB_TOKEN`).
- **Run Frontend (`:3000`):** from `frontend/`, run `npm run dev -- --port 3000`.
- **API Mode:** Live API mode is active by default (`VITE_API_MODE=api`, `VITE_API_BASE_URL=http://localhost:8000/api/v1`). To run the UI offline without the backend, opt in via `VITE_API_MODE=mock` in `frontend/.env.local`.

### Blockers
- None.

### Next Steps
1. Merge `feat/frontend-integration-fixes` into `main` after final branch review.
2. Push updated `main` to `origin` when ready.
