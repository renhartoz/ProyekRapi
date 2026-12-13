# Editor Shortcuts and Line Breaks — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add familiar formatting shortcuts to the Markdown editor and make a single Enter a visible line break in both preview and PDF export.

**Architecture:** One pure shortcut mapper feeds the existing toolbar transformation. The preview adds `remark-breaks`; the PDF renderer adds `nl2br` plus a narrow whitelist for `<u>` and `<br>`.

**Tech Stack:** React 19, TypeScript, react-markdown, rehype-raw, rehype-sanitize, remark-gfm, Python-Markdown, pytest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-13-editor-shortcuts-linebreaks-design.md`

## Global Constraints

- Commit directly on `main`, as requested.
- Shortcuts and toolbar use the same `applyMarkdownCommand` implementation.
- Only `<u>` and `<br>` may survive HTML escaping in the PDF renderer.
- No `any`, no `dangerouslySetInnerHTML`.
- Existing Markdown behavior for headings, tables, lists, and links must not change.
- Tests run with `npm test -- --run` in `frontend` and `.venv/bin/pytest -q` in `backend`.

---

### Task 1: Shortcut mapping and editor wiring

**Files:**
- Modify: `frontend/src/lib/markdownTools.ts`
- Modify: `frontend/src/features/workspace/MarkdownToolbar.tsx`
- Modify: `frontend/src/features/workspace/DocumentEditor.tsx`
- Test: `frontend/src/__tests__/markdownTools.test.ts`

**Interfaces:**
- Produces: `markdownCommandFromKey(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): MarkdownCommand | null`
- Produces: `handleMarkdownShortcut(event: React.KeyboardEvent<HTMLTextAreaElement>, value: string, onChange: (value: string) => void): void`

- [ ] **Step 1: Write failing shortcut tests**

Cover `Ctrl+B`, `Cmd+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+Shift+X`, `Ctrl+Shift+8`, `Ctrl+Shift+L`, and rejection of `Alt` and plain keys.

- [ ] **Step 2: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/markdownTools.test.ts`
Expected: `markdownCommandFromKey is not a function`.

- [ ] **Step 3: Implement the mapper and handler**

Use `event.currentTarget.selectionStart/End`, call `applyMarkdownCommand`, `preventDefault()`, then restore the selection with `requestAnimationFrame`.

- [ ] **Step 4: Wire `onKeyDown` to README and both section textareas**

- [ ] **Step 5: Run shortcut and editor tests**

Run: `cd frontend && npx vitest run src/__tests__/markdownTools.test.ts src/__tests__/markdownPreview.test.tsx src/__tests__/workspace.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/markdownTools.ts frontend/src/features/workspace/MarkdownToolbar.tsx frontend/src/features/workspace/DocumentEditor.tsx frontend/src/__tests__/markdownTools.test.ts
git commit -m "feat(frontend): add markdown editor shortcuts"
```

### Task 2: Preview line breaks

**Files:**
- Modify: `frontend/src/components/MarkdownPreview.tsx`
- Modify: `frontend/package.json`
- Test: `frontend/src/__tests__/markdownPreview.test.tsx`

**Interfaces:**
- Consumes: `remark-gfm`, `remark-breaks`.
- Produces: single newline renders as `<br>` inside a paragraph.

- [ ] **Step 1: Install `remark-breaks`**

Run: `cd frontend && npm install remark-breaks`

- [ ] **Step 2: Write a failing preview test**

`MarkdownPreview` with `"Baris satu\nBaris dua"` must contain a `<br>` and both texts.

- [ ] **Step 3: Run to confirm failure**

Run: `cd frontend && npx vitest run src/__tests__/markdownPreview.test.tsx`
Expected: no `<br>` found.

- [ ] **Step 4: Add `remarkBreaks` after `remarkGfm`**

- [ ] **Step 5: Run preview tests**

Run: `cd frontend && npx vitest run src/__tests__/markdownPreview.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/MarkdownPreview.tsx frontend/package.json frontend/package-lock.json frontend/src/__tests__/markdownPreview.test.tsx
git commit -m "feat(frontend): render single newlines as breaks"
```

### Task 3: PDF parity

**Files:**
- Modify: `backend/app/services/exporter.py`
- Test: `backend/tests/test_exporter.py`

**Interfaces:**
- Produces: `render_clean_html` converts single newlines to `<br>`, `<br>` to a hard break, and preserves `<u>text</u>`.

- [ ] **Step 1: Write failing exporter tests**

Cover `"Baris satu\nBaris dua"`, `"Baris satu<br>Baris dua"`, and `"<u>bergaris</u><script>alert(1)</script>"`. Assert `<br>` and `<u>` exist, and `<script>` does not.

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && .venv/bin/pytest tests/test_exporter.py -q -k "newline or underline"`
Expected: failures.

- [ ] **Step 3: Implement**

Add `nl2br` to extensions. Before `html.escape`, normalize `<br>` to `  \n` and replace `<u>...</u>` with a token carrying escaped inner text. After rendering, replace tokens with `<u>...</u>`.

- [ ] **Step 4: Run exporter tests**

Run: `cd backend && .venv/bin/pytest tests/test_exporter.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/exporter.py backend/tests/test_exporter.py
git commit -m "feat(backend): match editor line breaks in pdf export"
```

### Task 4: Full verification

- [ ] **Step 1: Frontend**

Run: `cd frontend && npm test -- --run && npm run typecheck && npm run lint && npm run format:check && npm run build`
Expected: clean.

- [ ] **Step 2: Backend**

Run: `cd backend && .venv/bin/pytest -q && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
Expected: clean.

- [ ] **Step 3: Commit any fixes directly on `main`**
