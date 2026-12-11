# Branch Hygiene & Glacier & Cobalt Neo-Editorial UI/UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Safely retire the fully merged `origin/feat/proyekrapi-backend` branch (after promoting `main` as GitHub's default branch) and refine the entire ProyekRapi AI frontend into a strict **Glacier & Cobalt Neo-Editorial** design system with semantic CSS/Tailwind v4 tokens, sharp brutalist geometry, `Space Grotesk` + `Inter` + `JetBrains Mono` typography, scannable density with collapsible specification matrices, a full-viewport 3D HTML5 Canvas parametric folded ribbon / point-lattice background, `2px`-stroke semantic SVG vector illustrations, and a minimalist theme-adaptive monogram brand mark & favicon.

**Architecture:** All visual tokens live centrally in `frontend/src/index.css` (`@theme` + `:root` for Glacier & Cobalt light default and `html[data-theme='dark']` for the obsidian-cobalt dark companion) so zero components hardcode hex/rgb/hsl colors. The legacy 5,484-line rainbow-glow `frontend/src/App.css` is replaced by a clean, compact, semantic-token neo-editorial stylesheet. A single persistent `<GlacierMeshCanvas />` sits behind the app shell using pure unit-tested 3D projection math (`frontend/src/lib/meshGeometry.ts`) and reads live CSS variables while honoring `prefers-reduced-motion`. All existing API contracts (`.docs/guide.md`), state coordination in `App.tsx`, and Vitest workflow selectors stay 100% intact.

**Tech Stack:** React 19, TypeScript (`strict: true`), Vite 8, Tailwind CSS v4 (`@theme`), Lucide React, HTML5 2D Canvas (3D projection), inline semantic SVG, Vitest + jsdom, Prettier, type-aware `oxlint`.

**Spec:** `.docs/spec.md`, `.docs/guide.md`, `.agents/rules/global_rules.md`, and the user's Glacier & Cobalt Neo-Editorial design brief.

## Global Constraints

- Zero prose comments in hand-written TypeScript, TSX, and CSS files under `frontend/src/`; only narrow zero-prose tool directives (`// @vitest-environment jsdom`, `/// <reference types="vite/client" />`) are permitted.
- Zero hardcoded hex/rgb/hsl color literals inside `frontend/src/**/*.tsx` or `frontend/src/lib/*.ts` components/helpers; all colors must flow from semantic CSS custom properties (`var(--color-*)`) defined in `frontend/src/index.css` (and `frontend/public/favicon.svg` for standalone browser-tab SVG).
- Zero `console.*`, zero `dangerouslySetInnerHTML`, zero `any` in `frontend/src/`.
- Preserve `.docs/guide.md` API contracts, uppercase autonomy modes (`AUTOMATE`, `AUGMENT`, `NEEDS_INPUT`), uppercase template IDs (`GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`), and existing interactive DOM hooks tested in `frontend/src/__tests__/views.test.tsx`.
- Strictly honor `prefers-reduced-motion: reduce` across Canvas (`requestAnimationFrame` stopped, static single frame drawn, pointer/scroll parallax disabled), 2D SVG animations, and CSS hover/transform transitions.
- Frontend quality gates must pass before completion: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`.

## Review Focus

1. **GitHub default branch lock on `feat/proyekrapi-backend`:** Deleting `origin/feat/proyekrapi-backend` before pushing `main` and switching GitHub's default branch fails with a GitHub remote rejection (`refusing to delete the current branch`) — handled explicitly in Task 1 with pre-check and clean fallback instructions if `gh` lacks repo-admin auth.
2. **Hardcoded colors leaking into Canvas/SVG/components or broken dark-mode contrast:** Drawing Canvas or SVG strokes with hardcoded hex literals fails theme switching (`light` <-> `dark`) and violates the semantic token rule — pinned by Task 2 & Task 3 tests asserting computed CSS variable reads and static regex scan for zero color literals in `frontend/src/**/*.tsx`.
3. **Reduced-motion violation or `jsdom` Canvas crash:** Unconditionally calling `ctx.clearRect` or scheduling `requestAnimationFrame` crashes `jsdom` (where `getContext('2d')` is `null`) or ignores `prefers-reduced-motion: reduce` — pinned by Task 3 tests mocking both `null` context and `matchMedia('(prefers-reduced-motion: reduce)')` (asserting 0 `requestAnimationFrame` calls and clean unmount).
4. **3D Canvas vanishing or clipping on mobile viewports:** A fixed desktop camera distance shrinks the folded ribbon to an unreadable sliver on `375px` mobile screens — pinned by Task 3 pure geometry unit tests asserting `computeViewportScale(375, 812)` scales proportionally stronger than desktop so mesh bounds span a balanced viewport fraction on mobile.
5. **Visual refactor breaking existing functional E2E workflows:** Replacing cards, buttons, and branding can silently break `.landing-logo-button`, `.help-button`, `#setup-help-panel`, `.safe-list-toggle`, `.score-badge.automate`, `.export-button`, `.clarification-submit`, `textarea.augment-editor`, `.generation-step.active`/`.complete`, or `.avatar-button img` — pinned by Task 5 keeping all 13 existing `views.test.tsx` tests green plus new tests for collapsible spec matrices and keyboard `Escape` modal dismissal.

