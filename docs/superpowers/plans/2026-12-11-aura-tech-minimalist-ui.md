# Aura Tech Minimalist UI/UX & Readability Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transition ProyekRapi AI's frontend from Glacier & Cobalt Neo-Brutalist (with 3D canvas) to a calm, ultra-minimalist **Aura Tech** design system inspired by KupasKontrak — adopting the Material 3 Electric Violet / Energized Gold / Aquamarine Mint tonal palette, `Playfair Display` + `Inter` + `Space Grotesk` + `JetBrains Mono` typography, pure `0px` sharp architectural geometry, tonal surface layering with soft diffused ambient paper shadows, a circular SVG Confidence Gauge, complete removal of the 3D background, and an automated **WCAG 2.1 contrast + live Headless Chrome layout readability audit**.

**Architecture:** All light (`:root` / `@theme`) and obsidian-violet dark (`html[data-theme='dark']`) Material 3 tonal tokens live centrally in `frontend/src/index.css`, with zero hardcoded color literals anywhere in TSX or `frontend/src/App.css`. Removing `GlacierMeshCanvas.tsx`, `meshGeometry.ts`, and `EditorialIllustrations.tsx` strips visual clutter and canvas overhead while leaving all `.docs/guide.md` API contracts, `App.tsx` async concurrency guards, and interactive workflow hooks untouched. Readability is verified at two levels: (1) a permanent Vitest WCAG 2.1 contrast & CSS layout-invariant test suite (`readabilityAudit.test.ts`), and (2) a live Headless Chrome (`google-chrome-stable`) CDP viewport audit checking real rendered `scrollWidth`, clipping, contrast, and screenshots across Desktop (`1440×900`), Tablet (`900×1024`), and Mobile (`375×812`) in both light and dark modes.

**Tech Stack:** React 19, TypeScript (`strict: true`), Vite 8, Tailwind CSS v4 (`@theme`), Lucide React, inline semantic SVG (`BrandMark`, `ConfidenceGauge`), Vitest + jsdom, Prettier, type-aware `oxlint`, Headless Chrome (`google-chrome-stable`) via CDP.

**Spec:** `.docs/spec.md`, `.docs/guide.md`, `.agents/rules/global_rules.md`, and the user's Aura Tech (adapted from Aura Legal / KupasKontrak) design reference.

## Global Constraints

- Zero prose comments in `frontend/src/` (`.ts`, `.tsx`, `.css`); only narrow zero-prose tool directives (`// @vitest-environment jsdom`, `/// <reference types="vite/client" />`) are permitted.
- Zero hardcoded hex/rgb/hsl color literals in `frontend/src/**/*.tsx`, `frontend/src/lib/*.ts`, or `frontend/src/App.css`; literal color values belong strictly in `frontend/src/index.css` and `frontend/public/favicon.svg`.
- Zero `console.*`, zero `dangerouslySetInnerHTML`, zero `any`.
- Keep all copy strictly **ProyekRapi AI tech/code-to-pitch domain** (zero legal terminology).
- Preserve all `.docs/guide.md` API contracts, uppercase autonomy modes (`AUTOMATE`, `AUGMENT`, `NEEDS_INPUT`), uppercase template IDs (`GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`), and existing interactive DOM selectors tested in `frontend/src/__tests__/views.test.tsx`.
- Frontend quality gates must pass before completion: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`.

## Review Focus

1. **Dark-mode contrast regression on tonal surfaces & status banners:** M3 light tokens (`#2b00bb` primary on `#fcf8ff`) do not invert naively to dark mode; every foreground/background token pair across all 6 surface tiers (`surface` through `surface-container-highest`), buttons, active hovers, and status banners (`AUTOMATE` mint, `AUGMENT` gold, `NEEDS_INPUT` red) must meet WCAG 2.1 AA (`>= 4.5:1`) in BOTH light and dark themes — pinned by Task 4's automated mathematical WCAG contrast test suite (`readabilityAudit.test.ts`).
2. **Lingering 3D canvas, brutalist black borders, or capsule pill remnants:** Leaving `GlacierMeshCanvas`, `meshGeometry`, `4px 4px 0px #000` shadows, or `9999px` pills breaks the calm KupasKontrak minimalism — pinned by Task 1 (file deletions + zero `<canvas>` test) and Task 4 (`App.css` invariant assertions).
3. **Scrollable `Konteks Proyek` & Workspace 3-pane readability:** Converting the workspace to Aura Tech tonal tiers must preserve the pinned header + scrollable `.context-panel-scroll` (`flex-shrink: 0` children, `flex-shrink: 0` file icons) + pinned circular `ConfidenceGauge` footer, generous `.section-nav` vertical spacing (`>= 14px`), and `1.6` line-height in document editors — pinned by Task 3 & Task 4 tests and Task 5 live Chrome audit.
4. **Horizontal overflow or clipped controls across Desktop, Tablet & Mobile:** Generous `40px+` desktop margins must scale down gracefully to `1rem` (`16px`) on mobile (`< 768px`) so `scrollWidth <= innerWidth` holds on every page and breakpoint — pinned by Task 5 live Headless Chrome CDP layout audit across `1440×900`, `900×1024`, and `375×812`.
5. **Accessible circular `ConfidenceGauge` & `SpecMatrixModal` focus preservation:** Replacing the linear bar with an SVG circular gauge must retain `role="progressbar"` + `aria-valuenow` + `aria-valuemin`/`max` and semantic color tiers (`> 90` Mint `AUTOMATE`, `70–90` Gold `AUGMENT`, `< 70` Red `NEEDS_INPUT`) without breaking existing Workspace or Dashboard modal focus tests — pinned by Task 3 Vitest tests.

