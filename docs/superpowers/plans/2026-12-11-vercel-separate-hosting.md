# Separate Vercel Hosting (Backend Container + Frontend SPA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare `backend/` and `frontend/` to be hosted as two independent Vercel projects from the same GitHub repository — `backend/` via Vercel's native Container runtime (`Dockerfile` + WeasyPrint + ChromaDB `EphemeralClient` + Gemini `gemini-embedding-001` + Vercel Blob exports) and `frontend/` via Vercel's Vite SPA runtime — while preserving 100% local development parity and `.docs/guide.md` API compatibility.

**Architecture:** Both Vercel projects point at the `renhartoz/ProyekRapi` repository with separate Root Directories (`backend` and `frontend`). The Backend project builds `backend/Dockerfile` (`"framework": "container"` in `backend/vercel.json`), installs WeasyPrint's Pango/Cairo OS libraries, binds Uvicorn dynamically to `$PORT`, runs ChromaDB in memory (`CHROMA_MODE=ephemeral`) using Gemini's active `gemini-embedding-001` model (replacing retired `text-embedding-004`), uploads generated PDF/README artifacts to Vercel Blob (`EXPORT_STORAGE=vercel_blob`) so downloads never fail across stateless containers, and allows the Frontend's production & preview origins via `CORS_ORIGINS` + `CORS_ORIGIN_REGEX`. The Frontend project builds the Vite SPA with `frontend/vercel.json`, connects to `VITE_API_BASE_URL`, enforces a configurable `VITE_MAX_AUDIO_MB=4` cap for Vercel Hobby's 4.5 MB edge body limit, and surfaces friendly errors on non-JSON edge responses (`413`, `504`).

**Tech Stack:** Python 3.12 (`uv`), FastAPI, Uvicorn, WeasyPrint (Debian slim container), ChromaDB (`EphemeralClient` / `PersistentClient`), Gemini `gemini-embedding-001`, `vercel-blob>=0.6.3`, Docker, Vite + React 19 + TypeScript + Tailwind CSS v4, Vercel Container Runtime + Vercel Blob + Vercel Static/SPA Hosting.

**Spec:** `.docs/spec.md`, `.docs/guide.md`, `.agents/rules/global_rules.md`

## Global Constraints

