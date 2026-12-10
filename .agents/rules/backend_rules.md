---
trigger: glob
globs: ["backend/**/*"]
---

# Backend & AI Rules (Roles 1 & 2)

These rules apply to the **ProyekRapi AI Backend** (`backend/`), covering FastAPI, FastMCP, Security Filtering, GroqCloud STT/LLM, ChromaDB RAG, and WeasyPrint Document Exporting.

---

## 1. Environment & Project Layout

- Pin Python to **3.12** using `uv` for ChromaDB and LangChain compatibility. Manage all dependencies via `pyproject.toml` and `uv.lock`.
- Organize code cleanly by responsibility:
  - `app/api/` — thin FastAPI routers and exception handlers
  - `app/core/` — `pydantic-settings` config loader and logging setup
  - `app/mcp_server/` — FastMCP GitHub server (`httpx` async client)
  - `app/services/` — `security.py`, `stt.py`, `rag.py`, `llm.py`, `exporter.py`
  - `app/schemas/` — Pydantic v2 request/response models matching `guide.md`
  - `templates/` — HTML/CSS templates for WeasyPrint PDF generation
- Load all configuration (`GROQ_API_KEY`, `GITHUB_TOKEN`, `CORS_ORIGINS`) via `pydantic-settings`. Provide a complete `.env.example`.

---

## 2. FastAPI & API Contract

- Write async-first endpoints (`async def`) for all I/O-bound operations (GitHub API, GroqCloud API, file uploads).
- Keep routers thin: routers validate inputs via Pydantic/Form parameters, delegate work to `app/services/`, and return typed Pydantic response models.
- Configure explicit CORS allowing `http://localhost:3000` for development.
- Register global FastAPI exception handlers so every error (400, 404, 422, 429, 500) returns `{"error_code": "...", "message": "..."}` using the standard error codes in `guide.md` (`INVALID_REPO_URL`, `MISSING_CONTEXT`, `RATE_LIMIT_EXCEEDED`, `INTERNAL_SERVER_ERROR`).
- Expose `GET /api/v1/downloads/{filename}` with strict path-traversal protection (only serve generated files inside the designated output directory).

---

## 3. GitHub MCP Server & Security Filter Layer

- Build the GitHub extractor using **FastMCP** over stdio (`JSON-RPC`) with async `httpx` calling the GitHub REST API.
- **Mandatory Security Filter:** Every file tree and raw file fetched from GitHub must pass through `SecurityFilter` **before** chunking, embedding, or LLM synthesis.
- `SecurityFilter` must strictly block:
  - `.env`, `.env.*`, `.gitignore` patterns, `*.pem`, `*.key`, `id_rsa*`, and common secret/token regex patterns.
  - Any path outside `allowed_folders` when the user specifies folder isolation.
- Always return an accurate `security_report` (`scanned_files_count` and `blocked_sensitive_files`) in the API response.

---

## 4. Multimodal STT, RAG & LLM Orchestration

- **Speech-to-Text:** Transcribe uploaded audio (`.mp3`, `.wav`, `.m4a`, max 25MB) via GroqCloud `whisper-large-v3-turbo`.
- **RAG Engine:** Use LangChain `RecursiveCharacterTextSplitter` (~3000 characters with overlap) and **ChromaDB** with its built-in local ONNX default embedding (`all-MiniLM-L6-v2`). Do **not** require Ollama or external embedding servers.
- **LLM Orchestrator (GroqCloud):**
  - Primary synthesis & guardrails: `qwen/qwen3.8-27b` (optionally route lightweight JSON validation/scoring to `openai/gpt-oss-20b`).
  - Enforce **Hybrid Guardrails** deterministically in Python based on the returned `confidence_score`:
    - `> 90.0` → `AUTOMATE` (`review_note: null`)
    - `70.0` to `90.0` → `AUGMENT` (must include actionable `review_note`)
    - `< 70.0` → `NEEDS_INPUT`

---

## 5. Deterministic Document Exporter

- Use **WeasyPrint** with versioned HTML/CSS templates in `templates/` to guarantee deterministic margins, typography, and chapter hierarchy for:
  - `GEMASTIK` (Bahasa Indonesia, formal academic/competition structure)
  - `NASA_SPACE_APPS` (English, concise innovation pitch structure)
  - `CLIENT_HANDOVER` (Bahasa Indonesia, formal B2B/freelance handover structure)
- Strip any leaked raw Markdown syntax before rendering HTML to PDF.

---

## 6. Testing & Verification
- Use 'ruff' for checking code format
- Use `pytest` with `pytest-asyncio`.
- Mandatory unit tests:
  - `SecurityFilter` proving `.env`, `*.pem`, secret patterns, and disallowed folders are blocked.
  - Hybrid Guardrails threshold logic (`AUTOMATE`, `AUGMENT`, `NEEDS_INPUT`).
  - Schema validation against `guide.md` contracts.