---

## File Structure

### Create
- `frontend/src/components/ConfidenceGauge.tsx` — semantic circular SVG progress gauge (`> 90` Mint, `70–90` Gold, `< 70` Red) with accessible `role="progressbar"`.
- `frontend/src/__tests__/readabilityAudit.test.ts` — automated WCAG 2.1 luminance/contrast ratio calculator auditing every light & dark semantic token pair plus CSS layout & typography readability invariants.

### Delete (Remove 3D Background & Heavy Vector Clutter)
- `frontend/src/components/GlacierMeshCanvas.tsx`
- `frontend/src/lib/meshGeometry.ts`
- `frontend/src/components/EditorialIllustrations.tsx`
- `frontend/src/__tests__/motionAndVisuals.test.tsx`

### Modify
- `frontend/index.html` — load `Playfair Display`, `Inter`, `Space Grotesk`, and `JetBrains Mono`; update `theme-color` meta tags (`#fcf8ff` light / `#111018` dark).
- `frontend/public/favicon.svg` — borderless geometric monogram in Aura Tech colors (`#1b1b23` + `#2b00bb` light; `#f3effc` + `#c5c0ff` dark).
- `frontend/src/components/BrandMark.tsx` — bind monogram fills to `var(--color-on-surface)` and `var(--color-primary)`.
- `frontend/src/index.css` — complete Material 3 Aura Tech light (`@theme` + `:root`) and dark (`html[data-theme='dark']`) token system, typography tokens, soft ambient shadow tokens, and subtle sharp `0px` scrollbars.
- `frontend/src/App.css` — KupasKontrak-inspired minimalist Aura Tech stylesheet (sharp `0px` everywhere, tonal surface hierarchy, `1px solid var(--color-outline-variant)` hairlines, diffused ambient paper shadows, `3px` left-strip insight cards, Mint/Gold/Violet editor highlights, `1.6` editor line-height, `.confidence-gauge`, responsive desktop/tablet/mobile margins).
- `frontend/src/App.tsx` — remove `<GlacierMeshCanvas />` and `.app-shell-layer` wrapper.
- `frontend/src/components/AppHeader.tsx` — clean Aura Tech minimalist header (`Playfair Display` brand + `Space Grotesk` / `Inter` sharp nav tabs).
- `frontend/src/features/portal/PortalViews.tsx` — calm KupasKontrak-style Landing & Dashboard (generous whitespace, zero busy illustrations, sharp tonal cards, `Aura Terang` / `Aura Gelap` settings labels, preserved `SpecMatrixModal` focus management).
- `frontend/src/features/generator/CreateProjectView.tsx`, `GeneratingView.tsx` — minimalist sharp forms, clean thin-stroke circular loader in `GeneratingView`.
- `frontend/src/features/workspace/WorkspaceView.tsx` — integrate `<ConfidenceGauge />` in pinned `Konteks Proyek` footer, keep `.context-panel-scroll`, `.spec-accordion` disclosures, and Aura highlight banners (`AUTOMATE` mint, `AUGMENT` gold, `NEEDS_INPUT` dashed violet/error).
- `frontend/src/__tests__/designSystem.test.tsx`, `frontend/src/__tests__/views.test.tsx`.
- `.docs/HANDOFF.md` — record Aura Tech redesign and live readability/contrast verification results.