- Zero comments in hand-written Python, TypeScript, and CSS application code; only narrow zero-prose tool directives (`# noqa`, `# type: ignore`, `// @vitest-environment jsdom`, `/// <reference types="vite/client" />`) are permitted. Short comments are allowed only in config/infra files (`Dockerfile`, `.env.example`, `.dockerignore`).
- Zero `print()` in Python, zero `console.*` in TS/TSX, zero `dangerouslySetInnerHTML`, zero `any` in TS/TSX.
- API contract in `.docs/guide.md` stays intact: uppercase enums (`AUTOMATE`, `AUGMENT`, `NEEDS_INPUT`; `GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`) and uniform error shape `{"error_code": "...", "message": "..."}`.
- Never commit secrets (`GROQ_API_KEY`, `GITHUB_TOKEN`, `GEMINI_API_KEY`, `BLOB_READ_WRITE_TOKEN`), `.env` files, `backend/data/`, `backend/.venv/`, or `frontend/dist/`. `.dockerignore` must exclude `.env*` so local secrets never enter Docker build contexts.
- Pin all Python dependencies in `backend/pyproject.toml`, `backend/uv.lock`, and `backend/requirements.txt` (avoid the `vercel` meta-package which pins `websockets<17` and conflicts with `uvicorn`'s `websockets==17.4`; depend strictly on `vercel-blob>=0.6.3`).
- Quality gates must pass before completion: backend (`uv lock --check`, `pytest`, `ruff check .`, `ruff format --check .`) and frontend (`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build`).

## Review Focus

1. **Retired Gemini embedding model (`404` in production):** Google shut down `text-embedding-004` on January 14, 2026; calling `EMBEDDING_PROVIDER=gemini` with the old hardcoded URL breaks every Vercel generation request — pinned by Task 1 tests verifying `gemini-embedding-001:batchEmbedContents` URL, payload model name, and `output_dimensionality`.
2. **Read-only filesystem / missing Blob credentials on Vercel:** Writing to `data/chroma` or `data/exports` fails or loses files across container invocations, and missing `BLOB_READ_WRITE_TOKEN`/`BLOB_STORE_ID` when `EXPORT_STORAGE=vercel_blob` would leak raw SDK tracebacks — pinned by Task 1 (zero-disk `EphemeralClient`) and Task 2 (fail-fast `AppError(500)` + mocked `vercel.blob.put_blob` tests).
3. **Vercel Container readiness probe & dynamic `$PORT` binding:** Container orchestrators probe `/` and inject dynamic `$PORT` (defaulting to `80` or custom port); a missing root route returns `404` and a hardcoded `--port 8000` fails traffic routing — pinned by Task 1 (`GET /` test) and Task 3 (`Dockerfile` `PORT` shell invocation + local Docker smoke check).
4. **Vercel Preview Deployment CORS mismatches:** Hardcoded `CORS_ORIGINS` blocks Vercel preview URLs (`https://proyekrapi-<hash>.vercel.app`) — pinned by Task 1 (`CORS_ORIGIN_REGEX` preflight `OPTIONS` test verifying matching preview origins pass and non-matching origins fail).
5. **Vercel Hobby 4.5 MB edge body limit (`413`) & edge timeouts (`504`):** Uploading a 10 MB audio clip on Hobby hits Vercel's edge before FastAPI responds, returning non-JSON `413` text — pinned by Task 4 (`VITE_MAX_AUDIO_MB=4` validation test + `projectApi.ts` non-JSON `413`/`504` error-mapping tests).

---

## File Structure

### Backend (`backend/`)
- Modify: `backend/app/core/config.py` — add `cors_origin_regex`, `chroma_mode`, `gemini_embedding_model`, `export_storage`, `blob_read_write_token`, `blob_store_id`.
- Modify: `backend/app/main.py` — wire `allow_origin_regex`, root `GET /` health probe, and `ExportStorage` onto `application.state`.
- Modify: `backend/app/services/rag.py` — support `chroma_mode="ephemeral"` (`chromadb.EphemeralClient`) and configurable `gemini_embedding_model` defaulting to `gemini-embedding-001` (`output_dimensionality=768`).
- Modify: `backend/app/services/exporter.py` — extract pure in-memory `CompiledExport` + `DocumentExporter.compile(request)` while keeping `DocumentExporter.export(request)` backwards-compatible for local disk writes.
- Create: `backend/app/services/storage.py` — `ExportStorage` dispatching between `"local"` disk (`GET /api/v1/downloads/{filename}`) and `"vercel_blob"` (`vercel.blob.put_blob` returning durable public HTTPS URLs).
- Modify: `backend/app/api/routes.py` — call `request.app.state.export_storage.publish(payload)` in `POST /api/v1/projects/export`.
- Modify: `backend/pyproject.toml`, `backend/uv.lock`, `backend/requirements.txt` — add `vercel-blob>=0.6.3` cleanly pinned via `uv`.
- Create: `backend/Dockerfile`, `backend/.dockerignore`, `backend/vercel.json` — Vercel Container runtime packaging with WeasyPrint native libs, `uv sync --frozen --no-dev`, non-root user, and `$PORT` binding.
- Modify: `backend/.env.example` — document all new Vercel env vars with safe local defaults.
- Modify: `backend/tests/test_config_and_schemas.py`, `backend/tests/test_rag.py`, `backend/tests/test_exporter.py`, `backend/tests/test_api.py`.

### Frontend (`frontend/`)
- Create: `frontend/vercel.json` — Vite SPA rewrite and security headers.
- Modify: `frontend/.env.example` — add `VITE_MAX_AUDIO_MB=25` (set to `4` on Vercel Hobby).
- Modify: `frontend/src/lib/audio.ts` — configurable `resolveMaxAudioMb`, `MAX_AUDIO_MB`, `MAX_AUDIO_BYTES`, and dynamic limit messages.
- Modify: `frontend/src/features/generator/CreateProjectView.tsx` — render `MAX_AUDIO_MB` instead of hardcoded `25 MB`.
- Modify: `frontend/src/services/projectApi.ts` — map non-JSON edge `413` and `504` responses to actionable Indonesian `ApiClientError` messages.
- Modify: `frontend/src/__tests__/audio.test.ts`, `frontend/src/__tests__/projectApi.test.ts`, `frontend/src/__tests__/views.test.tsx`.

### Docs
- Modify: `.docs/guide.md` — clarify `POST /api/v1/projects/export` `download_urls` may be local `/api/v1/downloads/{filename}` or HTTPS Vercel Blob URLs.
- Modify: `frontend/README.md`, `.docs/HANDOFF.md` — record separate Vercel deployment setup, env var tables, and verification results.

---

### Task 1: Backend Vercel-Ready Config, CORS Preview Regex, Root Health Probe & Ephemeral ChromaDB (`gemini-embedding-001`)

**Files:**
- Modify: `backend/app/core/config.py:1-36`
- Modify: `backend/app/main.py:1-29`
- Modify: `backend/app/services/rag.py:22-126`
- Test: `backend/tests/test_config_and_schemas.py`
- Test: `backend/tests/test_rag.py`
- Test: `backend/tests/test_api.py`

**Interfaces:**
- Produces on `Settings`:
  - `cors_origin_regex: str = ""`
  - `chroma_mode: Literal["persistent", "ephemeral"] = "persistent"`
  - `gemini_embedding_model: str = "gemini-embedding-001"`
  - `export_storage: Literal["local", "vercel_blob"] = "local"`
  - `blob_read_write_token: str = ""`
  - `blob_store_id: str = ""`
- Produces on FastAPI app: `GET /` returning `200` `{"service": "proyekrapi-api", "status": "ok"}`, and `CORSMiddleware` configured with `allow_origin_regex=resolved_settings.cors_origin_regex or None`.
- Produces on `RAGEngine`: `chromadb.EphemeralClient` when `settings.chroma_mode == "ephemeral"` (zero disk I/O); `_GeminiEmbeddingFunction(api_key, model=settings.gemini_embedding_model)` posting to `https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents` with `"model": f"models/{model}"` and `"output_dimensionality": 768`.

- [ ] **Step 1: Write failing tests for new config defaults, `CORS_ORIGIN_REGEX`, root `GET /`, ephemeral ChromaDB, and `gemini-embedding-001`**

Add targeted tests in `backend/tests/test_config_and_schemas.py`, `backend/tests/test_rag.py`, and `backend/tests/test_api.py`:

```python
def test_settings_vercel_deployment_defaults() -> None:
    settings = Settings(_env_file=None)
    assert settings.cors_origin_regex == ""
    assert settings.chroma_mode == "persistent"
    assert settings.gemini_embedding_model == "gemini-embedding-001"
    assert settings.export_storage == "local"
    assert settings.blob_read_write_token == ""
    assert settings.blob_store_id == ""
```

```python
def test_ephemeral_chroma_mode_does_not_create_chroma_dir(tmp_path: Path) -> None:
    missing_dir = tmp_path / "must_not_be_created"
    settings = Settings(
        _env_file=None,
        chroma_mode="ephemeral",
        chroma_dir=str(missing_dir),
        embedding_provider="gemini",
        gemini_api_key="test-gemini-key",
    )

    def fake_post(url: str, **kwargs: object) -> MagicMock:
        assert url.endswith("/models/gemini-embedding-001:batchEmbedContents")
        payload = kwargs["json"]
        assert isinstance(payload, dict)
        requests_list = payload["requests"]
        assert isinstance(requests_list, list)
        assert requests_list[0]["model"] == "models/gemini-embedding-001"
        assert requests_list[0]["output_dimensionality"] == 768
        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json.return_value = {
            "embeddings": [{"values": [0.2, 0.3, 0.4, 0.5]} for _ in requests_list]
        }
        return response

    with patch("app.services.rag.httpx.post", side_effect=fake_post):
        engine = RAGEngine(settings=settings)
        assert not missing_dir.exists()
        count = engine.index_project(
            job_id="job_ephemeral",
            safe_files={"app/main.py": "def health(): return {'status': 'ok'}"},
            repo_summary="FastAPI backend.",
            business_context="Cloud deployment.",
        )
        assert count >= 3
        hits = engine.query("job_ephemeral", "health endpoint", top_k=2)
        assert len(hits) >= 1
        engine.cleanup_collection("job_ephemeral")
```

```python
def test_root_probe_and_cors_origin_regex(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        cors_origins="https://proyekrapi.vercel.app",
        cors_origin_regex=r"^https://proyekrapi-[a-z0-9-]+\.vercel\.app$",
    )
    app = create_app(settings=settings)
    with TestClient(app) as client:
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert root_resp.json() == {"service": "proyekrapi-api", "status": "ok"}

        preview_resp = client.options(
            "/api/v1/projects/generate",
            headers={
                "Origin": "https://proyekrapi-git-main.vercel.app",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert preview_resp.status_code == 200
        assert (
            preview_resp.headers.get("access-control-allow-origin")
            == "https://proyekrapi-git-main.vercel.app"
        )

        blocked_resp = client.options(
            "/api/v1/projects/generate",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert blocked_resp.headers.get("access-control-allow-origin") is None
```

- [ ] **Step 2: Run targeted pytest to confirm the new tests fail**

Run: `cd backend && .venv/bin/pytest tests/test_config_and_schemas.py tests/test_rag.py tests/test_api.py -q`
Expected: FAIL (`AttributeError` / `404` on `/` / `text-embedding-004` mismatch).

- [ ] **Step 3: Implement settings fields, `CORSMiddleware` `allow_origin_regex`, root `GET /`, ephemeral ChromaDB, and `gemini-embedding-001`**

- In `backend/app/core/config.py`, add:
  - `gemini_embedding_model: str = "gemini-embedding-001"`
  - `cors_origin_regex: str = ""`
  - `chroma_mode: Literal["persistent", "ephemeral"] = "persistent"`
  - `export_storage: Literal["local", "vercel_blob"] = "local"`
  - `blob_read_write_token: str = ""`
  - `blob_store_id: str = ""`
- In `backend/app/main.py`:
  - Pass `allow_origin_regex=resolved_settings.cors_origin_regex.strip() or None` to `CORSMiddleware`.
  - Register root `@application.get("/")` returning `{"service": "proyekrapi-api", "status": "ok"}`.
- In `backend/app/services/rag.py`:
  - Replace hardcoded `GEMINI_BATCH_EMBED_URL` with `GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"` and `GEMINI_OUTPUT_DIMENSIONALITY = 768`.
  - Pass `model: str = "gemini-embedding-001"` into `_GeminiEmbeddingFunction`, build `f"{GEMINI_API_BASE_URL}/{self._model}:batchEmbedContents"`, send `"model": f"models/{self._model}"` and `"output_dimensionality": GEMINI_OUTPUT_DIMENSIONALITY`.
  - In `RAGEngine.__init__`, when `settings.chroma_mode == "ephemeral"`, initialize `chromadb.EphemeralClient(settings=chromadb.config.Settings(anonymized_telemetry=False))` without creating `settings.chroma_dir`; otherwise keep existing `PersistentClient` path creation.
- Update any existing assertion in `backend/tests/test_rag.py` if it asserts `text-embedding-004`.

- [ ] **Step 4: Run full backend verification suite**

Run: `cd backend && .venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: All tests pass, `ruff check` & `ruff format --check` exit 0.

- [ ] **Step 5: Commit Task 1**

```bash
git add backend/app/core/config.py backend/app/main.py backend/app/services/rag.py backend/tests/test_config_and_schemas.py backend/tests/test_rag.py backend/tests/test_api.py
git commit -m "feat(backend): add ephemeral ChromaDB, gemini-embedding-001, root health, and CORS regex"
```

---

### Task 2: Stateless Export Artifact Storage via Vercel Blob (`vercel-blob`) + Local Disk Fallback

**Files:**
- Modify: `backend/pyproject.toml`
- Modify: `backend/uv.lock`, `backend/requirements.txt`
- Modify: `backend/app/services/exporter.py`
- Create: `backend/app/services/storage.py`
- Modify: `backend/app/main.py`
- Modify: `backend/app/api/routes.py`
- Modify: `.docs/guide.md`
- Test: `backend/tests/test_exporter.py`, `backend/tests/test_api.py`

**Interfaces:**
- Consumes: `Settings.export_storage`, `Settings.blob_read_write_token`, `Settings.blob_store_id`, `Settings.base_url`, `DocumentExporter`.
- Produces:
  - `CompiledExport(pdf_bytes: bytes, readme_bytes: bytes, pdf_filename: str, readme_filename: str)` and `DocumentExporter.compile(request: ExportProjectRequest) -> CompiledExport`
  - `ExportStorage(settings: Settings, exporter: DocumentExporter)` with `async def publish(self, request: ExportProjectRequest) -> DownloadUrls`
  - `application.state.export_storage: ExportStorage`

- [ ] **Step 1: Add `vercel-blob>=0.6.3` via `uv` and update lockfile & `requirements.txt`**

Run in `backend/`:
```bash
uv add "vercel-blob>=0.6.3"
uv lock --check
uv export --no-hashes --all-groups --no-emit-project -o requirements.txt
```
Verify `vercel.blob.put_blob` signature and whether it is a coroutine function or synchronous function:
```bash
.venv/bin/python -c "import inspect; from vercel import blob; print(blob.put_blob, 'is_async=', inspect.iscoroutinefunction(blob.put_blob), inspect.signature(blob.put_blob))"
```

- [ ] **Step 2: Update `.docs/guide.md` first (contract documentation)**

Under `POST /api/v1/projects/export`, keep the exact JSON shape unchanged and add one concise sentence noting `pdf_url` and `readme_url` resolve to `/api/v1/downloads/{filename}` in `local` storage mode or durable HTTPS Vercel Blob URLs in `vercel_blob` mode.

- [ ] **Step 3: Write failing unit & API tests for `DocumentExporter.compile` and `ExportStorage` (`local` vs `vercel_blob`)**

Add tests in `backend/tests/test_exporter.py` and `backend/tests/test_api.py`:
- `test_compile_produces_pdf_and_readme_bytes_without_disk_writes`: verifies `compile(req)` returns valid `%PDF-` bytes and UTF-8 Markdown bytes without creating `export_dir`.
- `test_export_storage_vercel_blob_uploads_and_returns_blob_urls`: mocks `vercel.blob.put_blob` (matching the verified async or sync signature from Step 1), asserts zero disk writes to `export_dir`, asserts `put_blob` is called twice (`exports/{job_id}_proposal.pdf` with `access="public"`, `content_type="application/pdf"`, `add_random_suffix=True` and `exports/{job_id}_README.md` with `access="public"`, `content_type="text/markdown; charset=utf-8"`, `add_random_suffix=True`), and asserts `POST /api/v1/projects/export` returns both HTTPS Blob URLs.
- `test_export_storage_vercel_blob_fails_fast_when_credentials_missing`: when `export_storage="vercel_blob"` and both `blob_read_write_token` and `blob_store_id` (and `VERCEL_OIDC_TOKEN`) are empty, raises `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, ...)` returning uniform `{"error_code", "message"}` JSON.
- `test_export_storage_vercel_blob_wraps_upstream_upload_error`: when `put_blob` raises `RuntimeError` or `OSError`, returns `500` uniform `INTERNAL_SERVER_ERROR` JSON without leaking secrets.

- [ ] **Step 4: Run targeted pytest to confirm new tests fail**

Run: `cd backend && .venv/bin/pytest tests/test_exporter.py tests/test_api.py -q`
Expected: FAIL (`ModuleNotFoundError: app.services.storage` / missing `compile`).

- [ ] **Step 5: Implement `DocumentExporter.compile`, `ExportStorage`, and route wiring**

- In `backend/app/services/exporter.py`:
  - Add frozen dataclass `CompiledExport(pdf_bytes: bytes, readme_bytes: bytes, pdf_filename: str, readme_filename: str)`.
  - Implement `DocumentExporter.compile(self, request: ExportProjectRequest) -> CompiledExport` performing `_validate_job_id`, template/HTML compilation, and WeasyPrint `write_pdf()` completely in memory (no `export_dir.mkdir`).
  - Refactor `DocumentExporter.export(self, request: ExportProjectRequest) -> ExportArtifacts` to call `self.compile(request)` and write atomically via `_write_staged_files` (keeping all existing local behavior & tests 100% green).
- Create `backend/app/services/storage.py`:
  - `ExportStorage` accepts `settings: Settings` and `exporter: DocumentExporter`.
  - In `async def publish(self, request: ExportProjectRequest) -> DownloadUrls`:
    - If `self._settings.export_storage == "local"`: `artifacts = await asyncio.to_thread(self._exporter.export, request)` and return `DownloadUrls(pdf_url=f"{base_url}/api/v1/downloads/{artifacts.pdf_filename}", readme_url=f"{base_url}/api/v1/downloads/{artifacts.readme_filename}")`.
    - If `self._settings.export_storage == "vercel_blob"`:
      - Validate token/OIDC presence (`self._settings.blob_read_write_token.strip()`, `self._settings.blob_store_id.strip()`, or `os.environ.get("VERCEL_OIDC_TOKEN", "").strip()`); if none present, raise `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "Vercel Blob credentials are not configured.")`.
      - `compiled = await asyncio.to_thread(self._exporter.compile, request)`.
      - Upload via `vercel.blob.put_blob(...)` using the exact verified keyword arguments from Step 1 (`token`, `content_type`, `add_random_suffix=True`, `access="public"`) for both `exports/{compiled.pdf_filename}` and `exports/{compiled.readme_filename}`. If Step 1 confirms `vercel.blob.put_blob` is async (`inspect.iscoroutinefunction` is `True`), `await` it directly; if it is synchronous, wrap it with `await asyncio.to_thread(...)` so the FastAPI event loop is never blocked.
      - Catch non-`AppError` exceptions, log via `logger.exception(...)`, and raise `AppError(500, ErrorCode.INTERNAL_SERVER_ERROR, "Failed to upload exported documents to storage.")`.
- Wire `application.state.export_storage = ExportStorage(settings=resolved_settings, exporter=application.state.exporter)` in `backend/app/main.py` and call `await request.app.state.export_storage.publish(payload)` in `backend/app/api/routes.py`.

- [ ] **Step 6: Run full backend verification suite**

Run: `cd backend && uv lock --check && .venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: All tests pass, `ruff` & `uv lock --check` clean.