---

## File Structure

### Git / Branch Hygiene
- Remote branch cleanup: `origin/feat/proyekrapi-backend` (verified ancestor of `main` at `a1182bd`, 0 unmerged commits).

### Frontend Design System & Assets (`frontend/`)
- Modify: `frontend/index.html` — Google Fonts (`Space Grotesk`, `Inter`, `JetBrains Mono`) + adaptive `theme-color` meta tags.
- Replace: `frontend/public/favicon.svg` — borderless geometric monogram SVG with `@media (prefers-color-scheme: dark)` adaptive colors.
- Modify: `frontend/src/index.css` — Tailwind `@theme` & `:root` Glacier & Cobalt semantic tokens, `html[data-theme='dark']` dark companion tokens, font variables, and sharp `0px` desktop scrollbar styling.
- Replace: `frontend/src/App.css` — compact, token-driven Glacier & Cobalt Neo-Editorial layout & component stylesheet (0px structural cards, `1px` ink borders, `4px 4px 0px` brutalist hover shadow, `9999px` capsule controls, `18px` vector thumbnail frames, `5s cubic-bezier(0.45, 0, 0.55, 1)` SVG animations, strict `prefers-reduced-motion`).
- Create: `frontend/src/lib/meshGeometry.ts` — pure 3D parametric folded ribbon / point-lattice geometry, depth sorting, and responsive mobile scaling helpers.
- Create: `frontend/src/components/GlacierMeshCanvas.tsx` — full-viewport HiDPI Canvas renderer with pointer/scroll parallax, live CSS variable sync, and `prefers-reduced-motion` static fallback.
- Create: `frontend/src/components/BrandMark.tsx` — borderless geometric monogram SVG component using semantic CSS variables.
- Create: `frontend/src/components/EditorialIllustrations.tsx` — `2px`-stroke semantic SVG vector illustrations (`CodeToPitchIllustration`, `PipelineOrbitIllustration`) framed in `18px`-radius `.editorial-thumb` containers.
- Modify: `frontend/src/App.tsx` — default theme `'light'` (Glacier & Cobalt), mount persistent `<GlacierMeshCanvas />`, remove unused legacy spotlight/rainbow handlers if unneeded (keep prop compatibility cleanly where tests pass `onSpotlight`).
- Modify: `frontend/src/components/AppHeader.tsx` — borderless `<BrandMark />`, crisp structural header, capsule nav pills, mono badges.
- Modify: `frontend/src/features/portal/PortalViews.tsx` — Neo-Editorial Landing centerpiece, scannable Dashboard + expandable Architecture & Spec Matrix modal, refined Plans/History/Notifications/Settings/Profile cards.
- Modify: `frontend/src/features/generator/CreateProjectView.tsx` — Neo-Editorial 2-column form, sharp `0px` input wells, brutalist-hover template cards + collapsible Template Chapter Matrix disclosure, capsule buttons.
- Modify: `frontend/src/features/generator/GeneratingView.tsx` — sharp status plate, `18px`-radius `PipelineOrbitIllustration`, mono step progress matrix.
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx` — Neo-Editorial 2-pane document studio with collapsible Security/Safe-Files/Blocked/Transcript specification matrices and capsule tabs/actions.
- Create: `frontend/src/__tests__/designSystem.test.tsx`, `frontend/src/__tests__/motionAndVisuals.test.tsx`.
- Modify: `frontend/src/__tests__/views.test.tsx`, `.docs/HANDOFF.md`.

---

### Task 1: Remote Branch Audit & Safe Deletion (`origin/feat/proyekrapi-backend`)

**Files:**
- None (Git remote maintenance only; no working-tree files modified).

**Interfaces:**
- Produces: `origin/main` synced to latest `main`, GitHub default branch updated to `main` (if `gh` is authenticated), and stale `origin/feat/proyekrapi-backend` removed (or explicit 1-command handoff if GitHub UI default-branch switch is required).

- [ ] **Step 1: Confirm `origin/feat/proyekrapi-backend` has zero unmerged commits**

Run:
```bash
git fetch --all --prune
git merge-base --is-ancestor origin/feat/proyekrapi-backend main && echo "SAFE_TO_DELETE"
git log --oneline main..origin/feat/proyekrapi-backend
```
Expected: `SAFE_TO_DELETE` and empty log output.

- [ ] **Step 2: Push `main` to `origin` and check GitHub default branch tooling**

Run:
```bash
git push origin main
command -v gh && gh auth status || echo "GH_UNAVAILABLE"
```
- If `gh` is authenticated with repo admin rights:
  ```bash
  gh repo edit renhartoz/ProyekRapi --default-branch main
  git push origin --delete feat/proyekrapi-backend
  git remote set-head origin main
  git fetch --prune
  ```
- If `gh` is unavailable or unauthorized (or `git push --delete` is rejected because `feat/proyekrapi-backend` is still the GitHub default branch): record the exact command output and list the exact 2-step manual GitHub action in the final report (Settings -> Branches -> switch default branch to `main`, then `git push origin --delete feat/proyekrapi-backend && git remote set-head origin main`). Do NOT force-push or touch commit history.

---

### Task 2: Semantic Token System (`@theme`), Typography, Minimalist Monogram `<BrandMark />` & Adaptive Favicon

**Files:**
- Modify: `frontend/index.html`
- Replace: `frontend/public/favicon.svg`
- Modify: `frontend/src/index.css`
- Create: `frontend/src/components/BrandMark.tsx`
- Modify: `frontend/src/App.tsx:130-198` (default `'light'` theme)
- Test: `frontend/src/__tests__/designSystem.test.tsx`

**Interfaces:**
- Produces in `frontend/src/index.css`:
  - Semantic tokens via Tailwind `@theme` & `:root`:
    - `--color-bg-page: #f4f7fb`
    - `--color-surface-card: #ffffff`
    - `--color-surface-elevated: #e3eefa`
    - `--color-border-ink: #000000`
    - `--color-text-primary: #090d16`
    - `--color-text-muted: #334155`
    - `--color-accent-primary: #155eef`
    - `--color-accent-light: #93c5fd`
    - `--color-accent-sky: #0284c7`
    - `--color-accent-royal: #2563eb`
    - `--color-accent-deep: #1e40af`
    - `--color-accent-steel: #0369a1`
    - `--color-status-automate`, `--color-status-automate-bg`, `--color-status-augment`, `--color-status-augment-bg`, `--color-status-needs-input`, `--color-status-needs-input-bg`, `--color-status-danger`, `--color-status-danger-bg`
    - `--font-display`, `--font-sans`, `--font-mono`
    - `--shadow-brutal: 4px 4px 0px var(--color-border-ink)`
    - `--radius-structural: 0px`, `--radius-pill: 9999px`, `--radius-thumb: 18px`
  - Dark theme companion token overrides under `html[data-theme='dark']`.
  - Sharp `0px` desktop scrollbar thumbs (`1px solid var(--color-border-ink)`).