---

### Task 1: Aura Tech Semantic Token Foundation, Fonts, BrandMark/Favicon & 3D Background Removal

**Files:**
- Delete: `frontend/src/components/GlacierMeshCanvas.tsx`, `frontend/src/lib/meshGeometry.ts`, `frontend/src/components/EditorialIllustrations.tsx`, `frontend/src/__tests__/motionAndVisuals.test.tsx`
- Modify: `frontend/index.html`, `frontend/public/favicon.svg`, `frontend/src/components/BrandMark.tsx`, `frontend/src/index.css`, `frontend/src/App.tsx`
- Modify: `frontend/src/features/portal/PortalViews.tsx` & `frontend/src/features/generator/GeneratingView.tsx` (minimal compile-keeping removal of deleted `EditorialIllustrations` imports so Task 1 stays 100% green)
- Test: `frontend/src/__tests__/designSystem.test.tsx`

**Interfaces:**
- Produces in `frontend/src/index.css` (`@theme`, `:root`, and `html[data-theme='dark']`):
  - Full M3 Aura Tech color tokens: `--color-surface`, `--color-surface-dim`, `--color-surface-bright`, `--color-surface-container-lowest`, `--color-surface-container-low`, `--color-surface-container`, `--color-surface-container-high`, `--color-surface-container-highest`, `--color-on-surface`, `--color-on-surface-variant`, `--color-inverse-surface`, `--color-inverse-on-surface`, `--color-outline`, `--color-outline-variant`, `--color-surface-tint`, `--color-primary`, `--color-on-primary`, `--color-primary-container`, `--color-on-primary-container`, `--color-inverse-primary`, `--color-primary-fixed`, `--color-primary-fixed-dim`, `--color-on-primary-fixed`, `--color-on-primary-fixed-variant`, `--color-secondary`, `--color-on-secondary`, `--color-secondary-container`, `--color-on-secondary-container`, `--color-secondary-fixed`, `--color-secondary-fixed-dim`, `--color-on-secondary-fixed`, `--color-on-secondary-fixed-variant`, `--color-tertiary`, `--color-on-tertiary`, `--color-tertiary-container`, `--color-on-tertiary-container`, `--color-tertiary-fixed`, `--color-tertiary-fixed-dim`, `--color-on-tertiary-fixed`, `--color-on-tertiary-fixed-variant`, `--color-error`, `--color-on-error`, `--color-error-container`, `--color-on-error-container`.
  - Compatibility aliases (pointing to Aura tokens until Task 2 finishes `App.css` so intermediate build stays green): `--color-bg-page`, `--color-surface-card`, `--color-surface-elevated`, `--color-border-ink`, `--color-text-primary`, `--color-text-muted`, `--color-accent-primary`, `--color-accent-hover`, `--color-on-accent`.
  - Typography tokens: `--font-display: 'Playfair Display', Georgia, serif`, `--font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif`, `--font-label: 'Space Grotesk', ui-sans-serif, system-ui, sans-serif`, `--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`.
  - Elevation & shape tokens: `--shadow-ambient`, `--shadow-ambient-hover`, `--radius-sharp: 0px`.

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/designSystem.test.tsx`**

Assert:
- `frontend/index.html` loads `Playfair Display`, `Inter`, `Space Grotesk`, and `JetBrains Mono` with `theme-color` `#fcf8ff` / `#111018`.
- `frontend/public/favicon.svg` switches `#1b1b23` + `#2b00bb` (light) to `#f3effc` + `#c5c0ff` (dark) under `@media (prefers-color-scheme: dark)`.
- `frontend/src/components/BrandMark.tsx` references `var(--color-on-surface)` and `var(--color-primary)` with zero hardcoded hex colors.
- `frontend/src/index.css` declares all Aura Tech M3 surface/primary/secondary/tertiary/error tokens in `@theme`, `:root`, and `html[data-theme='dark']`, plus `--font-display` (`Playfair Display`), `--font-sans` (`Inter`), `--font-label` (`Space Grotesk`), `--font-mono` (`JetBrains Mono`).
- Mounting `<App />` renders **zero** `<canvas>` elements (confirming 3D background removal).

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/designSystem.test.tsx`
Expected: FAIL (Glacier tokens & `<canvas>` still present).

- [ ] **Step 3: Implement Aura Tech tokens, fonts, adaptive favicon, `BrandMark`, and delete 3D background + heavy illustrations**

- Delete `frontend/src/components/GlacierMeshCanvas.tsx`, `frontend/src/lib/meshGeometry.ts`, `frontend/src/components/EditorialIllustrations.tsx`, and `frontend/src/__tests__/motionAndVisuals.test.tsx`.
- Update `frontend/index.html`, `frontend/public/favicon.svg`, `frontend/src/components/BrandMark.tsx`, `frontend/src/index.css`, and `frontend/src/App.tsx` (removing `<GlacierMeshCanvas />` and `.app-shell-layer`).
- Remove `CodeToPitchIllustration` / `PipelineOrbitIllustration` usages cleanly in `PortalViews.tsx` and `GeneratingView.tsx` (replacing `GeneratingView`'s illustration with a minimal `<LoaderCircle size={32} />` placeholder to be polished in Task 3) so every check stays green immediately.

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 warnings/errors, clean production build with zero canvas bundle code.

- [ ] **Step 5: Commit Task 1**

```bash
git add -A frontend/
git commit -m "feat(frontend): switch to Aura Tech M3 tokens and Playfair/Inter/Space Grotesk, remove 3D canvas"
```

---

### Task 2: KupasKontrak-Inspired Minimalist Stylesheet Overhaul (`frontend/src/App.css`)

**Files:**
- Replace: `frontend/src/App.css`
- Modify: `frontend/src/index.css` (remove temporary Glacier compatibility aliases once `App.css` exclusively uses Aura M3 tokens)

**Interfaces:**
- Produces in `frontend/src/App.css`: Pure Aura Tech minimalist styling using strictly M3 semantic tokens (`var(--color-surface*)`, `var(--color-on-surface*)`, `var(--color-primary*)`, `var(--color-secondary*)`, `var(--color-tertiary*)`, `var(--color-error*)`, `var(--color-outline*)`, `var(--shadow-ambient*)`, `var(--radius-sharp)`):
  - **0px sharp corners everywhere** (`border-radius: var(--radius-sharp)` on every card, button, nav tab, badge, chip, input, modal, accordion, and scrollbar — zero `9999px` pills, zero `18px` thumb radii, zero brutalist `4px 4px 0px #000` shadows!).
  - **Tonal layering + subtle `1px solid var(--color-outline-variant)` hairlines + soft ambient shadows** (`var(--shadow-ambient)`).
  - **Generous whitespace:** `max-width: 1280px` containers, `2.5rem` (`40px`) outer margins on desktop scaling to `1.5rem` on tablet and `1rem` on mobile (`< 768px`).
  - **Typography scale:** `Playfair Display` display headings (`48px` xl / `32px` lg / `24px` md / `28px` mobile lg, `-0.02em`), `Inter` body (`16px` / `1.5`, `18px` lead / `1.6`, editor text `1.6` line-height), `Space Grotesk` uppercase labels (`12px`, `600`, `0.05em` tracking), `JetBrains Mono` strictly for file paths, code snippets, and README editor.
  - **Buttons:** Primary Electric Violet (`var(--color-primary)`, borderless, white text `var(--color-on-primary)`, hover `var(--color-primary-container)`); Secondary/Ghost (`transparent` or `var(--color-surface-container-lowest)`, `1px solid var(--color-outline-variant)`, subtle hover `color-mix(in srgb, var(--color-primary-container) 6%, transparent)`); Active nav/tab/section/account buttons (`var(--color-primary)` + `var(--color-on-primary)`, hover `var(--color-primary-container)` + `var(--color-on-primary)` — zero contrast traps in light or dark!).
  - **Left-strip insight/status cards (`3px` left border):** Security verified / `AUTOMATE` (`var(--color-tertiary)` + subtle mint tint), `AUGMENT` review (`var(--color-secondary-container)` gold + soft gold tint), `NEEDS_INPUT` / blocked (`var(--color-error)` + soft error container tint), AI/System notice (`var(--color-primary)` + dashed or crisp violet tint).
  - **Workspace readability guarantees preserved:** `.context-panel` pinned header & pinned `.confidence-summary` around `.context-panel-scroll` (`flex: 1 1 auto; min-height: 0; overflow-y: auto;`, `.context-panel-scroll > * { flex-shrink: 0; }`, relaxed to `overflow: visible` at `<= 1024px`), `.safe-file svg, .blocked-file svg { flex-shrink: 0; }`, `.section-nav` generous vertical `gap: 14px` and button `padding: 12px 15px; flex-shrink: 0;`.
  - **Circular Confidence Gauge styles:** `.confidence-gauge`, `.confidence-gauge-svg`, `.confidence-gauge-track`, `.confidence-gauge-progress.automate` (Mint), `.augment` (Gold), `.needs-input` (Error Red).
  - **Strict `@media (prefers-reduced-motion: reduce)`** and crisp `:focus-visible` outlines (`2px solid var(--color-primary)`).

