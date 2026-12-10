# ProyekRapi AI Frontend Audit & Integration Fix Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all backend integration crashes, API contract mismatches, UX bugs, and quality-gate gaps in the teammate's `frontend/` React + Vite + Tailwind CSS v4 app so it integrates seamlessly with the live FastAPI backend while preserving the teammate's custom design and assets.

**Architecture:** Keep the teammate's Vite + React 19 + TypeScript + Tailwind CSS v4 visual architecture (port `3000`, matching backend CORS), extract pure helpers and focused feature components out of the 1,257-line `App.tsx`, align `projectApi.ts` and `types.ts` 1:1 with `.docs/guide.md` and `backend/`, add Vitest + Prettier + type-aware oxlint, and optionally expose `safe_files` additively in `.docs/guide.md` + `backend/` so the workspace's "Berkas Aman" list populates live.

**Tech Stack:** React 19, TypeScript (`strict: true`), Vite, Tailwind CSS v4, Lucide React, Vitest, Prettier, oxlint (`typeAware`), plus optional FastAPI/Pydantic additive field in `backend/`.

**Spec:** `.docs/spec.md`, `.docs/guide.md`, `.agents/rules/global_rules.md`, and `backend/app/schemas/project.py`.

## Global Constraints

- **Preserve teammate design:** Keep all existing custom branding assets (`src/assets/*`), light/dark themes, and CSS class hooks in `src/App.css` intact (only strip CSS prose comments and preserve all styling behavior).
- **Zero hand-written comments & zero `console.log`:** Remove comments in `src/App.tsx` and `src/App.css`; never introduce comments or `console.log()` in any edited/created TS/TSX/CSS/Python file.
- **Strict TypeScript & API safety:** Keep `strict: true`, zero `any`, validate API boundary payloads cleanly, never use `dangerouslySetInnerHTML`.
- **Exact API contract (`.docs/guide.md`):**
  - Base URL `http://localhost:8000/api/v1` (configurable via `VITE_API_BASE_URL`).
  - Endpoints: `POST /projects/generate` (`multipart/form-data`), `POST /projects/export` (`application/json`), `GET /downloads/{filename}`. Never call nonexistent endpoints like `/projects/{job_id}/clarifications`.
  - Uppercase enums: `AUTOMATE`, `AUGMENT`, `NEEDS_INPUT` and `GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`.
  - Uniform error envelope: `{"error_code": "...", "message": "..."}`.
  - Any schema addition (e.g., `security_report.safe_files`) MUST update `.docs/guide.md` first before changing `backend/`.
- **Quality gates:** Pass `npm run typecheck`, `npm run lint` (`oxlint`), `npm run format:check` (`prettier`), `npm test` (`vitest`), and `npm run build` in `frontend/` (and `pytest` + `ruff` in `backend/` if Task 2 is included).

## Audit Findings Summary (What Needs Fixing)

1. **CRITICAL — White-screen crash on `security_report.safe_files` (`frontend/src/App.tsx:659,666,669,675,685`):** Backend returns `{scanned_files_count, blocked_sensitive_files}` per `guide.md` without `safe_files`, causing `TypeError: Cannot read properties of undefined (reading 'length')` on every live backend response.
2. **CRITICAL — `NEEDS_INPUT` dead-end & nonexistent endpoint (`frontend/src/services/projectApi.ts:88-101`, `frontend/src/App.tsx:467-513,798-835`):** Posts to nonexistent `POST /api/v1/projects/{job_id}/clarifications` (404), ignores backend's `review_note` (reads nonexistent `clarification_question`), locks `NEEDS_INPUT` textarea to `readOnly`, and blocks Export permanently.
3. **HIGH — Default mock mode traps live demos (`frontend/src/services/projectApi.ts:14`, `frontend/.env.example`):** `isMockApi` defaults to `true` when `.env.local` is omitted, silently returning fake data and blocking export with no visible mode indicator; `request<T>` casts `result as T` without validating payload structure or exposing `error_code`.
4. **MEDIUM — UX & integration bugs in `App.tsx`:**
   - Simultaneous `Promise.all` downloads (`App.tsx:533-536`) trigger Chromium's multi-download blocker; stagger downloads sequentially.
   - Dead "Bantuan" button (`App.tsx:1243`) has no click handler.
   - `.generation-step.active` / `.complete` styles already exist in `App.css:620-637` but `App.tsx:569-577` renders steps statically.
   - `section.title.replace(/^Bab \d+: /, '')` (`App.tsx:758`) misses numbered English/handover prefixes (`1. ...`).
   - `AppHeader` avatar (`App.tsx:196`) is missing `onError={handleProfileImageError}`.
   - `handleExport` uses live form `template` & `repoUrl` instead of the generated job's metadata; History and Notifications stay hardcoded mock items instead of recording real generated/exported sessions.
