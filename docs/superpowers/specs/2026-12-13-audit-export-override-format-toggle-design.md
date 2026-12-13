# Audit Export Override, Section Labels, and Formatting Toggle — Design

## Intent

Let users export a document even when some sections still need clarification or verification, after a clean confirmation dialog. Rename `sec_N` references in audit messages to `Bab N`. Make formatting buttons toggle off when the selected text already has that formatting, including combined bold + italic.

## Goals

- Export remains blocked by default, but an explicit “Tetap ekspor” confirmation overrides the audit gate.
- The confirmation is a modal listing the failing sections; the rest of the workspace layout does not move.
- Exported files stay clean; no watermark or unverified banner.
- Audit messages show `Bab 1, Bab 2`, never `sec_1`.
- Formatting buttons toggle the target wrapper:
  - `**text**` + bold → `text`
  - `*text*` + italic → `text`
  - `~~text~~` + strikethrough → `text`
  - `<u>text</u>` + underline → `text`
  - `***text***` + bold → `*text*` (italic remains)
  - `***text***` + italic → `**text**` (bold remains)
  - `**text**` + italic → `***text***`
  - `*text*` + bold → `***text***`

## Non-goals

- Adding an unverified watermark to PDF/README.
- Automatically rewriting unsupported claims.
- A full rich-text/WYSIWYG editor.
- Changing the audit scoring rules.

## Constraints

- The server must enforce the override; a frontend-only bypass is not enough.
- The legacy and project-scoped export routes both need the override parameter.
- Tampered content on the legacy route still must not pass as audited; the override acknowledges failed/stale audits, not forged content.
- Confirmation dialog uses the existing `Dialog` component.
- Exported files remain clean.
- No `any`, no `dangerouslySetInnerHTML`.

## Approaches

1. **Server override flag + modal confirmation (chosen).** Add `acknowledge_unverified=true` to both export routes. The frontend opens a modal when audits fail and only calls export with the flag after confirmation.
2. **Frontend-only confirmation.** Simpler, but the server still returns `409`, so it cannot work.
3. **Always allow export.** Removes the gate entirely and loses the safety guarantee.

## Design

### Export override

- Both export routes accept `acknowledge_unverified: bool = False`.
- If failing sections exist and the flag is false: `409 AUDIT_REQUIRED` with a `Bab N` message.
- If the flag is true: proceed with export.
- The legacy route still rejects content whose hash does not match a stored audit; the override only bypasses `FAILED`/stale audits.
- Frontend: `createExport(projectId, { acknowledgeUnverified })`.
- On export, if sections fail, store them in `pendingExportWarning` and open a dialog:
  - Title: “Ekspor dokumen belum terverifikasi?”
  - Body lists `Bab N` with a short reason.
  - Actions: “Batal” and “Tetap ekspor”.
- “Tetap ekspor” calls export with the flag. The workspace layout is unchanged; only the dialog overlays.

### Section labels

- Add `formatSectionRef(sectionId)` in both frontend and backend.
- `sec_1` → `Bab 1`; unknown ids stay unchanged.
- Use it in the export blocking notice and backend error message.

### Formatting toggle

`applyMarkdownCommand` changes from always-wrap to toggle:

1. Normalize the selection. If empty, expand to the word under the caret.
2. Expand the selection to include any directly surrounding emphasis wrappers.
3. Parse the outer wrappers:
   - `***...***` = bold + italic
   - `**...**` = bold
   - `*...*` = italic
   - `~~...~~` = strikethrough
   - `<u>...</u>` = underline
4. If the target is present, remove only that wrapper. Combined formatting keeps the other wrapper.
5. If the target is absent, add it around the existing content, preserving other wrappers.
6. Restore the selection around the inner text.

No-selection behavior keeps the existing placeholder insertion.

## Anti-goals

- Silent export without confirmation.
- Exporting content that was never audited on the legacy route.
- Losing the other half of a combined bold + italic style.
- Button clicks shifting workspace layout.