- [ ] **Step 1: Rewrite `frontend/src/App.css` cleanly for Aura Tech minimalism and clean up temporary aliases in `index.css`**

Ensure:
- **0** prose comments (`/* ... */`).
- **0** hardcoded hex/rgb/hsl color literals in `App.css` (all via semantic `var(--color-*)` and `color-mix(in srgb, ...)`).
- **0** `.glacier-mesh-canvas`, `.app-shell-layer`, `.editorial-thumb`, `--shadow-brutal`, or `--radius-pill` rules.

- [ ] **Step 2: Run full frontend verification suite**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 warnings/errors, clean lean CSS bundle.

- [ ] **Step 3: Commit Task 2**

```bash
git add frontend/src/index.css frontend/src/App.css
git commit -m "style(frontend): redesign App.css with Aura Tech minimalism, sharp 0px geometry, and tonal elevation"
```

---

### Task 3: Minimalist KupasKontrak-Style View Refinement & Circular `<ConfidenceGauge />`

**Files:**
- Create: `frontend/src/components/ConfidenceGauge.tsx`
- Modify: `frontend/src/components/AppHeader.tsx`
- Modify: `frontend/src/features/portal/PortalViews.tsx`
- Modify: `frontend/src/features/generator/CreateProjectView.tsx`
- Modify: `frontend/src/features/generator/GeneratingView.tsx`
- Modify: `frontend/src/features/workspace/WorkspaceView.tsx`
- Test: `frontend/src/__tests__/views.test.tsx`