5. **MEDIUM — Quality gates & maintainability (`global_rules.md`):**
   - `App.tsx` is a 1,257-line monolith; extract pure helpers and focused components.
   - Zero unit tests (missing `Vitest`), missing `prettier`, `oxlint` not running type-aware checks, and comments present in `App.tsx:141` and `App.css`.

## Review Focus

1. **Live backend response with `safe_files` omitted or empty (`{scanned_files_count: 24, blocked_sensitive_files: ['.env']}`):** Frontend must normalize `safe_files` to `[]` without throwing and display accurate counts — pinned in Task 3 (`test_normalize_project_result_handles_missing_safe_files`).
2. **`NEEDS_INPUT` chapter returned from backend with `review_note` set and no `clarification_question`:** Banner must display `review_note`, user can either edit inline & export OR submit clarification via `POST /api/v1/projects/generate` with context appended (never calling `/clarifications`) — pinned in Task 3 & Task 4 tests.
3. **Backend `{error_code, message}` errors (`INVALID_REPO_URL`, `MISSING_CONTEXT`, `RATE_LIMIT_EXCEEDED`) and non-JSON/network errors:** `projectApi.ts` must surface a typed `ApiClientError` preserving `errorCode`, `status`, and `message` — pinned in Task 3 (`test_project_api_surfaces_structured_backend_errors`).
4. **Sequential staggered downloads:** Exporting triggers PDF then Markdown download cleanly without simultaneous-click race, while still rendering fallback download links in toast — pinned in Task 3 (`test_download_export_artifacts_staggers_downloads`).
5. **Zero `dangerouslySetInnerHTML`, zero comments, zero `console.log`, and clean `tsc` / `oxlint` / `prettier` / `vite build`:** Verified mechanically in Task 5.

## File Structure

| Path | Responsibility |
| --- | --- |
| `.docs/guide.md`, `backend/app/schemas/project.py`, `backend/app/services/pipeline.py`, `backend/tests/test_api.py` | *(Task 2 — optional/recommended)* Add additive `safe_files: list[str]` to `SecurityReport` so Panel Kiri shows real scanned safe files per `spec.md` |
| `frontend/package.json`, `frontend/package-lock.json`, `frontend/.oxlintrc.json`, `frontend/.prettierrc.json`, `frontend/vitest.config.ts`, `frontend/.env.example` | Install deps, configure Vitest, Prettier, type-aware oxlint, and live-API default `.env.example` |
| `frontend/src/types.ts` | Exact TypeScript contracts matching `.docs/guide.md` (`ApiErrorResponse`, optional `safe_files`, `SessionHistoryItem`) |
| `frontend/src/lib/audio.ts` | Pure WAV encoder (`audioBufferToWav`, `convertRecordingToWav`) and `validateAudioFile` |
| `frontend/src/lib/projectHelpers.ts` | `deriveProjectTitle`, `stripSectionPrefix`, `normalizeProjectResult`, `buildClarificationNotes`, `downloadFile`, `downloadExportArtifacts` |
| `frontend/src/services/projectApi.ts` | `ApiClientError`, runtime response validator, `generateProject`, `exportProject`, `isMockApi` (live API default, `VITE_API_MODE=mock` opt-in) |
| `frontend/src/mocks/projectResult.ts` | Contract-aligned mock payload (matching `guide.md` without `clarification_question`) |
| `frontend/src/components/AppHeader.tsx` | Shared header navigation with `onError` avatar guard and optional mock-mode indicator |
| `frontend/src/features/generator/GeneratingView.tsx` | Animated 4-step processing tracker using existing `.generation-step.active` / `.complete` styles |
| `frontend/src/features/generator/CreateProjectView.tsx` | Setup form (repo URL, allowed folders, template cards, audio upload/record, text notes, working Bantuan panel) |
| `frontend/src/features/workspace/WorkspaceView.tsx` | Split-screen workspace: security badge, safe/blocked file lists, audio transcript, confidence meter, Technical & Business tabs (`AUTOMATE` / `AUGMENT` / editable + re-generatable `NEEDS_INPUT`) |
| `frontend/src/features/portal/PortalViews.tsx` | Landing, Dashboard, Plans, Notifications, History (live session records), Settings, and Profile views |
| `frontend/src/App.tsx` | Thin root state coordinator wiring views, live session history/notifications, and API calls |
| `frontend/src/__tests__/*.test.ts` | Vitest unit tests covering `projectApi`, `projectHelpers`, `audio`, and `NEEDS_INPUT`/guardrail helpers |

