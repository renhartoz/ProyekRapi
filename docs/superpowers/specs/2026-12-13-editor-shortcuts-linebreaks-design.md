# Editor Shortcuts and Line Breaks — Design

## Intent

Make the document editor behave like a familiar text editor: `Ctrl/Cmd+B`, `I`, `U`, `Shift+X`, and a bullet shortcut on a text selection, plus a plain Enter that produces a visible line break in the preview and the exported PDF.

## Goals

- Shortcuts apply the same Markdown transformations as the toolbar buttons.
- Blocked text is wrapped in place and remains selected.
- Bullet applies `- ` to every selected line, without duplicating an existing bullet.
- A single Enter renders as a line break; a blank line still starts a new paragraph.
- Exported PDF matches the preview for line breaks and underline.
- Work is committed directly on `main`, as requested.

## Non-goals

- A WYSIWYG editor.
- Tables, headings, links, or image toolbars.
- Changing the audit or export gate.

## Constraints

- Frontend preview uses `react-markdown` with `remark-gfm`, `rehype-raw`, and `rehype-sanitize`.
- Backend PDF rendering uses Python-Markdown with escaped HTML for safety.
- Only safe tags may survive: `<u>` and normalized `<br>`.
- No `any`, no `dangerouslySetInnerHTML`.
- Keep toolbar behavior and shortcuts on one shared implementation.

## Approaches

1. **Single Enter = line break (chosen).** Add `remark-breaks` to the preview and `nl2br` to the PDF renderer. Normalize `<br>` to a hard break and whitelist `<u>` in the exporter.
2. **Standard Markdown with Shift+Enter.** Portable, but plain Enter would still collapse lines and contradict what the editor looks like.
3. **Toolbar-only hard break.** Least natural; typing Enter would still not create a break.

## Design

### Shortcuts

`markdownCommandFromKey(event)` maps:

- `Ctrl/Cmd+B` → bold
- `Ctrl/Cmd+I` → italic
- `Ctrl/Cmd+U` → underline
- `Ctrl/Cmd+Shift+X` → strikethrough
- `Ctrl/Cmd+Shift+8` or `Ctrl/Cmd+Shift+L` → bullet

`Alt` combinations are ignored. `Ctrl/Cmd+Shift+8` is matched on `*` as well as `8`, since `Shift+8` produces `*` on many layouts.

`handleMarkdownShortcut` prevents the browser default, calls the same `applyMarkdownCommand` used by the toolbar, then restores the selection after React renders.

### Line breaks

- Preview: `remark-breaks` turns a single newline inside a paragraph into `<br>`. Existing raw `<br>` still works.
- Export: add the `nl2br` extension, normalize `<br>` to `  \n` before escaping, and preserve `<u>...</u>` with tokens so only that tag and its text survive.
- Blank lines keep creating separate paragraphs.

### Files

- `frontend/src/lib/markdownTools.ts`
- `frontend/src/features/workspace/MarkdownToolbar.tsx`
- `frontend/src/features/workspace/DocumentEditor.tsx`
- `frontend/src/components/MarkdownPreview.tsx`
- `frontend/package.json`
- `backend/app/services/exporter.py`
- Tests for each layer.

## Anti-goals

- Rendering arbitrary raw HTML in the preview or PDF.
- Broken shortcut behavior on macOS (`Cmd`) or Windows/Linux (`Ctrl`).
- Divergence between preview and exported PDF.