- [ ] **Step 7: Commit Task 2**

```bash
git add .docs/guide.md backend/pyproject.toml backend/uv.lock backend/requirements.txt backend/app/services/exporter.py backend/app/services/storage.py backend/app/main.py backend/app/api/routes.py backend/tests/test_exporter.py backend/tests/test_api.py
git commit -m "feat(backend): add stateless Vercel Blob export storage with local disk fallback"
```

---

### Task 3: Backend Vercel Container Packaging (`Dockerfile`, `.dockerignore`, `vercel.json`, `.env.example`)

**Files:**
- Create: `backend/Dockerfile`
- Create: `backend/.dockerignore`
- Create: `backend/vercel.json`
- Modify: `backend/.env.example`

**Interfaces:**
- Produces: Self-contained OCI container image built from `backend/` context, running Uvicorn bound to `0.0.0.0:${PORT:-8000}` with WeasyPrint Pango/Cairo libraries installed, non-root user, and `backend/vercel.json` (`"framework": "container"`).

- [ ] **Step 1: Create `backend/.dockerignore`**

Exclude `.venv/`, `.env`, `.env.*`, `data/`, `tests/`, `scripts/`, `__pycache__/`, `*.pyc`, `.pytest_cache/`, `.ruff_cache/`, `.git/`.

