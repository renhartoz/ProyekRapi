# UI/UX Polish Chores (Navbar Contrast, Home Card Rhythm, Workspace Spacing & Scrollable Context Rail) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 4 browser-verified UI/UX issues on branch `feat/glacier-cobalt-ui`: (1) fix unreadable active navbar/tab/icon-button hover contrast in both light and dark modes, (2) eliminate wasted whitespace in Home `.feature-card` items by aligning the icon and badge chip on one header row, (3) add generous vertical spacing between Workspace `.section-nav` buttons so brutalist shadows never crowd neighboring pills, and (4) make the Workspace `Konteks Proyek` rail genuinely scrollable without flexbox-shrinking or clipping `.spec-accordion` items or squishing long-path file icons.

**Architecture:** All fixes stay strictly inside the Glacier & Cobalt Neo-Editorial semantic token system (`frontend/src/index.css` + `frontend/src/App.css`) with minimal structural JSX wrappers in `PortalViews.tsx` (`.feature-card-top`) and `WorkspaceView.tsx` (`.context-panel-scroll`). A single new semantic token `--color-accent-hover` (`#1E40AF` light, `#93C5FD` dark) guarantees WCAG AAA contrast (`>= 8.5:1`) on every hovered active pill across both themes, while isolating the scrollable body of `.context-panel` with `flex: 1 1 auto; min-height: 0; overflow-y: auto` and `flex-shrink: 0` on its children eliminates flexbox clipping.

**Tech Stack:** React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@theme`), Vitest + jsdom, Prettier, type-aware `oxlint`.

**Spec:** `.docs/spec.md`, `.docs/guide.md`, `.agents/rules/global_rules.md`, and the 5 uploaded browser screenshots.

## Global Constraints

- Zero prose comments in `frontend/src/` (`.ts`, `.tsx`, `.css`); only `// @vitest-environment jsdom` and `/// <reference types="vite/client" />` directives are allowed.
- Zero hardcoded hex/rgb/hsl color literals in `frontend/src/**/*.tsx` or `frontend/src/App.css`; literal colors belong strictly in `frontend/src/index.css` token definitions.
- Zero `console.*`, zero `dangerouslySetInnerHTML`, zero `any`.
- Preserve all existing interactive selectors and E2E workflows in `frontend/src/__tests__/views.test.tsx`.
- Frontend quality gates must pass before completion: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`.

## Review Focus

1. **CSS specificity collision between `:hover:not(:disabled)` and `.active`:** `.top-nav-item:hover:not(:disabled)` `(0,3,0)` currently overrides `.top-nav-item.active` `(0,2,0)`, painting `--color-surface-elevated` behind `--color-on-accent` (white on pale blue in light mode; dark obsidian on dark navy in dark mode) — also affects `.document-tabs button`, `.section-nav button`, `.notification-button`, and `.avatar-button` — pinned by Task 1 token + CSS selector regression tests.
2. **Flexbox shrinkage clipping inside `overflow-y: auto` column containers:** Direct children of `.context-panel` default to `flex-shrink: 1`, and `.spec-accordion` has `overflow: hidden` (which lowers its flex `min-height: auto` floor to `0`), causing Flexbox to crush `Berkas Sensitif Diblokir` and `Transkrip Audio` instead of triggering vertical scroll — pinned by Task 3 `.context-panel-scroll` layout & `flex-shrink: 0` rules and tests.
3. **Squished SVG icons next to truncated long file paths:** `.safe-file` / `.blocked-file` flex rows lack `flex-shrink: 0` on child `<svg>`, shrinking `FileCode2` to ~5px on long paths like `.github/workflows/api-kupas...` — pinned by Task 3 `.safe-file svg, .blocked-file svg { flex-shrink: 0; }`.
4. **Brutalist offset shadow collision between stacked `.section-nav` pills:** `4px 4px 0px` shadows + `-2px` hover lift collide when `.section-nav` `gap` is only `8px` — pinned by Task 3 increasing `.section-nav` `gap` to `14px` and button vertical padding to `12px 15px` with `flex-shrink: 0`.
5. **Responsive degradation on tablet/mobile (`<= 1024px`):** Pinned desktop scroll height (`overflow: hidden` on `.context-panel`) must relax to natural document flow (`overflow: visible`) on `<= 1024px` where `.workspace-page` switches to `height: auto` so mobile users never encounter trapped nested scrollbars — pinned by Task 3 responsive media-query check.

---

## File Structure

- Modify: `frontend/src/index.css` — add `--color-accent-hover` in `@theme` / `:root` (`#1e40af`) and `html[data-theme='dark']` (`#93c5fd`).
- Modify: `frontend/src/App.css` — fix `.active:hover:not(:disabled)` contrast rules across navbar/tabs/section-nav/account buttons, add `.feature-card-top` horizontal row styling, widen `.section-nav` vertical `gap` & padding, convert `.context-panel` to header + scrollable `.context-panel-scroll` (`flex-shrink: 0` children) + pinned footer, add `flex-shrink: 0` on `.safe-file svg, .blocked-file svg`, and keep `<= 1024px` natural flow.
- Modify: `frontend/src/features/portal/PortalViews.tsx` — wrap `.feature-icon` and `.feature-label` in `<span className="feature-card-top">` inside `.feature-card`.
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx` — wrap `.security-card`, `Berkas Aman` `.context-section`, and both `.spec-accordion` blocks inside `<div className="context-panel-scroll">`.
- Modify: `frontend/src/__tests__/designSystem.test.tsx`, `frontend/src/__tests__/views.test.tsx`.
- Modify: `.docs/HANDOFF.md` — record polish fixes and sync exact tracked-file & test counts under `## Branch Hygiene & Glacier & Cobalt Neo-Editorial UI/UX Refinement`.

