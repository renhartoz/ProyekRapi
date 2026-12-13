# Section Audit and Quick Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Audit every document section with deterministic checks plus one LLM pass, add per-section and all-section checks, apply clarifications with Quick Fix, and block export until every section has a fresh passing audit.

**Architecture:** One batch audit endpoint (`POST /projects/{id}/audit`) runs deterministic checks and a single LLM call for up to six sections, persists the verdict per `project_sections` row, and gates both export routes. The frontend hydrates audits from `ProjectDetail`, marks them stale on edit, and runs audits before export.

**Tech Stack:** FastAPI, SQLAlchemy/Alembic, Pydantic, Groq, React 19, TypeScript, Vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-13-section-audit-design.md`

## Global Constraints

- Confidence mapping: `> 90` AUTOMATE, `70–90` AUGMENT (pass), `< 70` NEEDS_INPUT (fail).
- A section passes only with no `error` findings and score `>= 70`.
- The `### Klarifikasi` block is excluded from numeric-claim validation.
- Missing facts/metrics are warnings, not hard failures; numeric checks are skipped without metrics.
- Missing `project_sections` rows are materialized from `result.outputs.business_sections`.
- Any missing or invalid LLM evaluation for a selected section returns `502 AUDIT_UNAVAILABLE` and persists nothing.
- Export requires a fresh `PASSED` audit for every section, on both export routes.
- README is not audited; the saved `readme_draft` is exported.
- API errors keep the `{error_code, message}` shape.
- No prose comments, `console.*`, `any`, or `dangerouslySetInnerHTML`.
- Frontend copy is Indonesian.

## Review Focus

- A draft edited after a passing audit must not export: the hash check must fail.
- A clarification figure such as `30%` must not fail the section it was written for.
- A legacy project with no section rows must not pass the gate vacuously.
- A partial LLM response must not overwrite existing passing audits.
- Exporting after editing the README must use the saved README, not the generated one.

---

### Task 1: Audit core, schema, and migration

**Files:**
- Create: `backend/app/schemas/audit.py`
- Create: `backend/app/services/section_audit.py`
- Create: `backend/migrations/versions/0009_section_audit.py`
- Modify: `backend/app/db/models.py`
- Modify: `backend/app/schemas/projects.py`
- Modify: `backend/app/core/exceptions.py`
- Test: `backend/tests/test_section_audit.py`

**Interfaces:**
- Produces: `AuditFinding`, `SectionAudit`, `ProjectAuditRequest`, `ProjectAuditResponse`
- Produces: `content_hash(content: str) -> str`
- Produces: `strip_clarification_block(content: str) -> str`
- Produces: `deterministic_findings(section_id: str, content: str, requirements: Sequence[ArtifactRequirement], metrics: ProjectMetrics | None, has_facts: bool) -> list[dict[str, str]]`
- Produces: `build_section_audit(section_id: str, content: str, score: float, review_note: str, findings: list[dict[str, str]], now: datetime) -> SectionAudit`
- Produces: `is_audit_fresh(audit: dict[str, object] | None, content: str) -> bool`
- Produces: `audit_gate_failures(sections: Sequence[tuple[str, str, dict[str, object] | None]]) -> list[str]`
- Adds `ProjectSection.audit_result: Mapped[dict[str, object] | None]`
- Adds `ProjectDetail.section_audits: dict[str, SectionAudit]`
- Adds `ErrorCode.AUDIT_REQUIRED`, `ErrorCode.AUDIT_UNAVAILABLE`

- [ ] **Step 1: Write failing core tests**

Cover: hash ignores line endings and outer whitespace; clarification block stripping; EMPTY, TOO_SHORT, PLACEHOLDER, missing/invalid artifacts, unsupported numbers, `NO_REPO_FACTS`, `NO_METRICS`; pass/fail thresholds; stale hash detection; gate names failing sections.

- [ ] **Step 2: Run tests and confirm they fail**

Run: `cd backend && .venv/bin/pytest tests/test_section_audit.py -q`
Expected: import errors.

- [ ] **Step 3: Implement schemas, service, model column, error codes, migration**

`audit_result` is JSON nullable. Migration revision `0009`, down revision `0008`.

- [ ] **Step 4: Run tests**

Run: `cd backend && .venv/bin/pytest tests/test_section_audit.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/schemas/audit.py backend/app/services/section_audit.py backend/migrations/versions/0009_section_audit.py backend/app/db/models.py backend/app/schemas/projects.py backend/app/core/exceptions.py backend/tests/test_section_audit.py
git commit -m "feat(backend): add section audit core"
```

### Task 2: LLM audit method

**Files:**
- Modify: `backend/app/services/llm.py`
- Test: `backend/tests/test_llm.py`