- Produces in `frontend/src/components/BrandMark.tsx`:
  - `export interface BrandMarkProps { size?: 'sm' | 'md' | 'lg'; className?: string }`
  - `export function BrandMark({ size = 'md', className }: BrandMarkProps)` — borderless geometric monogram SVG strictly using `var(--color-text-primary)` and `var(--color-accent-primary)`.

- [ ] **Step 1: Write failing Vitest tests in `frontend/src/__tests__/designSystem.test.tsx`**

Test:
- `<BrandMark />` renders an inline `<svg>` with `aria-hidden="true"`, clean `2px`/geometric paths referencing `var(--color-text-primary)` and `var(--color-accent-primary)`, and zero hardcoded `#` hex colors in its rendered markup.
- `frontend/public/favicon.svg` file content includes `@media (prefers-color-scheme: dark)`, light palette (`#090D16` / `#155EEF`), dark palette (`#FFFFFF` / `#93C5FD`), and no legacy `#863bff` purple lightning path.
- `frontend/src/index.css` declares all 12 required Glacier & Cobalt semantic tokens (`#f4f7fb`, `#ffffff`, `#e3eefa`, `#000000`, `#090d16`, `#334155`, `#155eef`, `#93c5fd`, `#0284c7`, `#2563eb`, `#1e40af`, `#0369a1`) and `Space Grotesk`, `Inter`, `JetBrains Mono`.
- `App` initializes `document.documentElement.dataset.theme` to `'light'` when `localStorage` has no saved preference, and respects `'dark'` when persisted.

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/designSystem.test.tsx`
Expected: FAIL (`BrandMark` missing, legacy `favicon.svg` contains `#863bff`, default theme `'dark'`).

