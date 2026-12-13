# Section Audit and Quick Fix — Design

## Intent

Manual edits currently count as resolved as soon as they differ from the generated text. A `NEEDS_INPUT` section can be marked "Dilengkapi manual" with unsupported claims and missing required tables, then exported. The audit that runs during generation never sees manual edits.

This change adds an explicit, repeatable audit for every section, a per-section "Periksa bagian" action, a "Periksa semua" pass, and a Quick Fix that applies clarification text and audits it. Export is gated on audits that match the current content.

## Goals

- Audit one section or all sections, returning a verdict, confidence, and concrete findings.
- Persist audits per section and invalidate them automatically when the draft changes.
- Quick Fix appends the clarification as a marked block, saves it, then audits it. The section counts as resolved only if the audit passes.
- Block export until every section has a passing audit matching its current content.
- Surface status per section in the outline and editor.

## Non-goals

- Rewriting or regenerating section text with an LLM.
- Re-fetching or re-indexing the repository for an audit.
- Changing the generation pipeline's guardrail step.
- Billing or plan changes.

## Anti-goals

- Any edit counting as resolved without an audit.
- Exporting an unaudited, stale, or failed section.
- Silently discarding user draft content.

## Constraints

- Confidence thresholds stay aligned with generation: `> 90` AUTOMATE, `70–90` AUGMENT (pass), `< 70` NEEDS_INPUT (fail).
- Deterministic failures fail regardless of LLM score: empty content, too short, leftover placeholders, missing required tables/Mermaid, invalid Mermaid, unsupported percentage/currency claims.
- Vector evidence is deleted after generation. The audit uses persisted `projects.facts`, `projects.business_metrics`, the job payload (`text_notes`) and `result.audio_transcript`, plus the template spec. No repo access.
- Missing `facts` or `business_metrics` are tolerated: the audit records `NO_REPO_FACTS` / `NO_METRICS` warnings, skips deterministic numeric checks when metrics are absent, and the LLM prompt states that repository evidence is unavailable.
- The README is not audited. The README draft is exported exactly as saved.
- One LLM call per audit request, maximum six sections per request.
- API errors keep the `{error_code, message}` shape.
- No prose comments, `console.*`, `any`, or `dangerouslySetInnerHTML`.
- Existing frontend and backend conventions apply (Vitest, pytest, Prettier, oxlint, ruff).

## Approaches

1. **Batch endpoint (chosen).** `POST /projects/{id}/audit` accepts an optional `section_ids` list. Deterministic checks run per section; one LLM call scores the selected sections together. Results persist per section. Both UI actions use the same endpoint, and export is enforced server-side.
2. **Per-section endpoint with client fan-out.** Faster first result and granular progress, but six LLM calls per full audit, more failure handling, and the gate still waits for every result. Rejected for cost and complexity.
3. **Async Inngest audit job.** Robust retries, but adds queue latency to an action that should feel immediate. Rejected as overkill.

## Design

### Storage

Migration `0009_section_audit` adds `project_sections.audit_result` (nullable JSON).

```json
{
  "status": "PASSED",
  "score": 82.0,
  "mode": "AUGMENT",
  "review_note": "Perkuat bukti untuk klaim dampak.",
  "content_hash": "sha256:...",
  "checked_at": "2026-12-13T06:10:00Z",
  "findings": [
    { "code": "MISSING_TABLE", "severity": "error", "message": "Tabel target SDGs belum ada." }
  ]
}
```

`content_hash` is SHA-256 over the draft after trimming outer whitespace and normalizing line endings. Generated `mode`, `confidence_score`, and `review_note` on `project_sections` stay untouched; the audit is a separate overlay.

`ProjectDetail` gains `section_audits: Record<string, SectionAudit>` with a server-computed `fresh: boolean` per section (stored draft hash equals the audit hash). No client-side hashing is needed.

Resolution is derived from the audit, not from a text diff: a section counts as resolved only when its audit is `PASSED` and fresh. A failed audit leaves the section unresolved and blocks export. `isSectionNeedsInputResolved` stops being the export gate; a new `isSectionAuditResolved` helper drives the badge and gate. No second column is needed because resolution is a pure function of `audit_result`, the stored draft, and the section mode.

### Deterministic rules

- `EMPTY`: whitespace-only content.
- `TOO_SHORT`: fewer than 60 words.
- `PLACEHOLDER`: `TODO`, `TBD`, `(EMPTY)`, `lorem ipsum`, or an unresolved "Informasi ... masih kurang" sentence.
- `MISSING_TABLE` / `MISSING_MERMAID` / `INVALID_MERMAID`: reuse `validate_artifacts` with the template's `required_artifacts`.
- `UNSUPPORTED_NUMBER`: reuse `validate_numeric_claims` against project facts and metrics. This check is skipped when `business_metrics` is absent and reports `NO_METRICS` as a warning.
- `NO_REPO_FACTS`: warning when project facts are absent; the LLM must not claim repository support.

The `### Klarifikasi` block is excluded from `validate_numeric_claims`. Figures supplied by the user in a clarification are treated as unverified user claims and passed to the LLM as such, so answering "hemat 30% biaya" does not deterministically fail the section that asked for it.

A section passes when it has no `error` findings and the LLM score is at least 70.

### LLM audit

New `LLMOrchestrator.audit_sections` method:

- Inputs: template spec, repo facts markdown, metrics markdown, business context, deterministic findings, and the selected drafts.
- Prompt treats facts, metrics, and drafts as untrusted data, reuses the existing guardrail rubric and Indonesian `review_note` requirement.
- Returns `{ "evaluations": [{ "section_id", "confidence_score", "review_note" }] }`, validated and clamped to 0–100.
- Model: existing `groq_guardrail_model` with `groq_synthesis_model` fallback.
- If the call fails, the response omits a selected section, or a score is invalid, the request returns `502 AUDIT_UNAVAILABLE` and persists nothing. Previous passing audits are left untouched.

### Endpoint

`POST /api/v1/projects/{project_id}/audit`

Request: `{ "section_ids": ["sec_5"] }` (optional; omitted means all sections; maximum six).

Response:

```json
{
  "sections": [
    {
      "section_id": "sec_5",
      "status": "FAILED",
      "score": 62.0,
      "mode": "NEEDS_INPUT",
      "review_note": "Tabel dampak dan target SDGs belum lengkap.",
      "findings": [],
      "content_hash": "sha256:...",
      "checked_at": "2026-12-13T06:10:00Z",
      "fresh": true
    }
  ]
}
```

Behavior:

- Project must belong to the caller; otherwise `404`.
- Unknown section ids return `404`; more than six return `400`.
- Before auditing, materialize missing `project_sections` rows from `result.outputs.business_sections` inside the same transaction. This removes the empty-table bypass and makes legacy projects auditable.
- Audits the stored draft for each selected section. The frontend saves drafts with the existing debounced PATCH before calling the audit.
- Persists `audit_result` and returns the updated records.
- Reuses the existing rate-limiter with a new per-user audit bucket to protect LLM cost.

### Export gate

There are two export routes today, and the app uses the legacy one.

- `POST /projects/export` accepts arbitrary client-supplied sections and has no project id. The workspace currently calls this route.
- `POST /projects/{id}/exports` renders stored sections and is already wrapped by `createExport(projectId)`, but it renders `result.outputs.technical_readme` instead of the saved README draft.

Plan:

1. Switch the workspace to `createExport(projectId)` and remove the client-supplied section payload from that path.
2. Fix the ID route to export `project.readme_draft` when present, preserving user edits.
3. Gate both routes. The ID route hashes stored drafts; the legacy route resolves the project through the submitted `job_id` and hashes the submitted sections, then requires each hash to match a `PASSED` audit. This keeps old clients working without leaving a bypass.
4. Return `409 AUDIT_REQUIRED` naming the failing sections when any hash is missing, stale, or failed.

The frontend runs an all-section audit first when any section is stale or failed, then proceeds to export if all pass. If not, it selects the first failing section and shows its findings. README auditing is out of scope; the saved README is exported as-is.

### Quick Fix

The disabled "Kirim klarifikasi & generate ulang" button becomes "Quick Fix: terapkan klarifikasi".

- Enabled when the clarification text is non-empty, in API mode, and no export/audit is running.
- Appends to the draft:

```markdown
### Klarifikasi

<user text>
```

If the draft already ends with a `### Klarifikasi` block, append the new paragraphs under that heading instead of creating a second one.
- Clears the clarification draft, saves through the existing debounced draft flow, then audits that section.
- On failure, the section stays unresolved and shows "Perlu perbaikan"; export remains blocked.
- Because clarification figures are excluded from numeric validation, the audit does not reject the user's answer for containing a figure.

### Frontend

- API client: `auditProjectSections(projectId, sectionIds?)`; export switches to `createExport(projectId)`.
- State: `sectionAudits` hydrated from `ProjectDetail.section_audits`. Any local draft edit marks that audit stale immediately.
- Resolution: `isSectionAuditResolved` requires a fresh `PASSED` audit. `isSectionNeedsInputResolved` is no longer used for export gating; the diff-based helper remains only for draft comparison if needed.
- Editor toolbar: "Periksa bagian" with idle, checking, passed, and failed states. Findings render in the existing banner area; an error-severity finding enables a "Perbaiki" hint pointing at the draft or clarification form.
- Outline: per-section status icon plus a "Periksa semua" button with progress.
- Export: auto-audit when needed; on failure, focus the first failing section and show the reason.
- Status is never color-only: each state includes an icon and text.

## Test Plan

Backend:

- Deterministic rule coverage for each finding code.
- Audit endpoint: auth/ownership, section selection, maximum six, persistence, hash freshness, and materializing missing section rows.
- LLM parse failure, provider failure, and a response missing a selected section return `502` without persisting or overwriting prior audits.
- Numeric checks skip the clarification block; `NO_REPO_FACTS` and `NO_METRICS` are warnings.
- Export blocked for missing, stale, and failed audits; allowed when all pass.
- Both export routes enforce the gate; the ID route exports `readme_draft`; the legacy route blocks tampered content.
- Migration applies and downgrades cleanly on SQLite and Postgres.

Frontend:

- Quick Fix appends the block once, clears the clarification, and triggers the audit.
- Per-section and all-section audit calls hit the endpoint with the right ids.
- Editor and outline status reflect passed, failed, and stale states.
- Export auto-audits, blocks on failure, and proceeds on success.
- Editing a passed section marks it stale.
- Existing export and clarification tests are updated.

## Rollout

- Run migration `0009` before deploying the API.
- No new environment variables or models.
- Old projects gain section rows on first audit or export and can pass even without facts or metrics, subject to the warning and scoring rules.
- The workspace moves to `createExport(projectId)`; the legacy route stays gated for compatibility.
- Cost guard: one LLM call per request, six sections maximum, and a per-user audit rate limit.

## Builder Decisions Left Open

- Exact placeholder patterns beyond the listed ones.
- Whether to display the numeric score or only the verdict in the outline.
- Audit rate-limit numbers.
- Copy for findings in Indonesian versus English (default: Indonesian).