**Interfaces:**
- Consumes: `SectionSpec`, `TemplateSpec`, `content_hash` helpers if needed.
- Produces: `LLMOrchestrator.audit_sections(spec: TemplateSpec, facts_markdown: str, business_context: str, metrics_markdown: str, drafts: dict[str, str], deterministic: dict[str, list[dict[str, str]]]) -> dict[str, tuple[float, str]]`

- [ ] **Step 1: Write failing tests**

Valid JSON returns scores/notes; missing selected section raises `502 AUDIT_UNAVAILABLE`; invalid score raises; provider error propagates as `502`.

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && .venv/bin/pytest tests/test_llm.py -q -k audit`
Expected: attribute error.

- [ ] **Step 3: Implement prompt builder and method**

Prompt includes spec guidance, facts block, metrics block, business context, deterministic findings, and drafts, all wrapped as untrusted data. Use `groq_guardrail_model` with `groq_synthesis_model` fallback, `json_mode=True`, `temperature=0.1`.

- [ ] **Step 4: Run tests**

Run: `cd backend && .venv/bin/pytest tests/test_llm.py -q -k audit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/llm.py backend/tests/test_llm.py
git commit -m "feat(backend): add llm section audit"
```

### Task 3: Audit endpoint and materialization

**Files:**
- Modify: `backend/app/main.py`
- Modify: `backend/app/api/deps.py`
- Modify: `backend/app/api/routes/projects_async.py`
- Modify: `backend/app/db/repositories.py`
- Modify: `backend/app/services/pipeline.py`
- Test: `backend/tests/test_async_routes.py`

**Interfaces:**
- Consumes: `LLMOrchestrator.audit_sections`, `deterministic_findings`, `build_section_audit`
- Produces: `ProjectRepository.ensure_section_rows(project_id, sections) -> None`
- Produces: `ProjectRepository.set_section_audit(project_id, section_id, audit) -> None`
- Produces: `enforce_audit_rate_limit`
- Produces: `POST /api/v1/projects/{project_id}/audit`

- [ ] **Step 1: Write failing route tests**

Tests: audits one section; audits all; rejects more than six; rejects foreign project; materializes missing rows; persists verdict; returns `fresh`; re-audits after edit; LLM failure returns `502` and leaves prior audit.

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && .venv/bin/pytest tests/test_async_routes.py -q -k audit`
Expected: 404.

- [ ] **Step 3: Implement**

Add `ProjectPipeline.llm` property and `app.state.llm`. Add `AUDIT_RATE_LIMIT = 20`, `AUDIT_RATE_WINDOW_SECONDS = 60`. Build business context from `job.payload["text_notes"]` plus `result.audio_transcript`. Use `facts_to_markdown` and `metrics_to_markdown`. Persist each audit.

- [ ] **Step 4: Run tests**

Run: `cd backend && .venv/bin/pytest tests/test_async_routes.py -q -k audit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/app/api/deps.py backend/app/api/routes/projects_async.py backend/app/db/repositories.py backend/app/services/pipeline.py backend/tests/test_async_routes.py
git commit -m "feat(backend): add project audit endpoint"
```

### Task 4: Export gate on both routes

**Files:**
- Modify: `backend/app/api/routes/projects_async.py`
- Modify: `backend/app/api/routes/projects.py`
- Modify: `backend/app/db/repositories.py`
- Test: `backend/tests/test_api.py`

**Interfaces:**
- Consumes: `audit_gate_failures`, `content_hash`
- Produces: `ProjectRepository.section_audit_map(project_id) -> dict[str, dict[str, object]]`

- [ ] **Step 1: Write failing tests**

ID route exports `readme_draft`; blocks missing/stale/failed audits with `409 AUDIT_REQUIRED`; passes with all fresh PASSED. Legacy route resolves project through `job_id`; blocks tampered content; passes when hashes match.

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && .venv/bin/pytest tests/test_api.py -q -k "export and audit"`
Expected: export succeeds when it should fail.

- [ ] **Step 3: Implement**

ID route uses stored sections and `project.readme_draft`. Legacy route loads the job by `job_id` for the caller, gets the project, and validates submitted section hashes against stored audits. Raise `AppError(409, ErrorCode.AUDIT_REQUIRED, ...)` naming sections.

- [ ] **Step 4: Run tests**

Run: `cd backend && .venv/bin/pytest tests/test_api.py -q -k "export"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/api/routes/projects_async.py backend/app/api/routes/projects.py backend/app/db/repositories.py backend/tests/test_api.py
git commit -m "feat(backend): gate exports on fresh audits"
```

### Task 5: Frontend types and API client

**Files:**
- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/services/projectApi.ts`
- Modify: `frontend/src/lib/projectCache.ts`
- Test: `frontend/src/__tests__/projectApi.test.ts`

