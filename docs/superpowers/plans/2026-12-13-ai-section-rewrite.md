# AI Section Rewrite — Implementation Plan

**Goal:** Persist per-section reference/context, add an AI rewrite endpoint and preview dialog, and feed the context into audits.

**Architecture:** `project_sections.extra_context` stores the material. One synchronous rewrite endpoint calls the existing LLM orchestrator. The frontend previews the result before applying.

**Spec:** `docs/superpowers/specs/2026-12-13-ai-section-rewrite-design.md`

### Task 1: Backend storage, context endpoint, and audit context

- [ ] Add migration `0010_section_context` with `extra_context` Text nullable.
- [ ] Add `ProjectSection.extra_context`.
- [ ] Add `section_contexts` to `ProjectDetail`.
- [ ] Add `PATCH /projects/{id}/sections/{section_id}/context`.
- [ ] Add repository `update_section_context`.
- [ ] Pass contexts to `audit_sections` and include them in the prompt.
- [ ] Tests: migration/model, context save, detail hydration, audit prompt contains context.
- [ ] Commit.

### Task 2: Backend rewrite endpoint

- [ ] Add `ErrorCode.REWRITE_UNAVAILABLE`.
- [ ] Add `enforce_rewrite_rate_limit` (10/min).
- [ ] Add `LLMOrchestrator.rewrite_section(...)`.
- [ ] Add `POST /projects/{id}/sections/{section_id}/rewrite`.
- [ ] Use stored draft, template guidance, facts, metrics, context, review note.
- [ ] Tests: success, empty draft `400`, LLM failure `502`, ownership `404`.
- [ ] Commit.

### Task 3: Frontend context UI and rewrite preview

- [ ] Add `SectionContext` types, `section_contexts` to `ProjectDetail`, cache round-trip.
- [ ] Add `saveSectionContext` and `rewriteSection` API clients.
- [ ] Add `sectionContexts` state, debounce save, hydrate from detail/history.
- [ ] Add collapsible “Bahan tambahan” card to the editor for every section.
- [ ] Add “Tulis ulang dengan AI” button with loading state.
- [ ] Add preview dialog with “Terapkan” / “Batal”.
- [ ] On apply: save draft, mark audit stale, run audit.
- [ ] Tests: context save, rewrite preview, cancel keeps draft, apply replaces and audits.
- [ ] Commit.

### Task 4: Verification

- [ ] `cd backend && .venv/bin/pytest -q && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
- [ ] `cd frontend && npm test -- --run && npm run typecheck && npm run lint && npm run format:check && npm run build`
- [ ] Commit any fixes.
