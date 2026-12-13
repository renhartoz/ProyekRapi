# Audit Export Override, Section Labels, and Formatting Toggle — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow confirmed export of unverified sections, label failing sections as `Bab N`, and make formatting buttons toggle existing wrappers including combined bold + italic.

**Architecture:** Server-side `acknowledge_unverified` query flag on both export routes; frontend modal confirmation. A shared `formatSectionRef` helper formats section ids. `applyMarkdownCommand` gains wrapper parsing and toggle behavior.

**Tech Stack:** FastAPI, pytest, React 19, TypeScript, Vitest, Radix Dialog.

**Spec:** `docs/superpowers/specs/2026-12-13-audit-export-override-format-toggle-design.md`

## Global Constraints

- Server enforces the override; frontend-only confirmation is insufficient.
- Exported files stay clean; no watermark.
- Legacy export still rejects content that does not match a stored audit hash.
- Confirmation uses the existing `Dialog` component and does not shift the workspace.
- `sec_1` → `Bab 1` in all audit/export messages.
- No `any`, no `dangerouslySetInnerHTML`.

---

### Task 1: Section labels and export override on the backend

**Files:**
- Modify: `backend/app/services/section_audit.py`
- Modify: `backend/app/api/routes/projects_async.py`
- Modify: `backend/app/api/routes/projects.py`
- Test: `backend/tests/test_section_audit.py`
- Test: `backend/tests/test_async_routes.py`

**Interfaces:**
- Produces: `format_section_ref(section_id: str) -> str`
- Both export routes accept `acknowledge_unverified: bool = False`.

- [ ] **Step 1: Write failing tests**

- `format_section_ref("sec_2") == "Bab 2"`.
- Project export without acknowledgement returns `409` and the message contains `Bab 1`, not `sec_1`.
- Project export with `?acknowledge_unverified=true` returns `200` even with a missing/failed audit.
- Legacy export with `acknowledge_unverified=true` still returns `409` for tampered content.

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && .venv/bin/pytest tests/test_section_audit.py tests/test_async_routes.py -q -k "section_ref or acknowledge"`
Expected: failures.

- [ ] **Step 3: Implement**

Add `format_section_ref` and use it in both `AUDIT_REQUIRED` messages. Add the query parameter to both route signatures. Proceed when `acknowledge_unverified` is true, but keep the legacy hash check.

- [ ] **Step 4: Run tests**

Run: `cd backend && .venv/bin/pytest tests/test_section_audit.py tests/test_async_routes.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/section_audit.py backend/app/api/routes/projects_async.py backend/app/api/routes/projects.py backend/tests/test_section_audit.py backend/tests/test_async_routes.py
git commit -m "feat(backend): allow acknowledged unverified exports"
```

### Task 2: Frontend export confirmation modal and labels

**Files:**
- Modify: `frontend/src/lib/projectHelpers.ts`
- Modify: `frontend/src/services/projectApi.ts`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/__tests__/projectHelpers.test.ts`
- Modify: `frontend/src/__tests__/projectApi.test.ts`
- Modify: `frontend/src/__tests__/app.test.tsx`

**Interfaces:**
- Produces: `formatSectionRef(sectionId: string): string`
- Produces: `createExport(projectId: string, options?: { acknowledgeUnverified?: boolean }): Promise<DownloadUrls>`
- App state: `pendingExportWarning: string[] | null`.

- [ ] **Step 1: Write failing tests**

- `formatSectionRef('sec_1') === 'Bab 1'`.
- `createExport` appends `acknowledge_unverified=true` only when requested.
- App export with failing audits opens the dialog and does not call export.
- Confirming the dialog calls export with the acknowledgement flag.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/projectHelpers.test.ts src/__tests__/projectApi.test.ts src/__tests__/app.test.tsx -t "Bab|acknowledge|export"`
Expected: failures.

- [ ] **Step 3: Implement**

Add the label helper. Refactor `handleExport` so the actual export is a `performExport(projectId, audits, acknowledge)` function. When failing sections exist, set `pendingExportWarning` and return. Render a `Dialog` with the failing `Bab N` list and “Batal” / “Tetap ekspor”. On confirm, clear the warning and call `performExport(..., true)`.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/__tests__/projectHelpers.test.ts src/__tests__/projectApi.test.ts src/__tests__/app.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/projectHelpers.ts frontend/src/services/projectApi.ts frontend/src/App.tsx frontend/src/__tests__/projectHelpers.test.ts frontend/src/__tests__/projectApi.test.ts frontend/src/__tests__/app.test.tsx
git commit -m "feat(frontend): confirm unverified export"
```

### Task 3: Formatting toggle

**Files:**
- Modify: `frontend/src/lib/markdownTools.ts`
- Test: `frontend/src/__tests__/markdownTools.test.ts`
- Test: `frontend/src/__tests__/markdownPreview.test.tsx`

**Interfaces:**
- `applyMarkdownCommand` keeps its signature and returns `MarkdownEdit`.

- [ ] **Step 1: Write failing toggle tests**

- `**bold**` selected + bold → `bold`
- `*italic*` selected + italic → `italic`
- `~~coret~~` selected + strikethrough → `coret`
- `<u>garis</u>` selected + underline → `garis`
- `***bold italic***` selected + bold → `*bold italic*`
- `***bold italic***` selected + italic → `**bold italic**`
- `**bold**` selected + italic → `***bold italic***`
- `*italic*` selected + bold → `***bold italic***`
- Text selected inside surrounding markers, e.g. cursor selects `bold` in `**bold**`, also toggles off.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/markdownTools.test.ts -t "toggle"`
Expected: failures.

- [ ] **Step 3: Implement**

Add a wrapper parser for `***`, `**`, `*`, `~~`, and `<u>`. Expand the selection to include directly surrounding wrappers, remove or add only the target wrapper, and keep the other half of combined bold + italic. Keep the existing placeholder behavior when there is no selection or word.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/__tests__/markdownTools.test.ts src/__tests__/markdownPreview.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/markdownTools.ts frontend/src/__tests__/markdownTools.test.ts
git commit -m "feat(frontend): toggle markdown formatting"
```

### Task 4: Full verification

- [ ] **Step 1: Frontend**

Run: `cd frontend && npm test -- --run && npm run typecheck && npm run lint && npm run format:check && npm run build`

- [ ] **Step 2: Backend**

Run: `cd backend && .venv/bin/pytest -q && .venv/bin/ruff check . && .venv/bin/ruff format --check .`

- [ ] **Step 3: Commit any fixes directly on `main`**