- [ ] **Step 2: Create `backend/Dockerfile`**

```dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PORT=8000 \
    EMBEDDING_PROVIDER=gemini \
    GEMINI_EMBEDDING_MODEL=gemini-embedding-001 \
    CHROMA_MODE=ephemeral \
    EXPORT_STORAGE=vercel_blob

# Install WeasyPrint native runtime libraries and base fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libffi8 \
    shared-mime-info \
    fonts-dejavu-core \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.7 /uv /uvx /usr/local/bin/

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY app ./app
COPY templates ./templates

RUN useradd --create-home --shell /bin/sh appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

CMD ["sh", "-c", "exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
```

- [ ] **Step 3: Create `backend/vercel.json` and update `backend/.env.example`**

`backend/vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "container"
}
```

Update `backend/.env.example` to document local defaults vs Vercel container defaults (`EMBEDDING_PROVIDER=chroma_onnx` locally vs baked-in `gemini` in `Dockerfile` so containers never download the local ONNX model on cold start, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`, `CHROMA_MODE=persistent` / `ephemeral`, `EXPORT_STORAGE=local` / `vercel_blob`, `BLOB_READ_WRITE_TOKEN=`, `CORS_ORIGINS=http://localhost:3000`, `CORS_ORIGIN_REGEX=`, `MAX_AUDIO_BYTES=26214400` / `4194304` on Vercel Hobby).

- [ ] **Step 4: Build and smoke-test the Docker container locally**

Run (intentionally omitting `EMBEDDING_PROVIDER`, `CHROMA_MODE`, and `EXPORT_STORAGE` overrides to prove the container defaults work out of the box):
```bash
docker build -t proyekrapi-backend:vercel-test backend
docker run --rm -d --name proyekrapi-backend-smoke -p 18080:9090 -e PORT=9090 proyekrapi-backend:vercel-test
```
Wait for readiness and verify inside a `trap` cleanup block:
1. `GET http://127.0.0.1:18080/` returns `200` `{"service":"proyekrapi-api","status":"ok"}` (proving dynamic `$PORT=9090` works!).
2. `GET http://127.0.0.1:18080/api/v1/health` returns `200` `{"status":"ok"}`.
3. `docker exec proyekrapi-backend-smoke .venv/bin/python -c "from app.core.config import get_settings; s = get_settings(); assert s.embedding_provider == 'gemini'; assert s.gemini_embedding_model == 'gemini-embedding-001'; assert s.chroma_mode == 'ephemeral'; assert s.export_storage == 'vercel_blob'; print('Container defaults OK')"` succeeds cleanly (confirming the container never falls back to local ONNX downloads on cold start!).
4. `docker exec proyekrapi-backend-smoke .venv/bin/python -c "import weasyprint; pdf = weasyprint.HTML(string='<h1>OK</h1>').write_pdf(); assert pdf.startswith(b'%PDF-'); print('PDF bytes:', len(pdf))"` succeeds cleanly!
5. Stop and remove container + test image (`docker rm -f proyekrapi-backend-smoke && docker rmi proyekrapi-backend:vercel-test`).
*(If local Docker daemon lacks permissions or is stopped, record the exact command output and fall back to validating `Dockerfile` syntax and `vercel.json` JSON validity.)*

- [ ] **Step 5: Commit Task 3**

```bash
git add backend/Dockerfile backend/.dockerignore backend/vercel.json backend/.env.example
git commit -m "chore(backend): add Vercel Container Dockerfile, dockerignore, vercel.json, and env docs"
```

---

### Task 4: Frontend Vercel Configuration, Configurable Hobby Audio Limit (`VITE_MAX_AUDIO_MB`) & Edge Error Mapping

**Files:**
- Create: `frontend/vercel.json`
- Modify: `frontend/.env.example`
- Modify: `frontend/src/lib/audio.ts`
- Modify: `frontend/src/features/generator/CreateProjectView.tsx`
- Modify: `frontend/src/services/projectApi.ts`
- Test: `frontend/src/__tests__/audio.test.ts`
- Test: `frontend/src/__tests__/projectApi.test.ts`
- Test: `frontend/src/__tests__/views.test.tsx`

**Interfaces:**
- Produces in `frontend/src/lib/audio.ts`:
  - `resolveMaxAudioMb(raw?: string): number` (returns parsed positive number, defaulting to `25`)
  - `MAX_AUDIO_MB: number` (derived from `import.meta.env.VITE_MAX_AUDIO_MB`)
  - `MAX_AUDIO_BYTES: number` (`Math.round(MAX_AUDIO_MB * 1024 * 1024)`)
  - `validateAudioFile(file: File, maxAudioMb?: number): string | null`
  - `convertRecordingToWav(recording: Blob, maxAudioMb?: number): Promise<File>`
- Produces in `frontend/src/services/projectApi.ts`:
  - Non-JSON `413` response -> `ApiClientError` with `status: 413`, `errorCode: 'PAYLOAD_TOO_LARGE'`, localized Indonesian message.
  - Non-JSON `504` response -> `ApiClientError` with `status: 504`, `errorCode: 'GATEWAY_TIMEOUT'`, localized Indonesian message.

- [ ] **Step 1: Write failing Vitest tests for configurable `VITE_MAX_AUDIO_MB` and non-JSON `413`/`504` edge responses**

- In `frontend/src/__tests__/audio.test.ts`:
  - Test `resolveMaxAudioMb(undefined)`, `resolveMaxAudioMb('')`, `resolveMaxAudioMb('0')`, `resolveMaxAudioMb('-5')`, `resolveMaxAudioMb('abc')` all return `25`.
  - Test `resolveMaxAudioMb('4')` returns `4`.
  - Test `validateAudioFile(fiveMbFile, 4)` returns `'Ukuran memo suara maksimal 4 MB.'` while `validateAudioFile(fourMbFile, 4)` returns `null`.
  - Test `convertRecordingToWav(blob, 4)` rejects with `'Rekaman melebihi batas 4 MB setelah dikonversi ke WAV. Rekam memo yang lebih singkat.'` when WAV exceeds 4 MB.
- In `frontend/src/__tests__/projectApi.test.ts`:
  - Test `generateProject` receiving plain-text `413` (`FUNCTION_PAYLOAD_TOO_LARGE`) rejects with `ApiClientError` (`status === 413`, `errorCode === 'PAYLOAD_TOO_LARGE'`, message mentioning batas ukuran).
  - Test `generateProject` receiving plain-text `504` (`FUNCTION_INVOCATION_TIMEOUT`) rejects with `ApiClientError` (`status === 504`, `errorCode === 'GATEWAY_TIMEOUT'`, message mentioning timeout).

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npm test`
Expected: FAIL (`resolveMaxAudioMb` undefined / `413` & `504` messages don't match).

- [ ] **Step 3: Implement `frontend/vercel.json`, `frontend/.env.example`, `audio.ts`, `CreateProjectView.tsx`, and `projectApi.ts`**

- Create `frontend/vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        {
          "key": "X-Content-Type-Options",
          "value": "nosniff"
        },
        {
          "key": "Referrer-Policy",
          "value": "strict-origin-when-cross-origin"
        },
        {
          "key": "X-Frame-Options",
          "value": "DENY"
        }
      ]
    }
  ]
}
```
- Update `frontend/.env.example`:
```env
VITE_API_MODE=api
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_MAX_AUDIO_MB=25
```
- Update `frontend/src/lib/audio.ts` to export `resolveMaxAudioMb`, `MAX_AUDIO_MB`, `MAX_AUDIO_BYTES`, and parameterize `validateAudioFile` / `convertRecordingToWav` with optional `maxAudioMb = MAX_AUDIO_MB`.
- Update `frontend/src/features/generator/CreateProjectView.tsx` lines 260 and 343 to interpolate `MAX_AUDIO_MB` (`MP3, WAV, M4A · maks. ${MAX_AUDIO_MB} MB` and `maks. ${MAX_AUDIO_MB} MB`).
- Update `frontend/src/services/projectApi.ts` `catch` block around `JSON.parse(body)` to map `response.status === 413` and `response.status === 504` cleanly before falling back to `'Backend mengembalikan respons yang tidak valid.'`.

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: 0 errors, 0 warnings, all tests pass, `dist/` builds cleanly.

- [ ] **Step 5: Commit Task 4**

```bash
git add frontend/vercel.json frontend/.env.example frontend/src/lib/audio.ts frontend/src/features/generator/CreateProjectView.tsx frontend/src/services/projectApi.ts frontend/src/__tests__/audio.test.ts frontend/src/__tests__/projectApi.test.ts
git commit -m "feat(frontend): add Vercel SPA config, configurable audio limit, and edge error handling"
```

---

### Task 5: Full-Stack Verification, Policy Audit & Vercel Deployment Runbook

**Files:**
- Modify: `frontend/README.md`
- Modify: `.docs/HANDOFF.md`

- [ ] **Step 1: Run policy audit across `backend/` and `frontend/src/`**

Verify:
- `backend/`: 0 Python comments, 0 docstrings, 0 `print()` calls; `backend/.dockerignore` excludes `.env*` and `data/`.
- `frontend/src/`: 0 prose comments (only `// @vitest-environment jsdom` and `/// <reference types="vite/client" />`), 0 `console.*`, 0 `dangerouslySetInnerHTML`, 0 `any`.
- `git ls-files`: 0 secrets or build artifacts tracked.