---

### Task 1: Toolchain Setup (`npm install`, Vitest, Prettier, oxlint, Comment Cleanup)

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`, `frontend/.oxlintrc.json`, `frontend/.env.example`, `frontend/src/App.css`, `frontend/README.md`
- Create: `frontend/.prettierrc.json`, `frontend/vitest.config.ts`

**Interfaces:**
- Produces working `npm test`, `npm run lint`, `npm run format`, `npm run format:check`, `npm run typecheck`, and `npm run build` scripts in `frontend/`.

- [ ] **Step 1: Install existing dependencies and verify baseline build/typecheck/lint**

Run inside `frontend/`: `npm install && npm run typecheck && npm run lint && npm run build`
Expected: Confirms baseline passes (or surfaces any dependency issue immediately before edits).

- [ ] **Step 2: Add `vitest`, `jsdom`, `prettier`, and `oxlint-tsgolint` (if needed for `--type-aware`) as devDependencies and add scripts**

Update `frontend/package.json` scripts:
- `"lint": "oxlint --type-aware"` (verify oxlint 1.94 supports `--type-aware` cleanly; fallback to `"oxlint"` only if `oxlint-tsgolint` is incompatible with TS 7 — record any ruling)
- `"format": "prettier --write src"`
- `"format:check": "prettier --check src"`
- `"test": "vitest run"`

Create `frontend/.prettierrc.json` matching the teammate's existing style (`singleQuote: true`, `semi: false`, `printWidth: 100`, `trailingComma: "all"`), and `frontend/vitest.config.ts` (`environment: 'node'`).
Update `frontend/.env.example` to set `VITE_API_MODE=api` and `VITE_API_BASE_URL=http://localhost:8000/api/v1`.
Remove the 5 CSS comments in `frontend/src/App.css` (`lines 1406, 1698, 1971, 2246, 2331`).

- [ ] **Step 3: Verify toolchain commands succeed**

Run inside `frontend/`: `npm run typecheck && npm run lint && npm run build`
Expected: Exit code 0 with zero errors.

- [ ] **Step 4: Commit Task 1**

```bash
git add frontend/.env.example frontend/.gitignore frontend/.oxlintrc.json frontend/.prettierrc.json frontend/package.json frontend/package-lock.json frontend/vitest.config.ts frontend/src/App.css
git commit -m "chore(frontend): configure Vitest, Prettier, oxlint, and live API env defaults"
```

---

### Task 2: *(Recommended)* Add Additive `safe_files` to `.docs/guide.md` & `backend/` `SecurityReport`

**Files:**
- Modify: `.docs/guide.md`
- Modify: `backend/app/schemas/project.py`
- Modify: `backend/app/services/pipeline.py`
- Test: `backend/tests/test_config_and_schemas.py`, `backend/tests/test_api.py`