**Interfaces:**
- Produces: `AuditFinding`, `SectionAudit`, `ProjectDetail.section_audits`
- Produces: `auditProjectSections(projectId: string, sectionIds?: string[]): Promise<SectionAudit[]>`
- `createExport(projectId)` stays the only export call used by the app.

- [ ] **Step 1: Write failing client tests**

Normalizes an audit response; sends `section_ids`; throws `ApiClientError` on malformed data.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/projectApi.test.ts -t audit`
Expected: import error.

- [ ] **Step 3: Implement**

Add types and normalizer. Preserve `section_audits` in cache round-trips. Keep legacy `exportProject` only for tests.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/__tests__/projectApi.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types.ts frontend/src/services/projectApi.ts frontend/src/lib/projectCache.ts frontend/src/__tests__/projectApi.test.ts
git commit -m "feat(frontend): add audit api client"
```

### Task 6: App audit state, export preflight, Quick Fix

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/lib/projectHelpers.ts`
- Modify: `frontend/src/types.ts`
- Test: `frontend/src/__tests__/app.test.tsx`

**Interfaces:**
- Consumes: `auditProjectSections`, `createExport`
- Produces: `appendClarificationBlock(draft: string, clarification: string): string`
- Produces: App handlers `handleAuditSection(sectionId)`, `handleAuditAll()`, `handleQuickFix(sectionId, clarification)`

- [ ] **Step 1: Write failing tests**

Quick Fix appends one clarification block, clears the input, saves, and audits. Editing marks an audit stale. Export auto-audits and blocks on failure. Export uses `createExport(projectId)` and no client section payload.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/app.test.tsx -t "audit"`
Expected: failures.

- [ ] **Step 3: Implement**

Add `sectionAudits` state, hydrate from `ProjectDetail`, store on `HistoryItem`, flush pending draft saves before auditing, update audits after response, and gate export. Quick Fix appends `### Klarifikasi` or extends the last one.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/__tests__/app.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/App.tsx frontend/src/lib/projectHelpers.ts frontend/src/types.ts frontend/src/__tests__/app.test.tsx
git commit -m "feat(frontend): audit sections and quick fix"
```

### Task 7: Editor and outline UI

**Files:**
- Modify: `frontend/src/features/workspace/DocumentEditor.tsx`
- Modify: `frontend/src/features/workspace/SectionOutline.tsx`
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx`
- Test: `frontend/src/__tests__/workspace.test.tsx`
- Test: `frontend/src/__tests__/portalViews.test.tsx` if shared props change

**Interfaces:**
- Consumes: `SectionAudit`
- Produces props: `sectionAudits`, `isAuditing`, `onAuditSection`, `onAuditAll`, `onQuickFix`

- [ ] **Step 1: Write failing UI tests**

Shows "Belum diperiksa" without an audit; "Lulus audit" with a fresh PASSED audit; findings with a FAILED audit; Quick Fix button enabled when clarification text exists; "Periksa semua" calls the handler.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/workspace.test.tsx -t "audit"`
Expected: failures.

- [ ] **Step 3: Implement**

Toolbar button "Periksa bagian"; outline header "Periksa semua"; per-section status label/icon driven by audit freshness and status; Quick Fix replaces the disabled regenerate button. Keep `.clarification-submit` as the Quick Fix class.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/__tests__/workspace.test.tsx src/__tests__/portalViews.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/features/workspace/DocumentEditor.tsx frontend/src/features/workspace/SectionOutline.tsx frontend/src/features/workspace/WorkspaceView.tsx frontend/src/__tests__/workspace.test.tsx frontend/src/__tests__/portalViews.test.tsx
git commit -m "feat(frontend): add section audit controls"
```

### Task 8: Full verification

**Files:** none.

- [ ] **Step 1: Backend full suite**

Run: `cd backend && .venv/bin/pytest -q`
Expected: PASS.

- [ ] **Step 2: Backend lint/type**

Run: `cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/mypy app`
Expected: clean.

- [ ] **Step 3: Frontend suite**

Run: `cd frontend && npm test -- --run`
Expected: PASS.

- [ ] **Step 4: Frontend typecheck/lint/format/build**

Run: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm run build`
Expected: clean.

- [ ] **Step 5: Migration smoke**

Run: `cd backend && .venv/bin/alembic upgrade head && .venv/bin/alembic downgrade -1 && .venv/bin/alembic upgrade head`
Expected: no errors.

- [ ] **Step 6: Commit any fixes**

```bash
git add -A
git commit -m "chore: verify section audit rollout"
```