**Interfaces:**
- Produces in `frontend/src/components/ConfidenceGauge.tsx`:
  - `export interface ConfidenceGaugeProps { score: number; autonomyMode?: AutonomyMode }`
  - `export function ConfidenceGauge({ score, autonomyMode }: ConfidenceGaugeProps)` — renders accessible circular SVG gauge (`role="progressbar"`, `aria-label="Confidence keseluruhan"`, `aria-valuenow={clampedScore}`, `aria-valuemin={0}`, `aria-valuemax={100}`) colored via CSS semantic tier classes (`automate` when `score > 90`, `augment` when `70 <= score <= 90`, `needs-input` when `score < 70` — or following `autonomyMode` when explicitly provided), with zero hardcoded colors in TSX.

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/views.test.tsx`**

Add/update tests:
- `<ConfidenceGauge />` renders `role="progressbar"` with exact `aria-valuenow`, clamped `[0, 100]`, circular `<svg>` ring (`circle.confidence-gauge-progress`), and semantic tier classes (`automate` for `94`, `augment` for `82`, `needs-input` for `58`).
- `WorkspaceView` renders `<ConfidenceGauge />` inside `.confidence-summary` (pinned outside `.context-panel-scroll`) while preserving all existing `.context-panel-scroll`, `.spec-accordion`, `.score-badge`, `[role="tablist"]`, `.review-banner`, `.clarification-banner`, and export assertions.
- `PortalViews` `landing` renders calm minimalist KupasKontrak-style entrance with `<BrandMark />`, `Playfair Display` headline, 3 sharp `.stack-pill` tags, `.landing-logo-button`, and zero `<canvas>` or `.editorial-thumb`.
- `PortalViews` `settings` renders `Aura Terang` and `Aura Gelap` theme cards cleanly.

- [ ] **Step 2: Run Vitest to confirm new tests fail**

Run: `cd frontend && npx vitest run src/__tests__/views.test.tsx`
Expected: FAIL (`ConfidenceGauge` missing, settings copy not updated).

- [ ] **Step 3: Implement `ConfidenceGauge.tsx` and refine views for calm Aura Tech minimalism**

- Create `frontend/src/components/ConfidenceGauge.tsx`.
- Update `WorkspaceView.tsx` to render `<ConfidenceGauge score={projectResult.overall_confidence} autonomyMode={projectResult.autonomy_mode} />` inside `.confidence-summary`, keeping the clean pinned-footer layout.
- Refine `PortalViews.tsx`:
  - `landing`: serene centered minimalist plate with generous whitespace, borderless `<BrandMark size="lg" />`, `Playfair Display` display headline, concise tech tagline, 3 understated sharp `.stack-pill` spec tags (`MCP Security Filter`, `Hybrid Guardrails`, `WeasyPrint A4`), and single sharp Electric Violet CTA (`.landing-logo-button`).
  - `dashboard`: airy single-column editorial hero with generous breathing room (clean `Playfair Display` title + tagline + Electric Violet CTA + Ghost `"Lihat Spesifikasi Sistem"` button), 3 sharp white `.feature-card` cards with aligned `.feature-card-top` icon + `Space Grotesk` label row, clean Notifications & Plan lower row, and `SpecMatrixModal` with full focus management intact.
  - `settings`: update labels to `Aura Terang` (`Violet & Slate`) and `Aura Gelap` (`Obsidian & Violet`).
- Refine `GeneratingView.tsx`: replace placeholder with a crisp minimalist thin-stroke SVG progress ring (`var(--color-primary)`, respects `prefers-reduced-motion`) above the clean `.generation-steps` list.
- Keep `AppHeader.tsx` and `CreateProjectView.tsx` clean, scannable, and free of any hardcoded color literals or prose comments.

- [ ] **Step 4: Run full frontend verification suite**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
Expected: All tests pass, 0 warnings/errors, clean production build.

- [ ] **Step 5: Commit Task 3**

```bash
git add frontend/src/components/ConfidenceGauge.tsx frontend/src/components/AppHeader.tsx frontend/src/features/portal/PortalViews.tsx frontend/src/features/generator/CreateProjectView.tsx frontend/src/features/generator/GeneratingView.tsx frontend/src/features/workspace/WorkspaceView.tsx frontend/src/__tests__/views.test.tsx
git commit -m "feat(frontend): refine views for Aura Tech minimalism and add circular ConfidenceGauge"
```

---

### Task 4: Automated WCAG 2.1 Contrast & CSS Readability Audit Suite (`readabilityAudit.test.ts`)

**Files:**
- Create: `frontend/src/__tests__/readabilityAudit.test.ts`

**Interfaces:**
- Produces: Permanent Vitest readability & WCAG 2.1 contrast gate verifying every Light and Dark foreground/background token pair mathematically (`>= 7.0:1` AAA for primary body text across all 6 surface tiers; `>= 4.5:1` AA for all muted text, primary/hover buttons, active nav pills, secondary/AUGMENT highlights, tertiary/AUTOMATE badges, and error/NEEDS_INPUT surfaces) PLUS structural layout & typography readability invariants in `App.css`.

- [ ] **Step 1: Write `frontend/src/__tests__/readabilityAudit.test.ts`**

Implement pure W3C WCAG 2.1 relative luminance & contrast ratio helpers (`hexToRgb`, `relativeLuminance`, `contrastRatio`), parse `:root` and `html[data-theme='dark']` custom properties directly from `frontend/src/index.css`, and test:
1. **Light mode (`:root`) WCAG 2.1 contrast matrix:**
   - `--color-on-surface` on all 6 surface tiers (`--color-surface`, `--color-surface-container-lowest`, `--color-surface-container-low`, `--color-surface-container`, `--color-surface-container-high`, `--color-surface-container-highest`) >= **7.0:1** (AAA).
   - `--color-on-surface-variant` on all 6 surface tiers >= **4.5:1** (AA).
   - `--color-on-primary` on `--color-primary` and `--color-primary-container` (hover) >= **4.5:1**.
   - `--color-on-primary-fixed` on `--color-primary-fixed` >= **7.0:1**.
   - `--color-on-secondary` on `--color-secondary`, `--color-on-secondary-fixed` on `--color-secondary-fixed`, `--color-on-secondary-container` on `--color-secondary-container` >= **4.5:1**.
   - `--color-on-tertiary` on `--color-tertiary`, `--color-on-tertiary-container` on `--color-tertiary-container`, `--color-on-tertiary-fixed` on `--color-tertiary-fixed` >= **4.5:1**.
   - `--color-on-error` on `--color-error`, `--color-on-error-container` on `--color-error-container` >= **4.5:1**.
2. **Dark mode (`html[data-theme='dark']`) WCAG 2.1 contrast matrix:**
   - Identical comprehensive assertions across all 6 dark surface tiers, primary/hover buttons, secondary/AUGMENT, tertiary/AUTOMATE, and error/NEEDS_INPUT pairs -> ALL >= **4.5:1** (and primary text on surfaces >= **7.0:1**)!
3. **Typography, Shape & Layout Readability Invariants (`App.css`):**
   - Document editors (`.technical-editor textarea`, `.augment-editor`, `.section-body`) enforce readable `line-height` >= `1.6`.
   - Zero `9999px` capsule pills or brutalist `4px 4px 0px` shadows remain in `App.css`.
   - Zero `.glacier-mesh-canvas` rules remain in `App.css`.
   - `.context-panel-scroll` enforces `overflow-y: auto` + `min-height: 0`, `.context-panel-scroll > *` enforces `flex-shrink: 0`, `.safe-file svg, .blocked-file svg` enforces `flex-shrink: 0`, `.section-nav` enforces vertical `gap >= 14px`.
   - Every `.active:hover:not(:disabled)` rule explicitly preserves `background-color` + `color`.
   - Zero hardcoded hex/rgb/hsl color literals in `App.css` or any non-test `.ts`/`.tsx` file outside `index.css`.

- [ ] **Step 2: Run Vitest and fix any token contrast pair that falls below WCAG AA/AAA**

Run: `cd frontend && npx vitest run src/__tests__/readabilityAudit.test.ts`
Expected: Every single light & dark contrast assertion and layout invariant passes (`exit 0`). If any pair scores `< 4.5:1` (or `< 7.0:1` for body text), tune the dark-mode token in `index.css` cleanly and re-verify until 100% green!

- [ ] **Step 3: Run full frontend verification suite & commit Task 4**

Run: `cd frontend && npm run format && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
```bash
git add frontend/src/__tests__/readabilityAudit.test.ts frontend/src/index.css
git commit -m "test(frontend): add automated WCAG 2.1 contrast and CSS layout readability audit suite"
```

