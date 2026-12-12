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

## Separate Vercel Hosting Setup (Backend Container + Frontend SPA)

### Achievements
- **Task 1 — Stateless Backend Config, Root Health & CORS Regex (`backend/app/core/config.py`, `backend/app/main.py`, `backend/app/services/rag.py`):**
  - Added `CORS_ORIGIN_REGEX` support alongside `CORS_ORIGINS` for Vercel Preview deployment origins.
  - Added root `GET /` health probe returning `200 {"service":"proyekrapi-api","status":"ok"}`.
  - Added `CHROMA_MODE=ephemeral` (in-memory `chromadb.EphemeralClient` avoiding local disk writes) and `EMBEDDING_PROVIDER=gemini` using `gemini-embedding-001` (`GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`).
- **Task 2 — Stateless Vercel Blob Export Storage (`backend/app/services/storage.py`, `backend/app/services/exporter.py`, `backend/app/api/routes.py`):**
  - Added `vercel-blob>=0.6.3` (`vercel-blob==0.6.3` pinned in `backend/uv.lock` and `backend/requirements.txt`) with async `put_blob` upload under `EXPORT_STORAGE=vercel_blob` (supporting `BLOB_READ_WRITE_TOKEN` and Vercel OIDC) and local disk fallback under `EXPORT_STORAGE=local`.
