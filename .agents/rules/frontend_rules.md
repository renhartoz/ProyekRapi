---
trigger: glob
globs: ["frontend/**/*"]
---

# Frontend & UX Rules (Role 3)

These rules apply to the **ProyekRapi AI Frontend** (`frontend/`), built with Next.js (React), TypeScript, Tailwind CSS v4, and shadcn/ui.

---

## 1. TypeScript & API Types

- Enable `strict: true` in `tsconfig.json`. Never use `any`; narrow unknown boundary payloads explicitly.
- Define all API request/response interfaces in `src/types/` matching `guide.md` 1:1 (including `GenerateResponse`, `SecurityReport`, `BusinessSection`, `ExportRequest`, `ExportResponse`, `ApiError`, and union types `"AUTOMATE" | "AUGMENT" | "NEEDS_INPUT"` and `"GEMASTIK" | "NASA_SPACE_APPS" | "CLIENT_HANDOVER"`).
- Keep a typed mock payload in `src/lib/mockData.ts` matching `guide.md` so UI development is never blocked by backend progress.

---

## 2. Tailwind CSS v4 & shadcn/ui

- Use Tailwind CSS v4 CSS-first configuration: define theme tokens via `@theme` in `globals.css` with a single `@import "tailwindcss";` entry point. Do not use `tailwind.config.js` or legacy `@tailwind` directives.
- Do not hand-write custom CSS for layout or spacing already covered by Tailwind utilities.
- All base UI primitives (`Button`, `Input`, `Select`, `Card`, `Badge`, `Tabs`, `Textarea`, `Progress`, `Alert`) must come from **shadcn/ui** installed via CLI into `src/components/ui/`.
- Compose feature components on top of shadcn primitives instead of duplicating their internals.

---

## 3. Project Structure & Data Fetching

- Follow a feature-first layout:
  - `src/services/` — `http.ts` base client + `projects.ts` resource calls
  - `src/types/` — shared TypeScript interfaces
  - `src/features/<feature>/{components,hooks}` — domain UI (`workspace`, `generator`, `exporter`)
  - `src/components/ui/` — shadcn/ui primitives
  - `src/lib/` — pure helpers and mock data
- Use `multipart/form-data` for `POST /api/v1/projects/generate` and `application/json` for `POST /api/v1/projects/export`.
- Read the backend base URL from `NEXT_PUBLIC_API_BASE_URL` (defaulting to `http://localhost:8000/api/v1` in `.env.local`).
- Surface backend `{error_code, message}` errors cleanly via toast/alert components; never swallow errors silently.
- Use functional components and hooks only. One component per file with a matching file name.

---

## 4. Guardrails & Core UX Requirements

- **Processing Tracker:** Display clear step-by-step loading states (*Scanning Repo → Filtering Security → Transcribing Audio → Generating Docs*) during generation.
- **Security Report Badge:** Prominently display `security_report.blocked_sensitive_files` in the left panel of the workspace so users can verify `.env` and secret files were blocked.
- **Split-Screen Workspace (Augment Mode):**
  - Left panel: extracted context summary, security report, and `audio_transcript`.
  - Right panel: tabbed editor for **Technical (`README.md`)** and **Business (`Proposal`)**.
  - Render a green **"Terverifikasi Otomatis"** badge for `AUTOMATE` sections.
  - Render a yellow highlight border and display `review_note` for `AUGMENT` sections to guide human review.
- **Safe Rendering:** Never use `dangerouslySetInnerHTML` for Markdown previews; use a safe React Markdown component (`react-markdown`).

---

## 5. Testing & Quality

- Use `Vitest` (and React Testing Library where appropriate) for pure helpers, form validation, and guardrail badge logic.
- Run `prettier` and `oxlint` before committing; zero `console.log()` statements in committed files.