---

### Task 1: Fix Active Navbar, Tab, Section-Nav & Account Button Hover Contrast (Light & Dark Modes)

**Files:**
- Modify: `frontend/src/index.css`
- Modify: `frontend/src/App.css:187-265`
- Test: `frontend/src/__tests__/designSystem.test.tsx`

**Interfaces:**
- Produces in `frontend/src/index.css`: `--color-accent-hover` (`#1e40af` in `:root` / `@theme`; `#93c5fd` in `html[data-theme='dark']`).
- Produces in `frontend/src/App.css`: high-specificity `.active:hover:not(:disabled)` rules keeping `background-color: var(--color-accent-hover)` and `color: var(--color-on-accent)` across `.top-nav-item`, `.document-tabs button`, `.section-nav button`, `.section-nav-item`, `.notification-button`, and `.avatar-button`.

- [ ] **Step 1: Write failing regression tests in `frontend/src/__tests__/designSystem.test.tsx`**

Assert:
- `frontend/src/index.css` defines `--color-accent-hover` in both `:root` (`#1e40af`) and `html[data-theme='dark']` (`#93c5fd`).
- `frontend/src/App.css` defines `.top-nav-item.active:hover:not(:disabled)`, `.document-tabs button.active:hover:not(:disabled)`, `.section-nav button.active:hover:not(:disabled)`, and `.notification-button.active:hover:not(:disabled)` setting `background-color: var(--color-accent-hover)` and `color: var(--color-on-accent)`.

- [ ] **Step 2: Run Vitest to confirm the new test fails**

Run: `cd frontend && npx vitest run src/__tests__/designSystem.test.tsx`
Expected: FAIL (`--color-accent-hover` and `.active:hover:not(:disabled)` rules missing).

- [ ] **Step 3: Implement `--color-accent-hover` and `.active:hover:not(:disabled)` rules**

- In `frontend/src/index.css`:
  - Add `--color-accent-hover: #1e40af;` in `@theme` and `:root`.
  - Add `--color-accent-hover: #93c5fd;` in `html[data-theme='dark']`.
- In `frontend/src/App.css` right after the `.active` blocks (`lines ~220` and `~264`):
  ```css
  .top-nav-item.active:hover:not(:disabled),
  .document-tabs button.active:hover:not(:disabled),
  .section-nav button.active:hover:not(:disabled),
  .section-nav-item.active:hover:not(:disabled),
  .notification-button.active:hover:not(:disabled),
  .avatar-button.active:hover:not(:disabled) {
    background-color: var(--color-accent-hover);
    color: var(--color-on-accent);
  }
  ```

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 warnings/errors, 0 hardcoded color literals in `App.css`.

- [ ] **Step 5: Commit Task 1**

```bash
git add frontend/src/index.css frontend/src/App.css frontend/src/__tests__/designSystem.test.tsx
git commit -m "fix(frontend): preserve high contrast when hovering active navbar and workspace pills"
```

---

### Task 2: Align Home Feature Card Icon + Chip on One Row to Eliminate Dead Whitespace

**Files:**
- Modify: `frontend/src/features/portal/PortalViews.tsx:366-386`
- Modify: `frontend/src/App.css:593-625`
- Test: `frontend/src/__tests__/views.test.tsx`

**Interfaces:**
- Produces in `PortalViews.tsx`: `<span className="feature-card-top">` wrapping `<span className="feature-icon">` and `<span className="feature-label">` on a single horizontal header line inside each `.feature-card`.

- [ ] **Step 1: Write failing test in `frontend/src/__tests__/views.test.tsx`**

Add a test mounting `<PortalViews page="dashboard" ... />` asserting all 3 `.feature-card` elements contain `.feature-card-top`, and that `.feature-card-top` directly wraps both `.feature-icon` and `.feature-label` on one header row.

- [ ] **Step 2: Run Vitest to confirm new test fails**

Run: `cd frontend && npx vitest run src/__tests__/views.test.tsx`
Expected: FAIL (`.feature-card-top` not found).

- [ ] **Step 3: Update `PortalViews.tsx` and `App.css`**