**Interfaces:**
- Produces: `SecurityReport.safe_files: list[str] = Field(default_factory=list)` populated from `sorted(extracted.safe_files.keys())` in `ProjectPipeline.generate`, matching `.docs/spec.md` ("daftar file aman yang dipindai").

- [ ] **Step 1: Update `.docs/guide.md` first (contract single source of truth)**

Add `"safe_files": ["src/main.py", "package.json"]` to the `security_report` example in `.docs/guide.md`.

- [ ] **Step 2: Write failing backend assertions for `security_report.safe_files`**

Add assertions in `backend/tests/test_config_and_schemas.py` (default `safe_files == []` for backwards compatibility and populated list serialization) and `backend/tests/test_api.py` (`test_pipeline_security_gate_blocks_env_before_fetch_and_sanitizes_before_rag` asserting `safe_files == ["src/config.py"]` and `".env" not in result.security_report.safe_files`).

- [ ] **Step 3: Run backend tests to verify RED failure**

Run inside `backend/`: `.venv/bin/pytest tests/test_config_and_schemas.py tests/test_api.py -v`
Expected: FAIL because `SecurityReport` does not yet define `safe_files`.

- [ ] **Step 4: Add `safe_files: list[str] = Field(default_factory=list)` to `SecurityReport` and populate it in `ProjectPipeline.generate`**

- [ ] **Step 5: Run full backend verification**

Run inside `backend/`: `.venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: All backend tests pass, Ruff exits 0.

- [ ] **Step 6: Commit Task 2**

```bash
git add .docs/guide.md backend/app/schemas/project.py backend/app/services/pipeline.py backend/tests/test_config_and_schemas.py backend/tests/test_api.py
git commit -m "feat(backend): expose scanned safe_files list in SecurityReport per spec"
```

---

### Task 3: Fix API Client, Types, Pure Helpers & Audio Utilities with Vitest TDD

**Files:**
- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/services/projectApi.ts`
- Modify: `frontend/src/mocks/projectResult.ts`
- Create: `frontend/src/lib/audio.ts`
- Create: `frontend/src/lib/projectHelpers.ts`
- Test: `frontend/src/__tests__/projectHelpers.test.ts`
- Test: `frontend/src/__tests__/projectApi.test.ts`
- Test: `frontend/src/__tests__/audio.test.ts`

**Interfaces:**
- Produces:
  - `src/types.ts`: `TemplateType`, `AutonomyMode`, `ApiErrorCode`, `ApiErrorResponse`, `BusinessSection` (`review_note: string | null`, no required `clarification_question`), `SecurityReport` (`scanned_files_count`, `safe_files: string[]`, `blocked_sensitive_files: string[]`), `ProjectResult`, `GenerateProjectInput`, `ExportBusinessSection`, `ExportProjectInput`, `ExportProjectResult`, `HistoryItem`
  - `src/lib/projectHelpers.ts`:
    - `deriveProjectTitle(repoUrl: string): string`
    - `stripSectionPrefix(title: string): string`
    - `normalizeProjectResult(raw: unknown): ProjectResult` (validates structure, defaults missing `safe_files` to `[]`, normalizes `audio_transcript` to `string`)
    - `buildClarificationNotes(baseNotes: string, sectionTitle: string, clarification: string): string`
    - `isSectionNeedsInputResolved(section: BusinessSection, draft: string): boolean`
    - `downloadFile(url: string, filename: string): Promise<void>`
    - `downloadExportArtifacts(urls: ExportProjectResult['download_urls'], delayMs?: number): Promise<void>`
  - `src/lib/audio.ts`: `MAX_AUDIO_BYTES`, `validateAudioFile(file: File): string | null`, `audioBufferToWav(audioBuffer: AudioBuffer): Blob`, `convertRecordingToWav(recording: Blob): Promise<File>`
  - `src/services/projectApi.ts`: `ApiClientError(message: string, status: number, errorCode?: string)`, `isMockApi` (`import.meta.env.VITE_API_MODE === 'mock'`), `generateProject(input: GenerateProjectInput): Promise<ProjectResult>`, `exportProject(input: ExportProjectInput): Promise<ExportProjectResult>` (no nonexistent `submitClarification` endpoint!)