- [ ] **Step 3: Implement `index.html`, `favicon.svg`, `index.css`, `BrandMark.tsx`, and default `'light'` theme in `App.tsx`**

- Update `frontend/index.html` to include Google Fonts `preconnect` + stylesheet for `Space Grotesk`, `Inter`, and `JetBrains Mono`, plus light/dark `<meta name="theme-color">`.
- Replace `frontend/public/favicon.svg` with a clean borderless geometric monogram SVG (sharp folded-ribbon / architectural `PR` facets, `viewBox="0 0 48 48"`) with embedded `<style>` switching fills/strokes via `@media (prefers-color-scheme: dark)`.
- Rewrite `frontend/src/index.css` with Tailwind v4 `@theme`, `:root` semantic variables, `html[data-theme='dark']` overrides, base typography rules, and sharp `0px` scrollbar styling (`::-webkit-scrollbar`, `::-webkit-scrollbar-track`, `::-webkit-scrollbar-thumb`).
- Create `frontend/src/components/BrandMark.tsx` matching the favicon monogram geometry, borderless, colored solely via `var(--color-text-primary)` and `var(--color-accent-primary)`.
- Update `frontend/src/App.tsx` `useState<Theme>` initializer to `window.localStorage.getItem('proyeksi-rapi-theme') === 'dark' ? 'dark' : 'light'`.

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass (including `designSystem.test.tsx` and existing 67 tests), 0 lint/format/type errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add frontend/index.html frontend/public/favicon.svg frontend/src/index.css frontend/src/components/BrandMark.tsx frontend/src/App.tsx frontend/src/__tests__/designSystem.test.tsx
git commit -m "feat(frontend): establish Glacier and Cobalt semantic tokens, fonts, BrandMark, and adaptive favicon"
```

---

### Task 3: Interactive 3D Canvas Folded Ribbon / Point-Lattice Background & 2D Semantic SVG Illustrations

**Files:**
- Create: `frontend/src/lib/meshGeometry.ts`
- Create: `frontend/src/components/GlacierMeshCanvas.tsx`
- Create: `frontend/src/components/EditorialIllustrations.tsx`
- Modify: `frontend/src/App.tsx` (mount persistent `<GlacierMeshCanvas />`)
- Test: `frontend/src/__tests__/motionAndVisuals.test.tsx`

**Interfaces:**
- Produces in `frontend/src/lib/meshGeometry.ts`:
  - `export interface ProjectedNode { x: number; y: number; z: number; depthFactor: number; row: number; col: number }`
  - `export interface DepthSortedEdge { from: ProjectedNode; to: ProjectedNode; avgZ: number; depthFactor: number }`
  - `export function computeViewportScale(width: number, height: number): { scale: number; amplitude: number; cols: number; rows: number }` (stronger relative scale & balanced density on mobile viewports `< 768px`)
  - `export function projectRibbonLattice(params: { width: number; height: number; time: number; pointerX: number; pointerY: number; scrollY: number }): { nodes: ProjectedNode[]; edges: DepthSortedEdge[] }` (parametric folded ribbon with depth-sorted back-to-front edges & nodes)
- Produces in `frontend/src/components/GlacierMeshCanvas.tsx`:
  - `export function GlacierMeshCanvas()` — full-viewport fixed canvas (`className="glacier-mesh-canvas pointer-events-none"`, `aria-hidden="true"`) that never intercepts pointer clicks or form inputs, reading colors from `getComputedStyle(document.documentElement)` (`--color-accent-primary`, `--color-accent-light`, `--color-accent-sky`, `--color-border-ink`), HiDPI `devicePixelRatio` clamped to `<= 2`, damped pointer + scroll parallax, `MutationObserver` on `document.documentElement` `data-theme`, strict `prefers-reduced-motion: reduce` static single-frame rendering, and clean cancellation on unmount.
- Produces in `frontend/src/components/EditorialIllustrations.tsx`:
  - `export function CodeToPitchIllustration({ className?: string })` — `2px`-stroke geometric SVG inside an `.editorial-thumb` (`18px` radius) depicting code brackets morphing into a structured pitch blueprint, animated with `5s cubic-bezier(0.45, 0, 0.55, 1)` CSS classes bound strictly to semantic CSS variables.
  - `export function PipelineOrbitIllustration({ className?: string })` — `2px`-stroke geometric SVG inside an `.editorial-thumb` (`18px` radius) depicting concentric geometric scanner frames and cobalt node pulse for `GeneratingView`.

- [ ] **Step 1: Write failing Vitest tests in `frontend/src/__tests__/motionAndVisuals.test.tsx`**

Test:
- `computeViewportScale(375, 812)` produces a balanced mobile projection scale where `projectRibbonLattice` projected node span covers at least 60% of viewport width (ensuring strong visibility on mobile viewports).
- `projectRibbonLattice` returns edges strictly sorted back-to-front (`edges[i].avgZ <= edges[i + 1].avgZ`) and shifts projection deterministically with `pointerX`, `pointerY`, and `scrollY`.
- `<GlacierMeshCanvas />` renders `<canvas className="glacier-mesh-canvas pointer-events-none" aria-hidden="true" />` (so pointer clicks and form inputs are never intercepted), draws exactly one static frame via mocked 2D context under `prefers-reduced-motion: reduce`, schedules **zero** `requestAnimationFrame` calls, and does not throw when `getContext('2d')` returns `null`.
- `<GlacierMeshCanvas />` with `prefers-reduced-motion: no-preference` schedules `requestAnimationFrame` and calls `cancelAnimationFrame` on unmount.
- `<CodeToPitchIllustration />` and `<PipelineOrbitIllustration />` render `.editorial-thumb` containers with `2px`-stroke SVGs using semantic `var(--color-*)` tokens and **zero** hardcoded hex/rgb/hsl color literals.

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/motionAndVisuals.test.tsx`
Expected: FAIL (`meshGeometry`, `GlacierMeshCanvas`, `EditorialIllustrations` missing).