- [ ] **Step 2: Run full backend + frontend verification suites**

- Backend: `cd backend && uv lock --check && .venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
- Frontend: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`

- [ ] **Step 3: Update `frontend/README.md` and `.docs/HANDOFF.md` with exact Vercel Deployment Runbook**

Document the exact 2-project Vercel setup without leaking any secrets:
1. **Vercel Backend Project (Container):**
   - Import GitHub repo `renhartoz/ProyekRapi`, set **Root Directory = `backend`**, Framework auto-detects **Container** (via `backend/vercel.json` + `backend/Dockerfile`).
   - Create a **Vercel Blob Store** (Public access) in Vercel Dashboard -> **Storage** -> link it to the Backend project (auto-injects `BLOB_READ_WRITE_TOKEN`).
   - Set Environment Variables:
     - `GROQ_API_KEY=<your-groq-key>`
     - `GITHUB_TOKEN=<your-github-pat>`
     - `EMBEDDING_PROVIDER=gemini`
     - `GEMINI_API_KEY=<your-gemini-key>`
     - `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`
     - `CHROMA_MODE=ephemeral`
     - `EXPORT_STORAGE=vercel_blob`
     - `MAX_AUDIO_BYTES=4194304`
     - `BASE_URL=https://<backend-project>.vercel.app`
     - `CORS_ORIGINS=https://<frontend-project>.vercel.app`
     - `CORS_ORIGIN_REGEX=^https://<frontend-project>-[a-z0-9-]+\.vercel\.app$` *(optional, for Preview URLs)*
2. **Vercel Frontend Project (Vite SPA):**
   - Import the same GitHub repo `renhartoz/ProyekRapi`, set **Root Directory = `frontend`**, Framework Preset = **Vite**.
   - Set Environment Variables:
     - `VITE_API_MODE=api`
     - `VITE_API_BASE_URL=https://<backend-project>.vercel.app/api/v1`
     - `VITE_MAX_AUDIO_MB=4`
3. **Post-Deploy Verification Checklist:**
   - `GET https://<backend>.vercel.app/` -> `200 {"service":"proyekrapi-api","status":"ok"}`
   - `GET https://<backend>.vercel.app/api/v1/health` -> `200 {"status":"ok"}`
   - `OPTIONS https://<backend>.vercel.app/api/v1/projects/generate` with `Origin: https://<frontend>.vercel.app` -> `200` + matching `access-control-allow-origin`
   - Run one full generate -> export -> PDF/README download flow in the live Frontend URL (confirming Blob download URLs work and PDF renders cleanly via WeasyPrint).

- [ ] **Step 4: Commit Task 5**

```bash
git add frontend/README.md .docs/HANDOFF.md
git commit -m "docs: add separate Vercel Container + SPA deployment runbook to README and HANDOFF"
```