- [ ] **Step 1: Write failing Vitest unit tests**

Create `frontend/src/__tests__/projectHelpers.test.ts`, `frontend/src/__tests__/projectApi.test.ts`, and `frontend/src/__tests__/audio.test.ts` covering:
- `normalizeProjectResult` accepting exact `guide.md` payload WITHOUT `safe_files` (defaults `safe_files` to `[]`) and rejecting malformed payloads.
- `deriveProjectTitle` handling `https://github.com/user/repo`, `.git`, trailing `/`, and empty strings.
- `stripSectionPrefix` stripping `Bab 1: `, `1. `, and leaving unnumbered titles intact.
- `buildClarificationNotes` appending section clarification cleanly to existing or empty `textNotes`.
- `isSectionNeedsInputResolved` returning `false` when unchanged/empty and `true` once the user edits content.
- `projectApi.generateProject` sending exact `FormData` keys (`repo_url`, `template_type`, `audio_file`, `text_notes`, `allowed_folders`), validating response, and throwing `ApiClientError` preserving `error_code` (`INVALID_REPO_URL`, `MISSING_CONTEXT`, `RATE_LIMIT_EXCEEDED`).
- `projectApi.exportProject` sending exact `guide.md` JSON keys (`job_id`, `template_type`, `project_title`, `technical_readme`, `business_sections`) and validating `download_urls`.
- `validateAudioFile` allowing `.mp3`, `.wav`, `.m4a` `<= 25MB` and rejecting `.ogg` or `> 25MB`; `audioBufferToWav` emitting valid `RIFF`/`WAVE` header bytes.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run inside `frontend/`: `npm test`
Expected: FAIL because `src/lib/projectHelpers.ts` and `src/lib/audio.ts` do not exist yet.

- [ ] **Step 3: Implement `src/types.ts`, `src/lib/audio.ts`, `src/lib/projectHelpers.ts`, `src/services/projectApi.ts`, and update `src/mocks/projectResult.ts`**

Ensure strictly zero comments, zero `console.log`, zero `any`, clean runtime narrowing, and exact `guide.md` compliance.

- [ ] **Step 4: Run tests, typecheck, lint, and format check**

Run inside `frontend/`: `npm test && npm run typecheck && npm run lint && npm run format:check`
Expected: All Vitest tests pass, zero lint/type/format errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add frontend/src/types.ts frontend/src/lib frontend/src/services/projectApi.ts frontend/src/mocks/projectResult.ts frontend/src/__tests__
git commit -m "fix(frontend): align API client, types, and pure helpers with guide.md contract"
```

---

### Task 4: Decompose `App.tsx`, Fix All Workspace/Generator UX Bugs & Wire Live State

**Files:**
- Create: `frontend/src/components/AppHeader.tsx`
- Create: `frontend/src/features/generator/GeneratingView.tsx`
- Create: `frontend/src/features/generator/CreateProjectView.tsx`
- Create: `frontend/src/features/workspace/WorkspaceView.tsx`
- Create: `frontend/src/features/portal/PortalViews.tsx`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/README.md`