- [ ] **Step 3: Implement `meshGeometry.ts`, `GlacierMeshCanvas.tsx`, `EditorialIllustrations.tsx`, and mount in `App.tsx`**

- Implement `frontend/src/lib/meshGeometry.ts` with pure, allocation-light parametric folded-ribbon math and perspective projection.
- Implement `frontend/src/components/GlacierMeshCanvas.tsx` rendering `<canvas className="glacier-mesh-canvas pointer-events-none" aria-hidden="true" />`, reading live semantic CSS tokens from `:root` (zero hardcoded colors in TSX!), attaching `pointermove` / `scroll` / `resize` / `matchMedia('change')` / `MutationObserver` listeners cleanly and removing all of them in cleanup.
- Implement `frontend/src/components/EditorialIllustrations.tsx` with clean geometric `2px`-stroke SVGs and CSS animation hook classes (`.svg-loop-drift`, `.svg-loop-pulse`, `.svg-loop-trace`).
- Mount `<GlacierMeshCanvas />` once at the top level of `frontend/src/App.tsx` (wrap views in a `z-index: 1` `.app-shell-layer` so the fixed `z-index: 0` non-interactive canvas sits smoothly behind every page without resetting on navigation or blocking inputs).

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 errors/warnings.

- [ ] **Step 5: Commit Task 3**