- In `frontend/src/features/portal/PortalViews.tsx`:
  ```tsx
  <span className="feature-card-top">
    <span className="feature-icon">
      <Icon size={18} />
    </span>
    <span className="feature-label">{feature.label}</span>
  </span>
  ```
- In `frontend/src/App.css`:
  - Style `.feature-card` with `gap: 12px; padding: 20px;` and `.feature-card-top` with `width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px;` (plus `margin-top: auto` on `.feature-arrow` and `margin-bottom: 2px` / tight spacing so title + description sit cleanly beneath the aligned icon/chip header).

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 warnings/errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add frontend/src/features/portal/PortalViews.tsx frontend/src/App.css frontend/src/__tests__/views.test.tsx
git commit -m "fix(frontend): align Home feature card icon and badge chip on one header row"
```

---

### Task 3: Increase Workspace Section-Nav Vertical Spacing, Make `Konteks Proyek` Scrollable & Fix File Icon Shrinkage

**Files:**
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx:211-327`
- Modify: `frontend/src/App.css:1737-2055, 2288-2350`
- Modify: `frontend/src/__tests__/views.test.tsx`, `frontend/src/__tests__/designSystem.test.tsx`
- Modify: `.docs/HANDOFF.md`

**Interfaces:**
- Produces in `WorkspaceView.tsx`: `<div className="context-panel-scroll">` wrapping `.security-card`, `Berkas Aman` `.context-section`, `Berkas Sensitif Diblokir` `.spec-accordion`, and `Transkrip Audio` `.spec-accordion`, seated between the pinned `.panel-heading` and pinned `.confidence-summary`.
- Produces in `App.css`:
  - `.context-panel { min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 14px; }` (with `overflow: visible` under `@media (max-width: 1024px)`)
  - `.context-panel-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding-right: 4px; }`
  - `.context-panel-scroll > * { flex-shrink: 0; }`
  - `.panel-heading, .confidence-summary { flex-shrink: 0; }` (and `.confidence-summary { margin-top: 0; }`)
  - `.safe-file svg, .blocked-file svg { flex-shrink: 0; }`
  - `.section-nav { gap: 14px; padding: 16px; }` and `.section-nav button, .section-nav-item { padding: 12px 15px; flex-shrink: 0; }`

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/views.test.tsx` and `frontend/src/__tests__/designSystem.test.tsx`**

- In `views.test.tsx`: assert `.context-panel` contains `.panel-heading`, `.context-panel-scroll` (holding `.security-card`, `#safe-files-list`, and both `.spec-accordion` disclosures), and `.confidence-summary` as a sibling outside `.context-panel-scroll`.
- In `designSystem.test.tsx`: assert `App.css` configures `.context-panel-scroll` with `overflow-y: auto` + `min-height: 0`, `.context-panel-scroll > *` with `flex-shrink: 0`, `.safe-file svg` with `flex-shrink: 0`, and `.section-nav` with `gap: 14px`.

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/views.test.tsx src/__tests__/designSystem.test.tsx`
Expected: FAIL (`.context-panel-scroll` missing, `.section-nav` gap is `8px`).

- [ ] **Step 3: Implement `WorkspaceView.tsx` scrollable body wrapper and `App.css` layout + spacing fixes**

- Wrap the 4 middle blocks inside `<div className="context-panel-scroll">` in `frontend/src/features/workspace/WorkspaceView.tsx`, leaving `.panel-heading` above and `.confidence-summary` below.
- Update `frontend/src/App.css`:
  - `.context-panel` (`overflow: hidden` on desktop; `overflow: visible` on `<= 1024px`), `.context-panel-scroll`, `.context-panel-scroll > * { flex-shrink: 0; }`, `.panel-heading, .confidence-summary { flex-shrink: 0; }`, `.confidence-summary { margin-top: 0; }`.
  - `.safe-file svg, .blocked-file svg { flex-shrink: 0; }` (plus `.safe-file code, .blocked-file code { min-width: 0; }`).
  - `.section-nav { gap: 14px; padding: 16px; }` and `.section-nav button, .section-nav-item { padding: 12px 15px; flex-shrink: 0; }`.
- Update `.docs/HANDOFF.md` under `## Branch Hygiene & Glacier & Cobalt Neo-Editorial UI/UX Refinement` to note these 4 browser-verified UI polish fixes and sync exact test count & tracked-file count (`git ls-files | wc -l`).

- [ ] **Step 4: Run full frontend verification suite & static policy audit**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Confirm 0 hardcoded color literals in `App.css` and TSX, 0 prose comments, 0 `console.*`, 0 `any`, 0 `dangerouslySetInnerHTML`.

- [ ] **Step 5: Commit Task 3**

```bash
git add frontend/src/features/workspace/WorkspaceView.tsx frontend/src/App.css frontend/src/__tests__/views.test.tsx frontend/src/__tests__/designSystem.test.tsx .docs/HANDOFF.md
git commit -m "fix(frontend): add section-nav spacing and make Konteks Proyek context rail scrollable"
```