- **Task 3 — Backend Vercel Container Packaging (`backend/Dockerfile`, `backend/.dockerignore`, `backend/vercel.json`, `backend/.env.example`):**
  - Configured `backend/vercel.json` (`"framework": "container"`) and `backend/Dockerfile` (`python:3.12-slim` + `uv:0.7`, `EMBEDDING_PROVIDER=gemini`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`, `CHROMA_MODE=ephemeral`, `EXPORT_STORAGE=vercel_blob`, WeasyPrint native libraries & fonts), verified via local Docker smoke test; `backend/.dockerignore` excludes `.env`, `.env.*`, `data/`, `.venv/`, `tests/`, and `scripts/`.
- **Task 4 — Frontend Vercel SPA Config & Edge Resilience (`frontend/vercel.json`, `frontend/src/lib/audio.ts`, `frontend/src/services/projectApi.ts`, `frontend/src/features/generator/CreateProjectView.tsx`, `frontend/.env.example`):**
  - Added `frontend/vercel.json` (SPA fallback rewrites to `/index.html` and security headers), configurable `VITE_MAX_AUDIO_MB` audio size limit, and user-friendly `413` / `504` edge error handling.
- **Task 5 — Policy Audit & Full-Stack Verification:**
  - Policy audit clean across all 33 `.py` files in `backend/` (0 comments, 0 docstrings, 0 `print()` calls), all 19 `.ts`/`.tsx`/`.css` files in `frontend/src/` (0 prose comments, 0 `console.*`, 0 `dangerouslySetInnerHTML`, 0 `any`), and 95 tracked files in `git ls-files` (0 secrets, `.env`, `data/`, `.venv/`, `node_modules/`, `dist/`, or `.superpowers/`).
  - Backend verification (`backend/`): `uv lock --check` clean, **88/88 `pytest` tests passing**, `ruff check .` clean, `ruff format --check .` clean (33 files).
  - Frontend verification (`frontend/`): `npm run typecheck` clean, `npm run lint` (`oxlint --type-aware`, 19 files / 104 rules) 0 warnings / 0 errors, `npm run format:check` clean, **67/67 `Vitest` tests passing** (4 test files), `npm run build` clean.

### Vercel Deployment Runbook

1. **Project 1 — Backend Container (`backend/`):**
   - Import the GitHub repository in Vercel, set **Root Directory** to `backend`, and confirm Framework auto-detects **Container** (via `backend/vercel.json` and `backend/Dockerfile`).
   - In Vercel Dashboard -> **Storage**, create a **Vercel Blob Store** with **Public** access and link it to the Backend project (auto-injects `BLOB_READ_WRITE_TOKEN`).
   - Configure Environment Variables on the Backend project:
     - `GROQ_API_KEY=<your-groq-key>`
     - `GITHUB_TOKEN=<your-github-pat>`
     - `GEMINI_API_KEY=<your-gemini-key>`
     - `EMBEDDING_PROVIDER=gemini`
     - `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`
     - `CHROMA_MODE=ephemeral`
     - `EXPORT_STORAGE=vercel_blob`
     - `MAX_AUDIO_BYTES=4194304`
     - `BASE_URL=https://<backend-project>.vercel.app`
     - `CORS_ORIGINS=https://<frontend-project>.vercel.app`
     - `CORS_ORIGIN_REGEX=^https://<frontend-project>-[a-z0-9-]+\.vercel\.app$` *(optional, for Preview URLs)*

2. **Project 2 — Frontend SPA (`frontend/`):**
   - Import the same GitHub repository as a second Vercel project, set **Root Directory** to `frontend`, and set **Framework Preset** to `Vite` (`frontend/vercel.json` handles SPA rewrites and security headers).
   - Configure Environment Variables on the Frontend project:
     - `VITE_API_MODE=api`
     - `VITE_API_BASE_URL=https://<backend-project>.vercel.app/api/v1`
     - `VITE_MAX_AUDIO_MB=4`

3. **Post-Deploy Smoke Verification Checklist:**
   - `GET https://<backend-project>.vercel.app/` -> `200 {"service":"proyekrapi-api","status":"ok"}`
   - `GET https://<backend-project>.vercel.app/api/v1/health` -> `200 {"status":"ok"}`
   - `OPTIONS https://<backend-project>.vercel.app/api/v1/projects/generate` with `Origin: https://<frontend-project>.vercel.app` -> `200` with matching `access-control-allow-origin`
   - Execute one full end-to-end flow (`generate` -> `export` -> download `Proposal.pdf` and `README.md`) from the live Frontend URL to confirm Vercel Blob download URLs resolve and WeasyPrint PDF generation renders cleanly.

### Current Progress
- Tasks 1–5 complete on branch `feat/vercel-separate-hosting` with all policy audits, backend checks (88 pytest), and frontend checks (67 Vitest + typecheck + oxlint + prettier + build) passing.

### Blockers
- None.

### Next Steps
1. Merge `feat/vercel-separate-hosting` into `main` and push to `origin`.
2. Provision the two Vercel projects (Backend Container + Public Blob store, Frontend Vite SPA) using the runbook above and complete the post-deploy smoke verification checklist.

## Branch Hygiene & Glacier & Cobalt Neo-Editorial UI/UX Refinement

### Achievements
- **Branch Audit (`origin/feat/proyekrapi-backend`):** Verified `origin/feat/proyekrapi-backend` (`a1182bd`) is 100% merged into `main` (`git merge-base --is-ancestor origin/feat/proyekrapi-backend main` -> `0`, `git log main..origin/feat/proyekrapi-backend` -> 0 unmerged commits). Documented the 3-step manual GitHub default-branch switch and remote branch deletion because `remotes/origin/HEAD` points to `origin/feat/proyekrapi-backend`, `gh` CLI is unavailable, and HTTPS push requires interactive authentication.
- **Semantic Token System, Typography & Brand Identity (`frontend/src/index.css`, `frontend/index.html`, `frontend/public/favicon.svg`, `frontend/src/components/BrandMark.tsx`):**
  - Established the Glacier & Cobalt Neo-Editorial token system in `frontend/src/index.css` via `@theme` + `:root` (light default) and `html[data-theme='dark']` (obsidian-cobalt companion), with `Space Grotesk`, `Inter`, and `JetBrains Mono` typography loaded in `frontend/index.html`.
  - Replaced legacy raster branding with a borderless theme-adaptive geometric monogram (`frontend/public/favicon.svg` + `frontend/src/components/BrandMark.tsx`).
- **Interactive 3D Glacier Mesh Canvas & Semantic Vector Illustrations (`frontend/src/lib/meshGeometry.ts`, `frontend/src/components/GlacierMeshCanvas.tsx`, `frontend/src/components/EditorialIllustrations.tsx`):**
  - Built a full-viewport 3D HTML5 Canvas parametric folded ribbon / point-lattice background with pure unit-tested projection math (`meshGeometry.ts`), HiDPI scaling, depth sorting, responsive mobile scaling, live CSS variable sync, `pointer-events: none`, and `prefers-reduced-motion` static single-frame fallback.
  - Added `2px`-stroke semantic SVG vector illustrations (`CodeToPitchIllustration`, `PipelineOrbitIllustration`) framed in `18px`-radius containers.
- **Stylesheet & Bundle Overhaul (`frontend/src/App.css`):**
  - Replaced the legacy rainbow-glow stylesheet with a compact neo-editorial token-driven stylesheet (`5,483` lines -> `2,486` lines), cutting built CSS from `87.4 kB` to `45.87 kB` (`7.70 kB` gzip) and dropping `~550 KB` of legacy PNG/circuit assets from `dist/assets/`.
  - Confirmed 0 hardcoded hex/rgb/hsl color literals in `frontend/src/` outside `frontend/src/index.css`, and 0 legacy `rainbow-border-rotate`, `circuit-rainbow-pulse`, `rainbow-interactive`, or `spotlight-surface` styling classes in application code.
- **Editorial View Refinement & Collapsible Specification Matrices (`frontend/src/features/`):**
  - Added `SpecMatrixModal` on Dashboard (`PortalViews.tsx`), `#template-outline-matrix` on `CreateProjectView.tsx`, and `.spec-accordion` disclosures on `WorkspaceView.tsx` while preserving all `.docs/guide.md` API contracts, uppercase autonomy modes, uppercase template IDs, and existing E2E DOM hooks.
- **Browser-Verified UI Polish (`frontend/src/index.css`, `frontend/src/App.css`, `frontend/src/features/portal/PortalViews.tsx`, `frontend/src/features/workspace/WorkspaceView.tsx`):**
  - Preserved active navbar/workspace pill and primary CTA hover contrast via `--color-accent-hover`, aligned Home `.feature-card-top` icons and badge chips on one header row, increased Workspace `.section-nav` spacing to `14px`, and made the `Konteks Proyek` rail scrollable via `.context-panel-scroll` with `flex-shrink: 0` file-list icons.
- **Verification & Policy Audit:**
  - **Static Policy Audit:** 0 hardcoded hex/rgb/hsl color literals across all 18 non-test files in `frontend/src/` (excluding `frontend/src/index.css`); across all 25 files in `frontend/src/`, 0 prose comments (only tool directives `// @vitest-environment jsdom` and `/// <reference types="vite/client" />`), 0 `console.*`, 0 `dangerouslySetInnerHTML`, and 0 `any` annotations; across all 33 `.py` files in `backend/`, 0 comments, 0 docstrings, and 0 `print()` calls; 0 secrets or build artifacts tracked in `git ls-files` (`100` tracked files).
  - **Frontend (`frontend/`):** `npm run typecheck` clean, `npm run lint` (`oxlint --type-aware`, 25 files / 104 rules) 0 warnings / 0 errors, `npm run format:check` clean, **93/93 `Vitest` tests passing** across 6 test files, `npm run build` clean (`dist/assets/index-DOIsaDmO.css 45.87 kB`, `dist/assets/index-5gl8oTWc.js 304.27 kB`).
  - **Backend (`backend/`):** `uv lock --check` clean, **88/88 `pytest` tests passing**, `ruff check .` clean, `ruff format --check .` clean (33 files).

### Current Progress
- Tasks 1–6 and browser-verified UI polish fixes complete on branch `feat/glacier-cobalt-ui` with all static policy audits, frontend checks (93 Vitest), and backend checks (88 pytest) passing.

### Blockers
- None for code.
- **Manual Remote Branch Cleanup Required:** Because `remotes/origin/HEAD` points to `origin/feat/proyekrapi-backend`, `gh` CLI is unavailable, and HTTPS push requires interactive auth, complete these 3 steps manually when authenticated to GitHub:
  1. Push `main` and switch the default branch in GitHub (`Settings -> Branches` -> `main`): `git push -u origin main`
  2. Delete the merged remote branch: `git push origin --delete feat/proyekrapi-backend`
  3. Refresh local remote HEAD and prune: `git remote set-head origin main && git fetch --prune`

### Next Steps
1. Merge `feat/glacier-cobalt-ui` into `main` and execute the 3-step manual GitHub default-branch switch and `origin/feat/proyekrapi-backend` deletion above.
2. Deploy updated `main` to the separate Vercel Backend Container and Frontend SPA projects.

## Aura Tech Minimalist UI/UX & Readability Audit

### Achievements
- **Aura Tech M3 Token System & Typography (`frontend/src/index.css`, `frontend/index.html`, `frontend/public/favicon.svg`, `frontend/src/components/BrandMark.tsx`):**
  - Replaced the Glacier & Cobalt tokens with the Aura Tech Material 3 Light (`:root` `#fcf8ff` surface, `#2b00bb` primary / `#432dd7` primary-container, `#00422e` tertiary, `#ba1a1a` error / `#93000a` on-error-container) and Dark (`html[data-theme='dark']` `#111018` surface, `#c5c0ff` primary / `#dcd8ff` primary-container, `#51deaa` tertiary, `#ffb4ab` error / `#ffdad6` on-error-container) palettes.
  - Loaded `Inter` (display headings & body copy), `Space Grotesk` (technical UI labels), and `JetBrains Mono` (code/paths) in `frontend/index.html` and updated the brand monogram and favicon to Aura Tech palette tokens.
- **3D Canvas Removal & KupasKontrak Sharp Minimalism (`frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/components/ConfidenceGauge.tsx`, `frontend/src/features/`):**
  - Removed `GlacierMeshCanvas.tsx`, `meshGeometry.ts`, `EditorialIllustrations.tsx`, and `motionAndVisuals.test.tsx`, eliminating all `<canvas>` elements and decorative background overlays (`0` `<canvas>` nodes rendered across all routes).
  - Enforced sharp `0px` (`--radius-sharp`) geometry, `1px` structural borders (`--color-outline-variant`), tonal surface layering, and `line-height >= 1.6` across all document editors and section bodies in `frontend/src/App.css`.
  - Added the circular SVG `ConfidenceGauge` (`role="progressbar"`, `AUTOMATE` / `AUGMENT` / `NEEDS_INPUT` semantic states) pinned in `.confidence-summary` below the scrollable `.context-panel-scroll` rail in `WorkspaceView.tsx`, removed the initial landing splash screen so `App.tsx` opens directly on Home (`dashboard`), restored the Aura Tech `README.md` layered document visual (`.welcome-visual`) on the Home hero right column in `PortalViews.tsx`, and refined `GeneratingView.tsx`.
- **Automated WCAG 2.1 & Live Headless Chrome CDP Readability Audit (`frontend/src/__tests__/readabilityAudit.test.ts`):**
  - Added `readabilityAudit.test.ts` verifying W3C WCAG 2.1 relative-luminance contrast ratios across all Light (`:root`) and Dark (`html[data-theme='dark']`) semantic token pairs (`>= 4.5:1`) and alpha-composited banners (`>= 7.0:1`), plus CSS layout invariants.
  - Ran a live Headless Chrome CDP DOM, layout, overflow, and computed-contrast audit across `1440×900` (Light & Dark), `1024×768` (Light), `768×1024` (Light), and `375×812` (Light & Dark) covering Landing, Dashboard (with `SpecMatrixModal`), CreateProject (with `#template-outline-matrix` & `#setup-help-panel`), Workspace (Business + Technical tabs with expanded `Berkas Sensitif Diblokir` & `Transkrip Audio`), and Settings:
    - **Overflow & Canvas:** `scrollWidth <= innerWidth` (`0` overflows) and `canvasCount === 0` across all 19 audited route/viewport/theme states.
    - **Computed WCAG Contrast:** `0` violations across all checked visible elements; lowest observed ratios were `7.24:1` on Workspace `.env` blocked-file badges (Light & Dark), `8.47:1` on Dashboard/CreateProject secondary text (Light), `9.33:1` on Landing body copy (Light), `9.91:1` on Dark eyebrow pills, and `10.1:1` on Dark notification indicators; forced-hover active `Home` nav pill measured `10.01:1` (Light) and `11.17:1` (Dark).
    - **Geometry & Readability (`1440×900`):** Dashboard `.feature-card-top` icon/label rows aligned (`3px` delta, `0` overlapping cards), `SpecMatrixModal` fit cleanly inside viewport, `.context-panel-scroll` `overflowY === 'auto'`, `.spec-accordion` min height `211.78px`, `.safe-file svg` width `14px`, `.confidence-gauge` visible in viewport (`bottom: 859px <= 900px`), `.section-nav` gap `14px`, and Business/Technical editor `lineHeight / fontSize === 1.65`.
- **Verification & Static Policy Audit:**
  - **Static Policy:** `0` prose comments across all 23 files in `frontend/src/` (only zero-prose tool directives) and 33 Python files in `backend/`; `0` hardcoded hex/rgb/hsl literals across all 17 non-test files in `frontend/src/` outside `frontend/src/index.css`; `0` `console.*`, `0` `any`, and `0` `dangerouslySetInnerHTML`.
  - **Frontend (`frontend/`):** `npm run typecheck` clean, `npm run lint` (`oxlint --type-aware`, 23 files / 104 rules) `0` warnings / `0` errors, `npm run format:check` clean, **92/92 `Vitest` tests passing** (6 test files), `npm run build` clean (`dist/assets/index-BOfJSrTY.css 54.10 kB`, `dist/assets/index-DcE3ySeA.js 296.28 kB`).
  - **Backend (`backend/`):** `uv lock --check` clean, **88/88 `pytest` tests passing**, `ruff check .` clean, `ruff format --check .` clean (33 files).

### Current Progress
- Tasks 1–5 complete on branch `feat/aura-tech-minimalist-ui` with live Headless Chrome CDP audit, static policy checks, 92 frontend Vitest tests, and 88 backend pytest tests all passing.

### Blockers
- None for code.
- Manual 3-step GitHub remote branch cleanup (`origin/feat/proyekrapi-backend`) remains documented in the previous section.

### Next Steps
1. Merge `feat/aura-tech-minimalist-ui` into `main` after final branch review.
2. Complete the manual GitHub default-branch switch and `origin/feat/proyekrapi-backend` deletion, then deploy `main` to Vercel.

## Graphite & Indigo SaaS UI Redesign

### Achievements
- **Design system finalization (`frontend/src/index.css`):** Removed the legacy Aura Tech `--color-*` aliases and legacy `@theme inline` mappings, leaving a single semantic token layer (shadcn graphite/indigo tokens) plus a dedicated status palette — `--success`, `--warning`, `--destructive-muted` and their foreground/muted companions — defined in both light (`:root`) and dark (`html[data-theme='dark']`) themes and wired into `@theme inline`, keeping every pairing WCAG AA contrast-safe.
- **Legacy stylesheet & header removal (`frontend/src/App.css`, `frontend/src/AppHeader.tsx`, `frontend/src/App.tsx`):** Deleted the dead `App.css` and `AppHeader.tsx` and removed the `./App.css` import so `src/index.css` + Tailwind v4 utilities are the single styling path; removed the `text-*!` important-suffix hacks across `PageHeader`, `OverviewView`, `CreateProjectView`, `SetupRail`, `SpecMatrixDialog`, `ProfileView`, and `PlansView`.
- **Legacy token migration (`frontend/src/components/ConfidenceGauge.tsx`, `frontend/src/features/workspace/{ContextPanel,SectionOutline,DocumentEditor}.tsx`):** Replaced `tertiary`/`secondary-fixed`/`error-container` utilities with the new `success`/`warning`/`destructive-muted` tokens so `var(--color-` no longer appears in product code.
- **Deferred minor fixes:** `GeneratingView` progress now reaches 100% on the final step; `SetupRail` rows use a subject-appropriate icon (notes/file, not `Mic`); the notes textarea uses `leading-relaxed`; the History table row is fully clickable with keyboard access (`role="button"`, `tabIndex`, Enter/Space, no nested controls); the three-line prose comment was removed from `vitest.setup.ts`; the trivially-true `.history-page` assertion was dropped from `app.test.tsx`; and `vitest.setup.ts` was added to the `format`/`format:check` scripts.
- **Test & docs updates:** Updated `designSystem.test.tsx` and `readabilityAudit.test.ts` for the new semantic + status tokens while keeping the WCAG 2.1 contrast audit and the hardcoded-color audit (excluding `index.css`/favicon); refreshed `frontend/README.md` for the new stack (React 19, Vite, Tailwind v4, shadcn/ui, Radix, Geist).

### Verification
- `npm run typecheck` (`tsc --noEmit`) clean.
- `npm run lint` (`oxlint --type-aware`) 0 errors (4 pre-existing fast-refresh warnings in shadcn/feature files untouched by this task).
- `npm run format:check` (`prettier --check src vitest.setup.ts vite.config.ts vitest.config.ts`) clean.
- `npm test` (`vitest run`) — **139/139 tests passing** across 12 test files.
- `npm run build` (`vite build`) clean (`dist/assets/index-1IaRMWRm.css 50.33 kB`).

### Current Progress
- Task 7 complete on branch `feat/graphite-indigo-saas-ui`: the Graphite & Indigo design system is now the sole styling path, legacy aliases and the dead stylesheet are removed, and all five quality gates pass.

### Blockers
- None.

### Next Steps
1. Merge `feat/graphite-indigo-saas-ui` into `main` after final branch review.
2. Complete the manual GitHub default-branch switch and `origin/feat/proyekrapi-backend` deletion, then deploy `main` to Vercel.

## Production Foundation (Phase 1)

### Achievements
- **Deployment runbook (`docs/deployment-production.md`):** Documented end-to-end
  production setup for Clerk (issuer/JWKS/authorized parties + frontend publishable
  key), Neon Postgres (pooled `DATABASE_URL` + direct `DATABASE_DIRECT_URL` for
  migrations, Singapore region, pgvector reserved for Phase 2), Cloudflare R2 private
  exports (bucket CORS for signed `GET`, 600-second URL expiry), Upstash Redis REST rate
  limits (`RATE_LIMITER_UNAVAILABLE` on failure in production), Sentry DSNs (optional),
  Vercel backend container (`backend`, `"framework": "container"`) and frontend SPA
  (`frontend`, Vite) with CORS origins/regex and the CSP `connect-src`
  `https://<API_ORIGIN>` placeholder replacement step, and Xendit reserved for Phase 4.
- **Migration, health, rollback, and logs:** Documented `alembic upgrade head` against
  `DATABASE_DIRECT_URL` (the migration env reads the process environment and syncs the
  asyncpg scheme), `/` and `/api/v1/health` probes, rollback via redeploy / `alembic
  downgrade` / Neon point-in-time restore, and log locations (structured JSON request
  logs to Vercel stdout, redacted errors to Sentry).
- **Env examples:** Expanded `backend/.env.example` and `frontend/.env.example` to cover
  every Phase 1 key with safe local defaults and comments, added the missing
  `MONTHLY_PROJECT_LIMIT`/`MONTHLY_EXPORT_LIMIT` (pro-plan quotas) and the frontend
  `VITE_AUTH_MODE`/`VITE_CLERK_PUBLISHABLE_KEY`, and noted the `EXPORT_STORAGE=r2`
  production override (the Dockerfile bakes in `vercel_blob` for the migration window)
  and Xendit being reserved for Phase 4.
- **Post-deploy smoke checklist:** health/root 200s, `401` on missing token in Clerk
  mode, `404` on cross-user download, `429`/`503` rate-limit behavior, signed R2 URL
  expiry, CSP allowing Google Fonts and the API origin with no console errors, and
  `check_env.py` exit codes (`0` valid / non-production, `1` missing key).

### Verification
- `backend/uv run pytest` — all tests pass.
- `backend/uv run ruff check .` and `uv run ruff format --check .` — clean.
- `frontend/npm test` — all tests pass; `npm run typecheck`, `npm run lint`,
  `npm run format:check`, and `npm run build` — clean.
- `git ls-files` confirms no secrets, `.env`, `data/`, or build artifacts tracked.

### Blockers
- None for code. Production deployment requires provisioning Clerk, Neon, R2, Upstash,
  and the two Vercel projects, then replacing the CSP `https://<API_ORIGIN>` placeholder
  with the real backend origin.

### Next Steps
1. Merge `feat/production-foundation` into `main` after final branch review.
2. Provision Clerk/Neon/R2/Upstash/Vercel per `docs/deployment-production.md`, replace
   the CSP placeholder, run migrations, and complete the post-deploy smoke checklist.

## Phase 2 — Async Jobs and pgvector

### Achievements
- **Async project lifecycle (`backend/app/api/routes/projects_async.py`, `backend/app/api/routes/jobs.py`, `backend/app/services/jobs.py`, `backend/app/worker/inngest_functions.py`):** `POST /api/v1/projects` returns `202` with `{job_id, project_id, status: QUEUED}`; `GET /api/v1/jobs/{job_id}` reports `status`, `step`, `progress`, `error_code`, `message`, and `result_available`; list/detail/draft/export endpoints are Clerk-authenticated and owner-scoped. An optional `Idempotency-Key` replays an existing job without creating a second project or usage charge; a replay returns that job's current status, which may already be terminal (`COMPLETED`/`FAILED`) rather than `QUEUED`.
- **Inngest worker and dev fallback:** production dispatches `proyekrapi/job.requested` through `InngestDispatcher`; `project-job-requested` runs the existing pipeline with `retries=3`, stale-`RUNNING` reclaim via `JOB_STALE_SECONDS`, and idempotent retries. Development/test uses `InlineDispatcher` to run the same `run_job` in-process; no Inngest credentials are required locally.
- **Persistence and versioned drafts:** projects, jobs, generated results, metrics, section drafts, and job events persist in Neon. Draft saves use optimistic version checks and return `409 CONFLICT` on a stale version; job/project/draft/export access is scoped to the authenticated owner.
- **pgvector retrieval (`backend/app/services/vector_store.py`, `backend/migrations/versions/0002_document_chunks.py`):** `document_chunks.embedding` is `vector(768)` with an HNSW cosine index; migration `0002` creates the `vector` extension; Gemini embeddings are indexed per job and queried through `VectorStore`; job-scoped chunks are deleted when the job completes. Postgres validates embedding length and fails the job on a dimension mismatch. `GET /api/v1/health/vector` reports backend, dimension, chunk count, and latency without credentials.
- **Frontend async flow (`frontend/src/`, Tasks 2.4a–2.4c):** create returns to the polling screen, job status drives step/progress UI, terminal states hydrate the workspace/history from the server, IndexedDB is a per-user cache cleared on sign-out, and draft autosave recovers one `409` conflict without discarding editor text.
- **Smoke scripts:** `backend/scripts/smoke_test.py` remains the legacy synchronous smoke for `POST /api/v1/projects/generate`. The new `backend/scripts/async_smoke_test.py` creates a project, polls with bounded exponential backoff (1s initial, 1.5x, 10s cap), asserts `COMPLETED` with `result_available`, then requests export and logs PDF/README URLs with signing query values redacted. `--idempotency-key` accepts a stable key for safe retries; the default is a fresh random `async-smoke-<uuid>` per run, so a plain rerun creates a new project. The token is never logged; `FAILED`, unknown status, timeout, non-202 create, and non-200 export exit non-zero. Tests in `backend/tests/test_async_smoke_script.py` cover argument parsing, idempotency-key reuse, env/flag token resolution, backoff capping, success, create rejection, job failure, timeout, and missing results without live credentials.
- **Runbook and contract (`.docs/deployment-production.md`, `.docs/guide.md`, `backend/.env.example`):** documented Inngest event/signing keys and `/api/inngest` serve URL, InlineDispatcher dev behavior, pgvector extension + `VECTOR_STORE=postgres` + `EMBEDDING_PROVIDER=gemini` + 768-dimension guard, the async smoke command with expected statuses, and the production-required `EXPORT_STORAGE=r2` / `CORS_ORIGINS`. `.env.example` now defaults to `VECTOR_STORE=postgres` with Chroma explicitly labeled a local-only fallback, and the async `409`/`404` behavior is recorded in the guide.

### Verification
- **Backend:** `uv run pytest` — **252 passed, 3 skipped** (the skips are the live-Postgres pgvector/migration gates that require `TEST_DATABASE_URL`); `uv run ruff check .` clean; `uv run ruff format --check .` clean (80 files); `uv lock --check` clean.
- **Frontend:** `npm test` — **188/188 tests passing** across 17 files; `npm run typecheck` clean; `npm run lint` 0 errors (4 pre-existing fast-refresh warnings in untouched shadcn/feature files); `npm run format:check` clean; `npm run build` clean.
- **Contract audit:** `AUTOMATE`/`AUGMENT`/`NEEDS_INPUT`, `GEMASTIK`/`NASA_SPACE_APPS`/`CLIENT_HANDOVER`, job statuses `QUEUED`/`RUNNING`/`COMPLETED`/`FAILED`, job steps, and the `{error_code, message}` envelope are unchanged. No Phase 3/4 collaboration or Xendit billing feature is claimed as delivered.
- **Not verified here:** a live end-to-end run against Neon + Inngest + R2; it requires production credentials and a Clerk JWT.

### Blockers
- None for code. A live async smoke run needs a running backend with `DATABASE_URL`, Inngest keys for production, a Clerk JWT, and R2 credentials for signed exports.

### Next Steps
1. Provision Inngest (event/signing keys, serve URL `https://<backend>/api/inngest`) and confirm the `proyekrapi/job.requested` function registers and retries idempotently.
2. Run `alembic upgrade head` against Neon (vector extension, `document_chunks`, HNSW index), then confirm `GET /api/v1/health/vector` reports `postgres`, `768`, and a reachable chunk count.
3. Start the backend with `DATABASE_URL` and run `backend/scripts/async_smoke_test.py` against staging/production; verify `202` create, `COMPLETED` at `progress: 100`, `200` export, redacted signed URLs, and exit code `0`. Reuse a stable `--idempotency-key` when retrying so the run replays the existing job instead of consuming another project quota.
4. Deploy production with `EXPORT_STORAGE=r2`, `CORS_ORIGINS` set to the real frontend origin, and the CSP `https://<API_ORIGIN>` placeholder replaced.

## Phase 2 Final Review Fixes

### Achievements
- **Resume after reload:** `GET /api/v1/projects` now returns the latest `job_id` per project; the history client polls `QUEUED`/`RUNNING` rows before loading detail, shows the job timeline, and only reports an open failure for real detail errors.
- **Persisted README drafts:** migration `0005` adds `projects.readme_draft` and `projects.readme_version`; `GET /projects/{id}` returns the persisted draft with a generated-README fallback and the version; `PATCH /projects/{id}/readme` uses owner-scoped optimistic version checks and `409 CONFLICT`; the frontend autosaves README with one conflict refresh and preserves editor text.
- **Clarification regeneration:** API mode disables the legacy synchronous regeneration action with an Indonesian async notice and no longer calls `POST /projects/generate`; the mock/demo behavior remains. Full async regeneration is not yet implemented.
- **Refunds and time budget:** terminal async failures refund exactly the `usage_event_id` stored in `job.payload` idempotently; `JOB_MAX_SECONDS` (default 180) fails over-budget jobs as non-retryable `JOB_TIMEOUT`, with the Inngest function timeout set slightly higher. Full per-stage checkpoints are not yet implemented.
- **pgvector recall and guards:** Postgres queries over-fetch `top_k * 8` (cap 200) before returning `top_k`; `vector_store=postgres` + `embedding_provider=chroma_onnx` fails fast; unknown job statuses/steps log a warning when coerced; a missing section returns `404`, not `409`.
- **Timeline honesty and cache safety:** `TRANSCRIBING` now precedes `FILTERING` in the step enum/UI to match execution, detail cache writes are awaited before the first keystroke, and README versions are seeded from detail/cache.

### Verification
- **Backend:** `uv run pytest` — **266 passed, 4 skipped** (the skips are live-Postgres pgvector/migration gates that require `TEST_DATABASE_URL`); `uv run ruff check .` clean; `uv run ruff format --check .` clean; `uv lock --check` clean.
- **Frontend:** `npm test` — **193/193 tests passing** across 17 files; `npm run typecheck` clean; `npm run format:check` clean; `npm run lint` 0 errors (pre-existing fast-refresh/static-component warnings only); `npm run build` clean.

### Blockers
- None for code. The new pgvector recall regression test requires `TEST_DATABASE_URL` to run against real Postgres.

### Next Steps
1. Run `alembic upgrade head` to apply migration `0005` in staging/production.
2. Re-run the async smoke with a running Inngest worker and confirm a forced failure refunds one project unit.

## Phase 3 — Document Intelligence & Artefak

### Achievements
- **Deterministic repository facts:** `app/services/fact_pack.py` builds a `RepoFacts` pack from the already-fetched tree, recent commits, safe files, and manifests. It records language, topics, file/language counts, tree layout, tech stack (package.json, pyproject, requirements, go.mod, Cargo, composer, Gemfile, pom), server endpoints, test files/frameworks, deployment/CI, environment variable names, commits, and security counts. Missing or broken manifests degrade to empty values. Facts persist in `projects.facts` (migration `0006`).
- **User-provided metrics:** `ProjectMetrics`/`ImpactMetric` validate target users, problem, solution, impact metrics (`value`, `unit`, `source`), competitors, and assumptions. They persist in `projects.business_metrics` (migration `0007`), return additively as `ProjectDetail.business_metrics`, and reach prompts as a separate untrusted block. The operational `metrics` field is unchanged. Frontend step 04 sends them, the cache round-trips them, and the workspace card labels each value "User-provided" or "Asumsi".
- **Required artifacts:** template specs now declare tables/diagrams per section (GEMASTIK Bab 4/5, NASA sections 3/4 with English labels, Handover sections 2/3/4). Prompts list the requirements and include valid GFM table and Mermaid examples.
- **Validation and downgrade:** `app/services/artifacts.py` detects GFM tables (fenced/indented code ignored), validates Mermaid structurally, and checks percentage/currency claims against user metrics (`Rp`, `$`, `USD`, `IDR`, `EUR`, `SGD`; years and small integers ignored). Failures preserve section content, cap the mode at `AUGMENT` (never retaining `AUTOMATE`), append a language-appropriate review note, and recompute the aggregate mode.
- **Workspace preview:** Edit/Preview toggle in `DocumentEditor`; `MarkdownPreview` renders GFM tables with `react-markdown`/`remark-gfm`; `MermaidDiagram` loads Mermaid dynamically, renders via `DOMParser` (no `dangerouslySetInnerHTML`), removes scripts, and falls back to escaped source on failure. Raw HTML is skipped; links are limited to absolute http/https/mailto; images to https.
- **PDF diagrams:** `MermaidRenderer` calls `mmdc`/Chromium with a bounded timeout and hash-based cache. `render_clean_html` extracts Mermaid fences, embeds PNG data URIs, and degrades to an escaped code block plus a note when rendering is unavailable. Docker installs Node.js, Chromium, and `@mermaid-js/mermaid-cli`; `MERMAID_RENDER_ENABLED`, `MERMAID_CLI_PATH`, and `MERMAID_RENDER_TIMEOUT_SECONDS` control it.
- **Golden evals:** `backend/tests/test_document_evals.py` with a sample repo fixture verifies deterministic facts, per-template valid/missing artifacts, unsupported vs metric-backed numbers, prompt requirements, and English NASA labels.

### Verification
- **Backend:** `uv run pytest` — **368 passed, 5 skipped** (skips are live-Postgres pgvector/migration gates and a real `mmdc` render that needs the CLI); `uv run ruff check .` clean. `tests/fixtures` is excluded from pytest collection and Ruff.
- **Frontend:** `npm test` — **212 passed** across 20 files; `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build` clean. Mermaid is code-split; the main chunk grows by `react-markdown`/`remark-gfm`.
- **Not verified live:** no real `mmdc` render or PDF containing a diagram was produced in this environment (the renderer test skips when the CLI is absent). No live Neon/pgvector migration run for `0006`/`0007`.

### Blockers
- None for code. Image build now needs Chromium and `@mermaid-js/mermaid-cli`; expect a larger image and higher memory use during PDF export.
- Live external services (Neon, R2, Inngest, Clerk) still have no credentials in this environment.

### Next Steps
1. Apply migrations `0006` and `0007` in staging/production.
2. Build the Docker image and run one export with `MERMAID_RENDER_ENABLED=true`; confirm the PDF shows a diagram, then repeat with it disabled and confirm the fallback.
3. Run the async smoke with real Inngest and a GEMASTIK project; inspect the generated sections for required tables/diagrams and any downgrade notes.
4. Phase 4: Xendit billing — implemented in the section below.

## Phase 4 — Xendit Billing & Internal Plan

### Achievements
- **Server-owned catalog:** Free (3/10), Project Pack Rp29.000 one-time (1/3, no monthly reset), Pro Rp99.000/month (20/100), and hidden `internal` (unlimited, no expiry). Prices come from settings, never the client.
- **Internal plan:** resolved from `INTERNAL_CLERK_USER_IDS`/`INTERNAL_EMAILS` or `users.plan=internal`; unlimited projects/exports, no checkout, hidden from the public catalog.
- **Invoice checkout:** `POST /billing/checkout` with `Idempotency-Key` reserves a `billing_invoices` row, calls Xendit `POST /v2/invoices/`, and returns the hosted URL. Replays return the same invoice. QRIS/VA/e-wallet/card are handled by Xendit.
- **Webhooks:** `POST /webhooks/xendit` verifies `x-callback-token` with `compare_digest`, records `payment_events` uniquely per `(provider, provider_event_id)`, checks the amount, and grants exactly once. `PAID` activates Project Pack or extends Pro by one month; `EXPIRED`/`FAILED` do not grant.
- **Subscriptions (flagged):** `XENDIT_SUBSCRIPTIONS_ENABLED` enables a Payment Session `SUBSCRIPTION` (`api-version: 2026-01-01`); webhook lifecycle handles activation, successful cycles, past-due, and cancellation. Cancel-at-period-end calls the recurring plan API.
- **Entitlements:** `users.plan` mirrors the effective plan; expired Pro periods lazily downgrade to Free; Project Pack never resets; the usage/status endpoints report period end, invoices, and unlimited state.
- **Frontend:** Plans page renders server prices in IDR, starts checkout, shows period end, invoice links, cancellation, and an internal badge; the sidebar plan follows server status; mock mode keeps the selector.
- **Operations:** migration `0008_billing`; `.env.example`, guide, runbook, and `backend/scripts/billing_smoke.py`.
- **Review hardening:** subscription checkout now persists a `pending` subscription row before activation; invoice amounts are coerced and a mismatch does not consume the event (a corrected webhook can still grant); Project Pack usage is scoped from its purchase time; a zombie pending invoice is recovered by external ID lookup (or re-driven) on idempotent replay; a late EXPIRED/FAILED cannot downgrade a PAID invoice; Project Pack checkout is rejected while Pro is active; a late Pack payment during an active Pro period extends Pro by one month instead of being dropped; expired Pro rows are marked `expired`; nullable pack start times fall back to `created_at`; recovered invoices are reused only when still PENDING with a matching amount and future expiry.

### Verification
- **Backend:** `uv run pytest` — **398 passed, 5 skipped**; `uv run ruff check .` clean. Coverage includes internal/expired entitlements, invoice idempotency, price enforcement, webhook token/amount/replay, subscription flag gating, and production fail-fast.
- **Frontend:** `npm test` — **215 passed**; typecheck, lint, format, and build clean.
- **Not verified live:** no sandbox Xendit invoice was paid and no subscription cycle was observed in this environment. The smoke script and section 4.2 cover those checks.

### Blockers
- Live billing needs your Xendit sandbox keys and webhook token. No credentials are stored in the repo.
- Subscription checkout remains disabled until its sandbox flow is verified.

### Next Steps
1. Create the Xendit sandbox account, set the keys, and run `billing_smoke.py`.
2. Pay a sandbox Project Pack and Pro invoice; confirm the webhook upgrades once and replays don't extend.
3. Set your Clerk ID in `INTERNAL_CLERK_USER_IDS` for the unlimited personal account.
4. Enable `XENDIT_SUBSCRIPTIONS_ENABLED=true` only after a sandbox subscription completes and cycle webhooks are observed.

## Phase 5 — Launch Hardening

### Achievements
- **Account deletion + privacy:** `POST /api/v1/webhooks/clerk` verifies Svix signatures (`CLERK_WEBHOOK_SECRET`), deletes the user's projects, jobs, usage, and subscription, and anonymizes the user row. Billing records remain linked only to the anonymized row.
- **Retention:** `EXPORT_RETENTION_DAYS` (default 30) and `scripts/cleanup_exports.py` remove expired local exports and R2 objects under `exports/`; dry-run supported. Audio is never persisted.
- **Operational readiness:** `.docs/privacy-retention.md` (data inventory, deletion, UU PDP requests), `.docs/incident-runbook.md` (severity, first 15 minutes, rollback, Neon PITR restore, secret rotation, failure playbooks, alerts, postmortem), and a new deployment section 4.3.
- **Verification tooling:** `scripts/production_smoke.py` checks health/vector/billing plans; `scripts/load_smoke.py` measures health-endpoint p50/p95/errors.
- **Neon runtime fix:** `channel_binding` is dropped when normalizing Neon URLs for asyncpg; `sslmode` still maps to `ssl`.
- **Test isolation:** auth tests stub `VITE_AUTH_MODE`, so a local Clerk `.env` no longer breaks the suite.

### Environment verified
- Clerk: issuer and JWKS reachable; frontend is `VITE_AUTH_MODE=clerk` with a `pk_test` key; backend Clerk issuer/JWKS/authorized parties set.
- Neon: pooled runtime URL connects after the `channel_binding` fix; migrations `0001`–`0008` applied; pgvector extension present; 12 public tables; `/health/vector` reports `postgres`, `768`.
- Internal allowlist: one Clerk ID (`user_...`) and one email configured.
- Still missing for full production: `GROQ_API_KEY`, R2 bucket/keys, Inngest keys, and Xendit keys (billing disabled). `/health` shows `degraded` because those required fields are absent.

### Verification
- **Backend:** `uv run pytest` — **404 passed, 5 skipped**; `uv run ruff check .` clean.
- **Frontend:** `npm test` — **215 passed**; typecheck, lint, format, build clean.

### Blockers
- Groq, R2, Inngest, and Xendit credentials are not configured; generation, exports, async jobs, and billing cannot run end-to-end yet.
- No live load test against a deployed environment; run `load_smoke.py` after the first staging deploy.
- Clerk webhook must be registered in the dashboard with the same `CLERK_WEBHOOK_SECRET`.

### Next Steps
1. Add the remaining provider keys (Groq, R2, Inngest) and switch `/health` to `ok`.
2. Register the Clerk `user.deleted` webhook and test one deletion in staging.
3. Deploy to Vercel, run `production_smoke.py` and `load_smoke.py`, and enable the uptime monitor.
4. Schedule `cleanup_exports.py` daily and perform one Neon PITR restore drill.