```bash
git add frontend/src/lib/meshGeometry.ts frontend/src/components/GlacierMeshCanvas.tsx frontend/src/components/EditorialIllustrations.tsx frontend/src/App.tsx frontend/src/__tests__/motionAndVisuals.test.tsx
git commit -m "feat(frontend): add 3D Glacier mesh canvas background and 2px semantic SVG illustrations"
```

---

### Task 4: Glacier & Cobalt Neo-Editorial Stylesheet Overhaul (`frontend/src/App.css`)

**Files:**
- Replace: `frontend/src/App.css`

**Interfaces:**
- Produces: Complete token-driven neo-editorial styling for every view (`.landing-page`, `.portal-page`, `.setup-page`, `.generating-page`, `.workspace-page`, `.app-header`, `.workspace-header`, `.editorial-thumb`, `.spec-modal`, `.spec-accordion`, `.glacier-mesh-canvas`, `.app-shell-layer`, and all preserved class hooks from `views.test.tsx`).

- [ ] **Step 1: Replace `frontend/src/App.css` with the Glacier & Cobalt Neo-Editorial stylesheet**

Enforce every rule from the design brief strictly:
- **Zero hardcoded hex/rgb/hsl color literals** in `App.css` — reference ONLY semantic `var(--color-*)` tokens (using `color-mix(in srgb, var(--color-...) <pct>%, transparent)` where subtle translucency like the sticky header backdrop or subtle canvas scrim is needed!).
- **Non-interactive Canvas Layer:** Explicitly style `.glacier-mesh-canvas { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }` and `.app-shell-layer { position: relative; z-index: 1; }` so the 3D background never intercepts clicks, drags, scrollbars, or form inputs.
- **Sharp `0px` corners + `1px solid var(--color-border-ink)`** on all structural containers: cards, panels, modals, specification accordions, input wells, textareas, `.audio-dropzone`, banners (`.mode-banner`, `.form-error`, `.review-banner`, `.clarification-banner`, `.toast`), and `#setup-help-panel`.
- **Brutalist Hover Feedback:** Interactive cards (`.feature-card`, `.template-card`, `.history-row`, `.notification-row`, `.plan-card`) transition to `background: var(--color-surface-elevated); box-shadow: var(--shadow-brutal); transform: translate(-2px, -2px)`. Completely remove all legacy `rainbow-border-rotate`, `circuit-rainbow-pulse`, and soft purple/pink glow rules!
- **Capsule (`border-radius: 9999px`) EXCLUSIVELY on:** badges (`.score-badge`, `.feature-label`, `.status-pill`, `.stack-pill`, `.eyebrow-pill`), nav pills (`.top-nav-item`, `.document-tabs button`, `.section-nav-item`), icon/account pills (`.notification-button`, `.avatar-button`), quick toggles (`.safe-list-toggle`, `.help-button`, `.spec-toggle-pill`), and action buttons (`.generate-button`, `.export-button`, `.clarification-submit`, `.record-button`, `.text-action`, `.landing-logo-button`).
- **Thumbnail Containers (`.editorial-thumb`):** `border-radius: 18px; overflow: hidden; border: 1px solid var(--color-border-ink); background: var(--color-surface-card)`.
- **Typography mapping:** Display headings (`h1`, `h2`, `h3`, `.brand-name`) use `var(--font-display)`; body uses `var(--font-sans)`; `.eyebrow`, `.panel-kicker`, `.score-badge`, `.stack-pill`, `code`, step numbers, counts, and timestamps use `var(--font-mono)`.
- **SVG 5-second animation loops:** `.svg-loop-drift`, `.svg-loop-pulse`, `.svg-loop-trace` using `5s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate`.
- **Strict Reduced Motion:** `@media (prefers-reduced-motion: reduce)` zeroes animation durations (`animation: none !important`), transitions (`transition: none !important`), and hover transforms (`transform: none !important`).
- **Responsive layout:** Clean grids on desktop (`>= 1024px`), tablet (`768px–1023px`), and mobile (`< 768px`), ensuring header navigation wraps or scrolls cleanly without horizontal page overflow.