---

### Task 5: Live Headless Chrome Rendered Layout & Contrast Audit + Full-Stack Verification + `.docs/HANDOFF.md`

**Files:**
- Modify: `.docs/HANDOFF.md`
- Scratch (NOT committed — saved to conversation artifact dir `/home/renhartoz/.gemini/antigravity/brain/446b2c97-758b-4548-9fc1-9b080da02193/scratch/`): live rendered verification screenshots & Chrome CDP readability report

**Interfaces:**
- Verifies live rendered pixels, computed CSS contrast, bounding boxes, and scroll behavior inside real `/usr/bin/google-chrome-stable --headless=new` across Desktop (`1440×900`), Tablet (`900×1024`), and Mobile (`375×812`) in BOTH Light and Dark themes.

- [ ] **Step 1: Run live Headless Chrome CDP Layout & Computed-Contrast Audit**

Start a temporary Vite dev server with `VITE_API_MODE=mock` on an ephemeral port (e.g. `4173`) and launch temporary `/usr/bin/google-chrome-stable --headless=new --remote-debugging-port=9222` inside a single `try / finally` Node script (outside the repo or in `/tmp`, guaranteed to kill both Vite and Chrome before exiting!).

Walk through:
1. **Landing** (`1440×900` light & dark, `375×812` light)
2. **Home / Dashboard** (`1440×900` light & dark, `900×1024`, `375×812`) — including hovering active `Home` nav pill and opening `SpecMatrixModal`
3. **Buat Dokumen** (`1440×900`, `375×812`) — including toggling `#template-outline-matrix` and `#setup-help-panel`
4. **Workspace** (submit mock generation -> Business tab + expanded `Berkas Sensitif Diblokir` & `Transkrip Audio` + circular `ConfidenceGauge`, plus Technical tab) at `1440×900` light & dark and `375×812`
5. **Pengaturan** (verify Light & Dark toggle)

