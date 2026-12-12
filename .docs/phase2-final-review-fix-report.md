# Phase 2 Final Review Fix Report

## Status

Complete. All Phase 2 final-review gaps (I1–I6 and the minor items) are implemented in one commit on the current worktree.

## Fixes

### I1 — Resume after reload

- `backend/app/schemas/projects.py`: `ProjectSummary.job_id: UUID | None`.
- `backend/app/db/repositories.py`: `ProjectRepository.latest_job_ids()` returns the newest job per project in one query.
- `backend/app/api/routes/projects_async.py`: `GET /projects` and `GET /projects/{id}` populate `job_id`.
- `frontend/src/types.ts`, `projectApi.ts`, `projectCache.ts`, `projectHydration.ts`: carry `job_id`/`jobStatus` through summaries, cache, and history rows.
- `frontend/src/App.tsx`: opening a `QUEUED`/`RUNNING` history row polls `getJob` (reusing `pollJob`), shows the shared progress view, then loads `getProject`; `PROJECT_OPEN_FAILED_NOTICE` is reserved for genuine detail failures.
- `.docs/guide.md`: documents `job_id` and the resume flow.
- Tests: `serverHydration.test.tsx` refresh-during-generation case.

### I2 — Persist README drafts

- `backend/app/db/models.py` + `migrations/versions/0005_project_readme_draft.py`: `projects.readme_draft` (text) and `projects.readme_version` (int, default 0).
- `backend/app/db/repositories.py`: owner-scoped conditional `update_readme_draft()`.
- `backend/app/schemas/projects.py`: `readme_version` on detail, `UpdateReadmeDraftRequest`, `ReadmeDraftResponse`.
- `backend/app/api/routes/projects_async.py`: detail fallback to the generated README; `PATCH /projects/{id}/readme` with `409` on stale version.
- Frontend: `saveReadmeDraft()`, version-seeded debounced autosave, one conflict refresh that preserves editor text, and README version seeding from detail/cache.
- `.docs/guide.md`: README draft contract.
- Tests: API route persistence/conflict/fallback/owner scoping, API client, cache, and browser-level autosave plus conflict tests.

### I3 — Clarification regeneration

- API mode disables “Kirim klarifikasi & generate ulang”, shows an Indonesian async notice, and no longer calls `POST /projects/generate`.
- Mock/demo behavior is unchanged (demo notice, no backend call).
- `.docs/guide.md` and `.docs/HANDOFF.md` document the Phase 3 async follow-up.
- Tests: workspace unit test plus app-level test asserting no legacy call.

### I4 — Refund failed async jobs

- `backend/app/services/jobs.py`: terminal (`retryable=False`) failures delete exactly the `usage_event_id` stored in `job.payload`; the delete is idempotent and emits `job.refunded`. Retryable failures keep usage for the retry.
- `.docs/guide.md`: async terminal failures refund the project unit.
- Tests: terminal refund/idempotency and retryable-no-refund cases.

### I5 — Time budget (partial, documented)

- `JOB_MAX_SECONDS` (default 180) in `backend/app/core/config.py`.
- `run_job(..., max_seconds=, clock=)` checks elapsed time and raises `JobTimeoutError`; `_mark_failed` records `JOB_TIMEOUT` as non-retryable.
- Inline dispatcher passes the limit; Inngest `Timeouts(finish=job_max_seconds + 30)` is set.
- Full per-stage checkpoints remain Phase 3.
- Test: injected clock, no 180-second wait.

### I6 — pgvector recall

- `PostgresVectorStore.query` over-fetches `top_k * 8` (cap 200) before slicing to `top_k`.
- Tests: unit test asserting the over-fetch limit and slicing, plus a `TEST_DATABASE_URL`-gated case where 60 chunks from another job dominate the table and the requested job still returns hits.

### Minor items

- HANDOFF test counts updated.
- `vector_store=postgres` + `embedding_provider=chroma_onnx` fails fast in `build_vector_store`.
- `projectCache.putDetail` is awaited before the first workspace keystroke.
- Unknown job status/step coercion logs a warning in both job routes.
- PATCH of a missing section returns `404 NOT_FOUND` instead of `409`.
- `TRANSCRIBING` now precedes `FILTERING` in the step enum/UI, matching pipeline order.

## Verification

- Backend: `uv lock --check` clean; `uv run ruff check .` clean; `uv run ruff format --check .` clean (81 files); `uv run pytest` — **266 passed, 4 skipped** (live-Postgres gates).
- Frontend: `npm run typecheck` clean; `npm run format:check` clean; `npm run lint` 0 errors (pre-existing fast-refresh/static-component warnings only); `npm test` — **193/193 passing** across 17 files; `npm run build` clean.

## Concerns

- The pgvector dominance regression and its guaranteed recall behavior are only exercised when `TEST_DATABASE_URL` points at a real Postgres with pgvector; the local suite verifies the over-fetch/slicing logic with a fake session.
- The time budget is checked after the pipeline returns, not per stage; a single long stage can exceed the budget before the job is marked `JOB_TIMEOUT`. Full per-stage checkpoints are Phase 3.
- “Latest job” is ordered by `created_at` then `id`; jobs created within the same database timestamp may tie, in which case the ordering is arbitrary but still returns one valid job.