- [ ] **Step 2: Run formatting, lint, tests, and production build**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: 0 errors, 0 warnings, all tests pass, smaller CSS bundle (dramatic reduction from 86 kB legacy CSS!).

- [ ] **Step 3: Commit Task 4**

```bash
git add frontend/src/App.css
git commit -m "style(frontend): overhaul App.css with Glacier and Cobalt Neo-Editorial design system"
```

---

### Task 5: Editorial View Refinement, Scannable Density & Collapsible Specification Matrices

**Files:**
- Modify: `frontend/src/components/AppHeader.tsx`
- Modify: `frontend/src/features/portal/PortalViews.tsx`
- Modify: `frontend/src/features/generator/CreateProjectView.tsx`
- Modify: `frontend/src/features/generator/GeneratingView.tsx`
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx`
- Modify: `frontend/src/App.tsx` (remove unused legacy PNG/circuit asset imports if superseded cleanly; keep `logoSrc` optional on components so unit tests stay backwards-compatible)
- Test: `frontend/src/__tests__/views.test.tsx`

**Interfaces:**
- Preserves all existing functional DOM selectors tested in `views.test.tsx` (`.landing-logo-button`, `.top-nav-item`, `.avatar-button img`, `.help-button`, `#setup-help-panel`, `.template-card`, `.generate-button`, `.generating-page`, `.generation-step.active`/`.complete`, `.workspace-page`, `.export-button`, `.score-badge.automate`, `[role="tablist"]`, `[role="tab"]`, `.section-nav strong`, `.safe-file`, `.safe-list-toggle`, `.review-banner`, `.clarification-banner`, `.clarification-submit`, `textarea.augment-editor`, `.mode-banner`, `.form-error`, `.toast`, `.history-row`).
- Adds:
  - Collapsible **Template Chapter Matrix** disclosure (`#template-outline-matrix`) in `CreateProjectView.tsx` displaying the exact chapters for the selected template (`GEMASTIK` 6 Indonesian chapters, `NASA_SPACE_APPS` 5 English chapters, `CLIENT_HANDOVER` 5 Indonesian chapters).
  - Expandable **Architecture & Pipeline Specification Matrix** modal (`role="dialog"`, `aria-modal="true"`, closes on `Escape` and close button) triggered from Dashboard in `PortalViews.tsx`, moving deep pipeline/guardrail details out of primary cards for scannable density.
  - Collapsible specification disclosures for **Berkas Sensitif Diblokir** and **Transkrip Audio** in `WorkspaceView.tsx` alongside the existing `.safe-list-toggle` for **Berkas Aman**.

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/views.test.tsx` for new Neo-Editorial components & collapsible matrices**

Add tests verifying:
- `AppHeader` renders borderless `<BrandMark />` SVG (zero `<img src>` inside `.brand-mark`) while retaining `.avatar-button img` error fallback.
- `PortalViews` `landing` renders `<BrandMark />`, `.editorial-thumb` (`CodeToPitchIllustration`), mono spec pills, and `.landing-logo-button` navigating to `'dashboard'`.
- `PortalViews` `dashboard` opens the expandable **Specification Matrix** modal (`role="dialog"`) via capsule trigger button and closes it on `Escape` key press.
- `CreateProjectView` toggles `#template-outline-matrix` to reveal the exact chapters for `GEMASTIK`, `NASA_SPACE_APPS`, and `CLIENT_HANDOVER` on demand.
- `WorkspaceView` renders collapsible disclosures for blocked sensitive files and audio transcript while preserving `.safe-file`, `.safe-list-toggle`, `.review-banner`, `.clarification-banner`, and `textarea.augment-editor`.

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/views.test.tsx`
Expected: FAIL (new assertions fail before view updates).

- [ ] **Step 3: Refine `AppHeader`, `PortalViews`, `CreateProjectView`, `GeneratingView`, `WorkspaceView`, and `App.tsx`**

- Update `AppHeader.tsx`: render `<BrandMark size="sm" />` inside `.brand-mark`, make `logoSrc?: string` optional, remove `rainbow-interactive` classes cleanly, keep `.top-nav-item`, `.notification-button`, `.avatar-button`, `.export-button` intact.
- Update `PortalViews.tsx`:
  - `landing`: editorial hero plate (`0px` border, crisp `1px` ink rule), `<BrandMark size="lg" />`, `Space Grotesk` headline, concise 1-line tagline, 3 mono spec pills, `18px`-radius `<CodeToPitchIllustration />`, and capsule `.landing-logo-button` CTA.
  - `dashboard`: scannable editorial hero with `<CodeToPitchIllustration />`, 3 crisp brutalist-hover `.feature-card` cards, concise Notifications + Plan cards, and a capsule `"Lihat Spesifikasi Sistem"` button opening the sharp `0px`-corner Specification Matrix modal (`role="dialog"`, `aria-modal="true"`, `Escape` handler).
  - `plans`, `history`, `notifications`, `settings`, `profile`: scannable card density, mono status/template pills, sharp `0px` structural frames, and crisp light/dark Glacier & Cobalt theme cards in `settings`.
- Update `CreateProjectView.tsx`:
  - Mono step numbers (`01`, `02`, `03`), sharp `0px` input wells, concise template cards + collapsible `#template-outline-matrix` showing exact chapter outlines per template, capsule buttons, sharp `#setup-help-panel`.