Assert in real Chrome DOM:
- **Zero horizontal overflow:** `document.documentElement.scrollWidth <= window.innerWidth` on every route and viewport!
- **Zero `<canvas>` elements** present anywhere in DOM.
- **Computed WCAG contrast (`>= 4.5:1` normal text, `>= 3.0:1` >= 24px/19px-bold headings)** across all visible text elements on every route in BOTH light and dark modes (including hovered active navbar pills!).
- **Scrollable `Konteks Proyek`:** on `1440×900`, `.context-panel-scroll` has `overflowY === 'auto'`, every `.spec-accordion` has `height > 0` with zero child text clipped outside its scroll box, and `.confidence-summary` stays visible inside the viewport!
- **Save PNG screenshots** of Desktop Light (Landing, Home, Create, Workspace) + Desktop Dark (Home, Workspace) + Mobile Light (Home, Workspace) to `/home/renhartoz/.gemini/antigravity/brain/446b2c97-758b-4548-9fc1-9b080da02193/scratch/` for visual inspection!
- If the live Chrome audit catches ANY real overflow, clipping, or low-contrast element, fix it cleanly in `App.css` / TSX, re-run the Chrome audit until 100% pass, and commit the fix!

- [ ] **Step 2: Run full frontend & backend verification suites + static policy audit**

- Frontend (`frontend/`): `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
- Backend (`backend/`): `uv lock --check && .venv/bin/pytest -q && .venv/bin/ruff check . && .venv/bin/ruff format --check .`
- Confirm 0 prose comments, 0 hardcoded colors outside `index.css` & `favicon.svg`, 0 `console.*`, 0 `any`, 0 `dangerouslySetInnerHTML`, 0 untracked scratch files in repo, and 0 lingering Chrome/Vite processes.

- [ ] **Step 3: Update `.docs/HANDOFF.md` and commit**

Append a concise `## Aura Tech Minimalist UI/UX & Readability Audit` section (leaving ALL prior sections untouched!) recording the Aura Tech design system migration, 3D canvas removal, circular `ConfidenceGauge`, exact WCAG contrast ratios verified in Light & Dark modes, live Headless Chrome layout/contrast audit metrics across Desktop/Tablet/Mobile, and final frontend + backend test counts.

```bash
git add .docs/HANDOFF.md
git commit -m "docs: record Aura Tech minimalist UI redesign and WCAG/Chrome readability audit in HANDOFF.md"
```