**Interfaces:**
- Consumes: `src/types.ts`, `src/lib/audio.ts`, `src/lib/projectHelpers.ts`, `src/services/projectApi.ts`.
- Produces: Cleanly modularized UI preserving 100% of existing CSS classes and visual themes while fixing every audited bug:
  1. `WorkspaceView`:
     - Safe rendering of `security_report.safe_files` (shows list when populated, gracefully displays `scanned_files_count` summary without crashing when empty).
     - `NEEDS_INPUT` sections show `section.review_note` in `.clarification-banner`, allow direct inline editing in the textarea (so editing unlocks Export!), AND keep a clarification textarea whose submit button calls `onRegenerateWithClarification(sectionId, clarification)` -> calls the REAL `POST /api/v1/projects/generate` with `buildClarificationNotes(...)` appended to `text_notes`.
     - Uses `stripSectionPrefix(section.title)` in the sidebar nav so `GEMASTIK`, `NASA_SPACE_APPS`, and `CLIENT_HANDOVER` all render without duplicate numbering.
     - Displays `AUTOMATE` green badge ("Terverifikasi otomatis"), `AUGMENT` yellow highlighted editor + `review_note` banner, and `NEEDS_INPUT` clarification banner.
  2. `GeneratingView`:
     - Cycles `.generation-step.active` and `.generation-step.complete` cleanly using a timed `useEffect` interval while `isGenerating` is true (skipping/completing step 3 immediately if no `audioFile`).
  3. `CreateProjectView`:
     - Wires the "Bantuan" button to toggle an inline help panel explaining GitHub URL format, optional folder isolation (`src, app`), audio/text requirement, and Hybrid Guardrails (`AUTOMATE` / `AUGMENT` / `NEEDS_INPUT`).
     - Shows a clear banner if `isMockApi` is enabled.
  4. `AppHeader` & `PortalViews`:
     - Adds `onError={onProfileImageError}` to `AppHeader` avatar `<img>`.
     - Updates session `history` and `notifications` dynamically whenever a real project is generated or exported (clicking a real history item reopens that exact generated project in Workspace!).
  5. `App.tsx`:
     - Tracks `activeJobTemplate` and `activeJobTitle` (derived at generate time so later form edits cannot desync exports).
     - Uses staggered `downloadExportArtifacts(result.download_urls)` on export.
     - Zero comments, zero `console.log`, zero `any`, zero `dangerouslySetInnerHTML`.
  6. `frontend/README.md`:
     - Updates API documentation (removes mention of nonexistent `/clarifications` endpoint, documents live `VITE_API_MODE=api` default, `npm test`, and `npm run format:check`).

- [ ] **Step 1: Create modular components (`AppHeader`, `GeneratingView`, `CreateProjectView`, `WorkspaceView`, `PortalViews`) and refactor `App.tsx`**

- [ ] **Step 2: Update `frontend/README.md` to match the real API contract and commands**

- [ ] **Step 3: Format and run all frontend checks**

Run inside `frontend/`: `npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: Zero errors across TypeScript, oxlint, Prettier, Vitest, and Vite production build.

- [ ] **Step 4: Commit Task 4**

```bash
git add frontend/src frontend/README.md
git commit -m "refactor(frontend): decompose App.tsx and fix workspace guardrails, progress tracker, and live state"
```

---

### Task 5: End-to-End Integration Verification, Policy Audit & Handoff

**Files:**
- Modify: `.docs/HANDOFF.md`

- [ ] **Step 1: Run zero-comment / zero-`console.log` / zero-`dangerouslySetInnerHTML` check across `frontend/src/`**

Run: verify no `//` prose comments, no `/*` CSS comments, no `console.log`, and no `dangerouslySetInnerHTML` in `frontend/src/`.

- [ ] **Step 2: Run full backend + frontend verification suites**

- Backend (`backend/`): `uv lock --check && .venv/bin/pytest -v && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
- Frontend (`frontend/`): `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`

- [ ] **Step 3: Live integration smoke check (Backend `8000` + Frontend `3000` CORS & API roundtrip)**

Verify `uvicorn` on `localhost:8000` + Vite dev server on `localhost:3000` respond cleanly (`OPTIONS` CORS preflight from `http://localhost:3000`, `POST /api/v1/projects/generate`, `POST /api/v1/projects/export`, `GET /api/v1/downloads/...`) and return exact `ProjectResult` shape accepted by `normalizeProjectResult`.

- [ ] **Step 4: Update `.docs/HANDOFF.md` and commit remaining frontend untracked files (`index.html`, `public/`, `vite.config.ts`, `tsconfig.json`, `src/assets/`, `src/main.tsx`, `src/index.css`, `src/vite-env.d.ts`)**

```bash
git add frontend .docs/HANDOFF.md
git commit -m "docs: record frontend integration fixes and full-stack verification in HANDOFF.md"
```
