# AI Section Rewrite — Design

## Intent

Let users add references, clarification, data, and context per section, then ask the AI to rewrite that section into more coherent prose. The user previews the rewrite before it replaces the draft, and the section is audited after applying it.

## Goals

- Per-section “Bahan tambahan” field, persisted and never exported.
- One-click “Tulis ulang dengan AI” using the draft plus saved context, repository facts, business metrics, and the existing review note.
- Preview dialog with “Terapkan” and “Batal”; the original draft is untouched until applied.
- Applying saves the draft, marks the audit stale, and runs the section audit.
- The audit also uses the saved section context as additional user evidence.

## Non-goals

- Rewriting the whole document or all sections in one job.
- Inventing citations or a bibliography.
- Exporting the context field.
- Frontend routing changes; the current state-based navigation stays.

## Constraints

- One synchronous LLM call per rewrite, 5–10 seconds, with a loading state.
- Preserve Markdown structure: headings, tables, lists, code fences, Mermaid.
- Preserve existing numbers and facts. Do not add claims not present in the draft or supplied context.
- Treat the draft, context, facts, and metrics as untrusted data in the prompt.
- Output is Markdown only; strip think tags and code fences.
- No new provider; use the existing synthesis model with its fallback.
- No `any`, no `dangerouslySetInnerHTML`.

## Approaches

1. **Synchronous per-section endpoint (chosen).** `POST /projects/{id}/sections/{section_id}/rewrite` returns the rewritten Markdown. Preview in a dialog, then apply.
2. **Async Inngest rewrite job.** Better for rewriting all sections, but adds queue latency to a 5–10 second action. Overkill for one section.
3. **Client-side rewrite.** Would expose the model key in the browser and bypass the audit/context pipeline. Rejected.

## Design

### Storage

Migration `0010_section_context` adds `project_sections.extra_context` (nullable Text).

`ProjectDetail` gains `section_contexts: Record<string, string>`.

`PATCH /projects/{id}/sections/{section_id}/context` with `{ "context": "..." }` saves it. Last write wins; context is editor scratch input, not the exported document.

### Rewrite endpoint

`POST /projects/{id}/sections/{section_id}/rewrite`

- Auth and project ownership required.
- Uses the stored draft. The frontend saves the draft before calling.
- Returns `{ "section_id": "sec_2", "content": "..." }`.
- Empty draft → `400 INVALID_INPUT`.
- LLM failure or empty output → `502 REWRITE_UNAVAILABLE`.
- New rate limiter bucket: 10 requests per minute.

Inputs to the model:

- Template section title and guidance.
- Current section draft.
- Saved `extra_context`.
- Repository facts markdown.
- Business metrics markdown.
- Existing audit `review_note`, as guidance rather than fact.

Prompt rules: improve flow and coherence, keep the author’s meaning, preserve every number and named fact, do not invent references, do not add a bibliography, keep Markdown structure, respond in Indonesian.

### Audit integration

`LLMOrchestrator.audit_sections` accepts `contexts: dict[str, str]`. Each section block in the prompt gains `user_context`. The audit endpoint passes stored contexts. This lets added references and data support the audit score.

### Frontend

- State: `sectionContexts` hydrated from `ProjectDetail`, saved with a debounce like drafts.
- Editor: a collapsible **“Bahan tambahan”** card with a textarea and helper text “Referensi, data, klarifikasi, atau konteks untuk bagian ini.”
- Toolbar: **“Tulis ulang dengan AI”** next to “Periksa bagian”.
- Rewrite flow:
  1. Flush the draft and context.
  2. Call rewrite.
  3. Open a preview dialog with the rewritten Markdown.
  4. “Terapkan” replaces the draft, saves it, clears the audit, and audits the section.
  5. “Batal” closes the dialog and changes nothing.
- Loading copy: “Menulis ulang…”.
- Context is included in the cache and `HistoryItem`, but never in export payloads.

## Anti-goals

- Replacing the draft before the user accepts.
- Losing the original draft when the rewrite fails.
- Using the context as exported content.
- Letting the model invent numbers or citations.
