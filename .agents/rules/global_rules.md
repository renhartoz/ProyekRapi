---
trigger: always_on
---

# Global Rules

These rules apply to **every file** in ProyekRapi AI, both backend and frontend. Domain requirements live in `spec.md` and API contracts live in `guide.md`. This file governs code style, architecture alignment, security, Git workflow, and quality gates, taking precedence whenever conventions conflict.

**Stack:** Python 3.12 (`uv`) + FastAPI + FastMCP + ChromaDB (local ONNX) + GroqCloud + WeasyPrint · Next.js (React) + TypeScript + shadcn/ui + Tailwind CSS v4

---

## 1. Code Style

- **Never write comments** in hand-written application code. Code must be self-explanatory through clear naming, small functions, and obvious structure.
- Tool directives with no prose are allowed with the narrowest scope: `# noqa`, `# type: ignore`, `// @ts-expect-error`, `// oxlint-disable-next-line`, `// @vitest-environment`.
- Generated files (shadcn/ui output, lockfiles) are never edited just to remove comments.
- Config and infra files (`Dockerfile`, `docker-compose.yml`, `Makefile`, `.env.example`, YAML) may carry short comments.
- Never leave commented-out code. Delete dead code instead of disabling it.
- Use descriptive, intention-revealing names for variables, functions, classes, and files. If a name needs a comment to make sense, rename it instead.
- Keep functions, routes, and components short and single-purpose. Extract helpers instead of writing long branching logic inline.
- Format Python with `ruff` only: linting, import sorting (`I` rules), and formatting (`ruff format`).
- Format JS/TS with `prettier` and `oxlint` in type-aware mode (`typeAware: true`).
- No `print()` or `console.log()` left in committed code. Use Python's `logging` module on the backend if runtime visibility is needed.

---

## 2. API Contract & Cross-Team Alignment

- `guide.md` is the single source of truth for all HTTP endpoints, payloads, and status codes. Never change a field name or response shape without updating `guide.md` first.
- All autonomy modes must remain strictly uppercase across backend and frontend: `AUTOMATE` (> 90%), `AUGMENT` (70%–90%), and `NEEDS_INPUT` (< 70%).
- All template identifiers must remain strictly uppercase: `GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER`.
- All error responses across every endpoint must conform to the uniform JSON shape: `{"error_code": "...", "message": "..."}`.

---

## 3. Shared Security Principles

- Never commit secrets, API keys (`GROQ_API_KEY`, `GITHUB_TOKEN`), private repository contents, or real user audio files. `.env` must stay git-ignored.
- No secret may have a hardcoded fallback value; startup must fail immediately if a required environment variable is missing.
- Sensitive repository files (`.env`, `.gitignore` entries, `*.pem`, `*.key`, credentials) must never be indexed in ChromaDB, logged, or sent to any external LLM API.
- Never render raw HTML or unsanitized user/LLM output with `dangerouslySetInnerHTML`.

---

## 4. Git & Documentation

- Commit incrementally as you build; avoid squashed commits for the entire project.
- Use Conventional Commits: `<type>[optional scope]: <description>`. Messages must describe what changed, not `"wip"`, `"fix"`, or `"update"`.
- Write documentation only when requested or required by `spec.md` (`README.md`, `.docs/HANDOFF.md`).
- Before ending a session, update `.docs/HANDOFF.md` under your own agent/role section (achievements, current progress, blockers, next steps). Never rewrite another agent's section, and never include secrets or personal data.

---

## 5. Quality Gates

- Tests are required for every core service function and pure helper (`pytest` on the backend, `Vitest` on the frontend).
- Lockfiles (`uv.lock`, `package-lock.json` / `pnpm-lock.yaml`) must be committed and dependencies pinned.
- Never merge code that fails `ruff`, `prettier`, `oxlint`, or unit tests.