- Update `GeneratingView.tsx`:
  - Sharp `0px` status card with `18px`-radius `<PipelineOrbitIllustration />` and mono `.generation-step` list.
- Update `WorkspaceView.tsx`:
  - Sharp `0px` left rail & right studio, capsule tabs & buttons, collapsible disclosures for blocked files & audio transcript alongside `.safe-list-toggle`, zero raw HTML injection.
- Update `App.tsx`: remove unused legacy PNG/circuit imports if no longer rendered; drop no-op spotlight CSS vars cleanly while preserving existing prop types/tests.
- Ensure ZERO hardcoded hex/rgb/hsl color strings appear in ANY `.tsx` file.

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All existing + new Vitest tests pass, 0 warnings/errors, clean production build.

- [ ] **Step 5: Commit Task 5**

```bash
git add frontend/src/App.tsx frontend/src/components/AppHeader.tsx frontend/src/features/portal/PortalViews.tsx frontend/src/features/generator/CreateProjectView.tsx frontend/src/features/generator/GeneratingView.tsx frontend/src/features/workspace/WorkspaceView.tsx frontend/src/__tests__/views.test.tsx
git commit -m "feat(frontend): refine all views with Glacier and Cobalt Neo-Editorial layout and collapsible spec matrices"
```

---

### Task 6: Static Token & Policy Audit, Full-Stack Verification & `.docs/HANDOFF.md` Update

**Files:**
- Modify: `.docs/HANDOFF.md`

- [ ] **Step 1: Run comprehensive static policy & semantic-token audit**

Verify across `frontend/src/`:
- Zero hardcoded hex/rgb/hsl color literals in `frontend/src/**/*.tsx`, `frontend/src/lib/*.ts`, and `frontend/src/App.css` (allowed ONLY in `frontend/src/index.css` token definitions and `frontend/public/favicon.svg`!).
- Zero prose comments in `frontend/src/` (only `// @vitest-environment jsdom` and `/// <reference types="vite/client" />`).
- Zero `console.*`, zero `dangerouslySetInnerHTML`, zero `any`.
- Zero dead legacy `rainbow-border-rotate` or `circuit-rainbow-pulse` artifacts left in `frontend/src/`.

- [ ] **Step 2: Run full frontend + backend verification suites**

- Frontend (`frontend/`): `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
- Backend (`backend/`): `uv lock --check && .venv/bin/pytest -q && .venv/bin/ruff check . && .venv/bin/ruff format --check .`

- [ ] **Step 3: Append UI/UX Refinement & Branch Cleanup section to `.docs/HANDOFF.md` and commit**

Preserve all prior sections in `.docs/HANDOFF.md` untouched and append `## Branch Hygiene & Glacier & Cobalt Neo-Editorial UI/UX Refinement` recording the branch cleanup outcome, design system architecture, CSS bundle size reduction, exact test counts, and policy audit confirmation.

```bash
git add .docs/HANDOFF.md
git commit -m "docs: record branch cleanup and Glacier & Cobalt Neo-Editorial UI refinement in HANDOFF.md"
```
