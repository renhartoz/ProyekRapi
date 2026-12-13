# ProyekRapi AI — Production Deployment Runbook

This runbook covers the Phase 1 production foundation and the Phase 2 async job and
vector rollout: Clerk authentication, Neon Postgres + pgvector, Inngest async jobs,
per-user rate limits and quotas, private R2 exports, security headers, observability,
and CI.

Phase 3 adds deterministic repository facts, user-provided business metrics, required
table/Mermaid artifacts, client-side preview, and Mermaid rendering in PDF exports.

Phase 4 adds Xendit billing: server-owned plan catalog, invoice checkout, webhook
entitlements, an internal unlimited plan, and a flag-gated subscription flow.
Collaboration/invitations are still out of scope.

---

## 1. Provider setup

### 1.1 Clerk (authentication)

1. Create a Clerk application at https://dashboard.clerk.com.
2. Configure the production instance domain (e.g. `proyekrapi.clerk.accounts.dev`).
3. Copy the **Publishable Key** (`pk_live_...` or `pk_test_...`) for the frontend.
4. From **JWT Templates / API keys**, note the **Issuer** and the **Authorized Parties**
   (`azp`) values. The backend validates the Clerk JWT against the issuer, JWKS, and the
   `azp` claim, so `CLERK_AUTHORIZED_PARTIES` must contain the exact `azp` that Clerk
   stamps on session tokens.

Environment values:

| Variable | Project | Example value |
| ----- | ----- | ----- |
| `CLERK_ISSUER` | Backend | `https://proyekrapi.clerk.accounts.dev` |
| `CLERK_JWKS_URL` | Backend | `https://proyekrapi.clerk.accounts.dev/.well-known/jwks.json` |
| `CLERK_AUTHORIZED_PARTIES` | Backend | comma-separated frontend origins that appear as `azp` (e.g. `http://localhost:5173,https://app.example.com`) — not the publishable key |
| `VITE_CLERK_PUBLISHABLE_KEY` | Frontend | `pk_live_...` (or `pk_test_...`) |
| `VITE_AUTH_MODE` | Frontend | `clerk` |

`AUTH_MODE=clerk` on the backend is required in production; the backend fails fast if
`AUTH_MODE` is not `clerk` under `ENVIRONMENT=production`.

### 1.2 Neon Postgres (persistence)

1. Create a Neon project in region **Singapore (`ap-southeast-1`)**.
2. Create a database (e.g. `proyekrapi`).
3. Copy two connection strings:
   - **Pooled** connection string — used by the app at runtime (`DATABASE_URL`).
   - **Direct** (non-pooled) connection string — used for Alembic migrations
     (`DATABASE_DIRECT_URL`); the pooler does not support DDL the way migrations need.
4. Enable **Point-in-Time Restore / backups** (Neon automatic backups) and note the
   branch strategy (a `main` branch for prod, preview branches optional).

Environment values:

| Variable | Project | Notes |
| ----- | ----- | ----- |
| `DATABASE_URL` | Backend | Pooled, `postgresql+asyncpg://user:pass@host/db?ssl=require` (asyncpg uses `ssl`, not `sslmode`) |
| `DATABASE_DIRECT_URL` | Backend | Direct, non-pooled; `postgresql://user:pass@host/db?sslmode=require`; used by `alembic upgrade head` |

The runtime engine translates a legacy `sslmode` query parameter to asyncpg's `ssl`
parameter (`require`, `disable`, `prefer`, `verify-ca`, `verify-full`) and preserves all
other query parameters. Use `ssl=require` for new Neon configuration. Alembic uses
psycopg 3, which accepts `sslmode` directly.

**pgvector (Phase 2):** Alembic migration `0002_document_chunks` runs
`CREATE EXTENSION IF NOT EXISTS vector;` and creates `document_chunks.embedding` as
`vector(768)` with an HNSW cosine index. If the database role cannot create extensions,
run the `CREATE EXTENSION IF NOT EXISTS vector;` statement once as an owner before
`alembic upgrade head`.

Production requires `VECTOR_STORE=postgres` plus either
`EMBEDDING_PROVIDER=vercel_gateway` (recommended) or `EMBEDDING_PROVIDER=gemini`; the
backend fails fast at startup for `VECTOR_STORE=chroma` or
`EMBEDDING_PROVIDER=chroma_onnx` because ONNX embeddings are 384 dimensions and do not
fit the 768-dimensional column. The Qwen3-Embedding-8B route uses Vercel AI Gateway
(`alibaba/qwen3-embedding-8b`, 4096 dimensions, truncated and L2-normalized to the
existing 768-dimensional schema), authenticates with `AI_GATEWAY_API_KEY` or the Vercel
`VERCEL_OIDC_TOKEN`, and is covered by the AI Gateway free monthly credits. The free
Gateway tier is rate-limited (roughly 10 embedding requests per minute in our smoke
test); supporting 10 simultaneous generations requires purchased AI Gateway credits,
which unlock the higher paid-tier limits. In a 10-worker × 10-batch smoke test, the paid
tier completed 100/100 requests in about 15 seconds. Inngest then caps actual concurrent
jobs at `JOB_CONCURRENCY` (default 5, matching the current Inngest plan limit); additional
jobs queue and are processed in waves.
The vector store also validates every embedding length before insert and fails the job
with `INTERNAL_SERVER_ERROR` on a dimension mismatch. Chroma remains a development-only
fallback (`ENVIRONMENT=development`), never a production store. The
`GET /api/v1/health/vector` probe reports backend, dimension, chunk count, and latency
without exposing credentials.

### 1.3 Cloudflare R2 (private exports)

1. Create an R2 bucket (e.g. `proyekrapi-exports`).
2. Create an R2 API token with **Object Read & Write** scope on that bucket. Record:
   - **Account ID** (`R2_ACCOUNT_ID`)
   - **Access Key ID** (`R2_ACCESS_KEY_ID`)
   - **Secret Access Key** (`R2_SECRET_ACCESS_KEY`)
   - The **S3-compatible endpoint** (`R2_ENDPOINT`, e.g.
     `https://<account_id>.r2.cloudflarestorage.com`); the backend's `R2ObjectStorage`
     passes it to `boto3.client("s3", endpoint_url=...)` with `region_name="auto"`.
3. **CORS for signed GET:** exports are returned as presigned `GET` URLs that expire in
   **600 seconds** (`SIGNED_URL_EXPIRY_SECONDS = 600`). If the browser must fetch these
   URLs cross-origin, add a CORS policy on the bucket allowing `GET` from the frontend
   origin (e.g. `https://<frontend>.vercel.app`). Presigned URLs are authenticated by
   query string (`X-Amz-Signature`), so no `Authorization` header is needed, but the
   `GET` method must be in the bucket CORS `AllowedMethods`.

Environment values:

| Variable | Project | Notes |
| ----- | ----- | ----- |
| `R2_ACCOUNT_ID` | Backend | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | Backend | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | Backend | R2 API token secret |
| `R2_BUCKET` | Backend | e.g. `proyekrapi-exports` |
| `R2_ENDPOINT` | Backend | S3-compatible endpoint URL |
| `EXPORT_STORAGE` | Backend | `r2` (required in production) |

**Container override note:** `backend/Dockerfile` bakes in `EXPORT_STORAGE=vercel_blob`
for the legacy Vercel Blob migration path. Production **must** override
`EXPORT_STORAGE=r2` on the Vercel backend project, otherwise the app fails fast
(`production_config_problems` requires `r2`). `vercel_blob` is only for the temporary
migration window and is rejected in production.

### 1.4 Upstash Redis (rate limits)

1. Create an Upstash Redis database (REST API enabled).
2. Copy the REST URL and token.

Environment values:

| Variable | Project | Notes |
| ----- | ----- | ----- |
| `UPSTASH_REDIS_REST_URL` | Backend | REST URL; backend appends `/pipeline` |
| `UPSTASH_REDIS_REST_TOKEN` | Backend | REST token (Bearer) |
| `RATE_LIMIT_ENABLED` | Backend | `true` |

The `RateLimiter` issues an atomic `INCR`/`EXPIRE NX`/`PTTL` pipeline per
`rate:{user_id}:{bucket}` key. The live routes enforce a per-user `generate` bucket of
**10 requests per 60 seconds** and an `export` bucket of **20 requests per 60 seconds**.
After a successful generation/export, the route records a usage event for the user's
monthly plan quota (free: 3 projects / 10 exports; pro: configurable
`MONTHLY_PROJECT_LIMIT` / `MONTHLY_EXPORT_LIMIT`; project_pack: 1 project / 3 exports).
In production, a Redis failure raises `503 RATE_LIMITER_UNAVAILABLE` (limits are never
silently disabled); burst traffic past a bucket or an exhausted quota returns
`429 RATE_LIMIT_EXCEEDED`. Outside production, rate limiting is bypassed when
`RATE_LIMIT_ENABLED=false` or no Upstash URL/token is configured.

### 1.5 Sentry (observability, optional)

| Variable | Project | Notes |
| ----- | ----- | ----- |
| `SENTRY_DSN` | Backend | Optional; empty disables Sentry |
| `SENTRY_TRACES_SAMPLE_RATE` | Backend | Trace sample rate, default `0.1` |
| `VITE_SENTRY_DSN` | Frontend | Optional; empty disables Sentry |

When empty, neither backend nor frontend initializes Sentry. When set, backend request
spans for `/`, `/api/v1/health`, and `/api/v1/health/vector` are dropped, and
exceptions are redacted before they are reported (no tokens, API keys, audio, or
repository contents leak). `SENTRY_TRACES_SAMPLE_RATE` controls performance sampling
without changing the default error-reporting behavior.

### 1.6 Inngest (async jobs)

1. Create an Inngest app with id `proyekrapi` at https://app.inngest.com.
2. Copy the **Event Key** to `INNGEST_EVENT_KEY` and the **Signing Key** to
   `INNGEST_SIGNING_KEY`. Both are required in production; the backend fails fast when
   either is empty.
3. Register the serve URL `https://<backend>.vercel.app/api/inngest` (the Inngest Python
   SDK's default path, outside `/api/v1`). Inngest calls this endpoint for sync/register,
   invoke, and introspection.
4. The app emits `proyekrapi/job.requested` with `data: {"job_id": "<uuid>"}`. The
   `project-job-requested` function has `retries=3`; `JOB_STALE_SECONDS` controls how long
   a `RUNNING` job must be idle before a retry can reclaim it. Retries are idempotent:
   they re-read the job/project by id and never create another project or usage charge.

**InlineDispatcher (development/test only):** when `ENVIRONMENT` is not `production`,
`create_app` runs jobs in-process with `InlineDispatcher` instead of Inngest, so no
Inngest keys are needed locally. Both the inline dispatcher and the async project/vector
paths require `DATABASE_URL`; without it the async create and vector calls fail with a
safe `500 INTERNAL_SERVER_ERROR` and no job is persisted or dispatched. Production always
uses `InngestDispatcher`.

### 1.7 Xendit (billing)

See section 4.2 for the full setup. Billing is optional: leave `BILLING_ENABLED=false`
when you only need the internal plan or local development. With billing enabled,
production requires the secret key, webhook token, non-localhost redirect URLs, and
positive prices (fail-fast at startup).

---

## 2. Vercel projects

### 2.1 Backend (Container)

- Import the GitHub repository, set **Root Directory** to `backend`.
- `backend/vercel.json` sets `"framework": "container"`; the `backend/Dockerfile`
  (Python 3.12-slim + `uv:0.7`) installs WeasyPrint native libraries and fonts and
  runs `uvicorn app.main:app` on `$PORT`.
- Configure the Phase 1 environment variables from the matrix below. In particular,
  override the Dockerfile defaults for production:
  - `EXPORT_STORAGE=r2` (production-required; the Dockerfile bakes in `vercel_blob`)
  - `VECTOR_STORE=postgres` + `EMBEDDING_PROVIDER=vercel_gateway` +
    `AI_GATEWAY_API_KEY` (or enable Vercel OIDC). The Dockerfile bakes in
    `vercel_gateway`; `GEMINI_API_KEY` is only needed for the Gemini fallback.
  - `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY` (production-required)
- `CORS_ORIGINS` must list the production frontend origin
  (`https://<frontend>.vercel.app`); it is production-required and must not be empty or
  `http://localhost:3000`. `CORS_ORIGIN_REGEX` optionally allows preview origins, e.g.
  `^https://<frontend>-[a-z0-9-]+\.vercel\.app$`.
- `MAX_AUDIO_BYTES=4194304` (4 MiB) for the Vercel Hobby request-body limit; use
  `26214400` (25 MiB) only on a plan that allows it.

### 2.2 Frontend (SPA)

- Import the same repository as a second Vercel project, set **Root Directory** to
  `frontend`, and set **Framework Preset** to **Vite**.
- `frontend/vercel.json` provides the SPA fallback rewrite and security headers,
  including the `Content-Security-Policy` that allows Google Fonts, Clerk, and the API
  origin.

### 2.3 CSP `connect-src` placeholder replacement

`frontend/vercel.json` ships a CSP `connect-src` containing the placeholder
`https://<API_ORIGIN>`. **Before (or immediately after) deploying, replace**
`https://<API_ORIGIN>` **with the real backend origin** (the origin part of
`VITE_API_BASE_URL`, e.g. `https://proyekrapi-backend.vercel.app`). Without this,
cross-origin `fetch` calls to the backend are blocked by CSP.

The backend also sends its own `Content-Security-Policy` header via
`SecurityHeadersMiddleware`; in production its `connect-src` includes `'self'`,
`https://*.clerk.accounts.dev`, and `https://api.clerk.com`.

---

## 3. Environment variable matrix (Phase 1)

### Backend

| Variable | Required in prod | Default | Notes |
| ----- | ----- | ----- | ----- |
| `ENVIRONMENT` | `production` | `development` | `test` or `production` |
| `AUTH_MODE` | `clerk` | `dev` | `dev` bypasses Clerk locally |
| `DATABASE_URL` | yes | `""` | Neon pooled asyncpg URL with `?ssl=require` |
| `DATABASE_DIRECT_URL` | yes (migrations) | `""` | Neon direct URL (psycopg 3, `?sslmode=require`) |
| `CLERK_ISSUER` | yes | `""` | Clerk issuer |
| `CLERK_JWKS_URL` | yes | `""` | Clerk JWKS endpoint |
| `CLERK_AUTHORIZED_PARTIES` | yes | `""` | comma-separated `azp` |
| `UPSTASH_REDIS_REST_URL` | yes | `""` | Upstash REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | yes | `""` | Upstash REST token |
| `INNGEST_EVENT_KEY` | yes | `""` | Inngest event key for `proyekrapi/job.requested` |
| `INNGEST_SIGNING_KEY` | yes | `""` | Inngest serve signing key |
| `JOB_STALE_SECONDS` | no | `300` | reclaim RUNNING jobs older than this |
| `JOB_CONCURRENCY` | no | `5` | Inngest function concurrency; must not exceed the Inngest plan limit |
| `RATE_LIMIT_ENABLED` | yes | `true` | disable only outside prod |
| `MONTHLY_PROJECT_LIMIT` | no | `20` | `pro` plan project quota |
| `MONTHLY_EXPORT_LIMIT` | no | `100` | `pro` plan export quota |
| `R2_ACCOUNT_ID` | yes | `""` | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | yes | `""` | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | yes | `""` | R2 API token secret |
| `R2_BUCKET` | yes | `""` | bucket name |
| `R2_ENDPOINT` | yes | `""` | S3-compatible endpoint |
| `EXPORT_STORAGE` | `r2` | `local` | `r2` required in prod |
| `SENTRY_DSN` | no | `""` | optional |
| `SENTRY_TRACES_SAMPLE_RATE` | no | `0.1` | Sentry performance sample rate |
| `GROQ_API_KEY` | yes | `""` | GroqCloud key |
| `GITHUB_TOKEN` | no | `""` | PAT for private repos / rate limits |
| `EMBEDDING_PROVIDER` | yes (`vercel_gateway`) | `chroma_onnx` | production requires `vercel_gateway` or `gemini`; ONNX is 384-dim |
| `AI_GATEWAY_API_KEY` | yes unless OIDC | `""` | Vercel AI Gateway API key; `VERCEL_OIDC_TOKEN` also works |
| `AI_GATEWAY_BASE_URL` | no | `https://ai-gateway.vercel.sh/v1` | OpenAI-compatible gateway endpoint |
| `QWEN_EMBEDDING_MODEL` | no | `alibaba/qwen3-embedding-8b` | AI Gateway embedding model |
| `GEMINI_API_KEY` | gemini fallback | `""` | required only when `EMBEDDING_PROVIDER=gemini` |
| `GEMINI_EMBEDDING_MODEL` | no | `gemini-embedding-001` | Gemini fallback model |
| `GROQ_SYNTHESIS_MODEL` | no | `qwen/qwen3.8-27b` | |
| `GROQ_SYNTHESIS_FALLBACK_MODEL` | no | `openai/gpt-oss-120b` | |
| `GROQ_GUARDRAIL_MODEL` | no | `openai/gpt-oss-20b` | |
| `GROQ_STT_MODEL` | no | `whisper-large-v3-turbo` | |
| `BASE_URL` | no | `http://localhost:8000` | backend public URL |
| `CORS_ORIGINS` | yes | `http://localhost:3000` | production must list a non-localhost origin; empty or `http://localhost:3000` fails fast |
| `CORS_ORIGIN_REGEX` | no | `""` | optional preview regex |
| `EXPORT_DIR` | no | `data/exports` | local-storage root only |
| `BLOB_READ_WRITE_TOKEN` | no | `""` | Vercel Blob migration path |
| `BLOB_STORE_ID` | no | `""` | Vercel Blob OIDC path |
| `CHROMA_MODE` | no | `persistent` | `ephemeral` on containers |
| `CHROMA_DIR` | no | `data/chroma` | local persistence path |
| `VECTOR_STORE` | yes (postgres) | `postgres` | production requires `postgres`; `chroma` is development-only |
| `MAX_AUDIO_BYTES` | no | `26214400` | `4194304` (4 MiB) on Vercel Hobby |

### Frontend

| Variable | Required in prod | Default | Notes |
| ----- | ----- | ----- | ----- |
| `VITE_API_MODE` | `api` | `api` | `api` or `mock` |
| `VITE_AUTH_MODE` | `clerk` | `dev` | `clerk` or `dev` |
| `VITE_API_BASE_URL` | yes | `http://localhost:8000/api/v1` | backend origin + `/api/v1` |
| `VITE_CLERK_PUBLISHABLE_KEY` | yes | `""` | Clerk publishable key |
| `VITE_MAX_AUDIO_MB` | no | `25` | `4` on Vercel Hobby |
| `VITE_SENTRY_DSN` | no | `""` | optional |

---

## 4. Migrations, health checks, rollback

### 4.1 Run migrations

Run from `backend/` with the **direct** URL (the migration environment reads the process
environment, not `.env`, and prefers `DATABASE_DIRECT_URL` over `DATABASE_URL`, switching
the asyncpg scheme to the psycopg 3 sync driver):

```bash
cd backend
DATABASE_DIRECT_URL='postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/db?sslmode=require' \
  uv run alembic upgrade head
```

If `DATABASE_DIRECT_URL` is unset, `DATABASE_URL` is used (also synced). In the Vercel
container, set `DATABASE_DIRECT_URL` and run the same command during the build/start step,
or run it once locally/CI against the production Neon database.

### 4.2 Health checks

- `GET /` -> `200 {"service":"proyekrapi-api","status":"ok"}`
- `GET /api/v1/health` -> `200` with `checks.config` (`ok`/`missing`),
  `checks.database` (`configured`/`not_configured`), `checks.storage`
  (`configured`/`local`), `checks.auth` (`clerk`/`dev`). `status` is `ok` when all
  required config is present, otherwise `degraded`.

### 4.3 Rollback

- **Application:** redeploy the previous commit from the Vercel dashboard
  (Deployments -> previous deployment -> Promote/Redeploy).
- **Database:** `uv run alembic downgrade -1` (one revision) or
  `uv run alembic downgrade <revision>`; restore a Neon point-in-time snapshot for
  catastrophic rollback.
- **Storage:** R2 objects are immutable; delete specific keys
  (`exports/{user_id}/{filename}`) rather than rolling back.

### 4.4 Log locations

- **Backend request logs:** structured JSON (`event=request`, `request_id`, `method`,
  `path`, `status`, `duration_ms`) to stdout — visible in Vercel Runtime Logs. Secrets,
  tokens, audio, and repository contents are redacted.
- **Errors:** unhandled exceptions are redacted and logged, then reported to Sentry if
  `SENTRY_DSN` is set.
- **Neon:** Query logs and point-in-time restore in the Neon dashboard.
- **Cloudflare R2:** request/object logs in the R2 dashboard.
- **Upstash:** Redis command/throughput logs in the Upstash dashboard.
- **Inngest:** function runs, retries, and event payloads in the Inngest dashboard.

### 4.5 Async smoke test (create -> poll -> complete -> export)

Run against a running backend after migrations. The script creates a real project and
consumes one project quota, so use a dedicated smoke user in production.

```bash
cd backend
PROYEKRAPI_SMOKE_TOKEN='<Clerk JWT>' \
  uv run python scripts/async_smoke_test.py \
    --base-url https://<backend>.vercel.app \
    --repo-url https://github.com/octocat/Hello-World \
    --template GEMASTIK \
    --timeout 300
```

Use `--token '<Clerk JWT>'` instead of the environment variable if preferred. In
`AUTH_MODE=dev`, omit both: the script sends the literal dev token, which the dev
authenticator ignores. Never paste a real Clerk JWT into logs or issue trackers; the
script never prints the token.

By default each run sends a fresh random `Idempotency-Key` (`async-smoke-<uuid>`).
Pass `--idempotency-key <stable-value>` and reuse that value when retrying, otherwise a
rerun creates a second project and consumes another quota unit. A replay returns `202`
with the existing job's current status, which may be `QUEUED`, `RUNNING`, `COMPLETED`,
or `FAILED`; the script then polls or exits according to that status. The key is logged
so operators can reuse it.

`backend/scripts/smoke_test.py` remains available for the legacy synchronous
`POST /api/v1/projects/generate` path; use `backend/scripts/async_smoke_test.py` for the
Phase 2 async path.

Expected sequence and statuses:

1. `POST /api/v1/projects` -> `202 Accepted` with `status: QUEUED` on a first run,
   `job_id`, and `project_id`. On an idempotent replay the body carries the existing
   job's status, which can already be `RUNNING`, `COMPLETED`, or `FAILED`.
2. `GET /api/v1/jobs/{job_id}` polled with bounded exponential backoff (1s initial, 1.5x
   factor, 10s cap) until the `--timeout` deadline. Progress moves through `QUEUED` and
   `RUNNING` step transitions (`SCANNING` -> `FILTERING` -> `EMBEDDING` -> `RETRIEVING` ->
   `GENERATING_README` -> `GENERATING_SECTIONS` -> `VERIFYING` -> `PERSISTING`) and ends
   at `status: COMPLETED`, `step: COMPLETED`, `progress: 100`,
   `result_available: true`.
3. `POST /api/v1/projects/{project_id}/exports` -> `200 OK` with `download_urls.pdf_url`
   and `download_urls.readme_url`. Logs show the URLs with signing query values
   (`X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`) redacted.
4. Exit code `0`. A `FAILED` job, a terminal status other than `COMPLETED`, a polling
   timeout, a non-202 create, a non-200 export, or a completed job without a result
   exits `1` and logs the safe `{error_code, message}` envelope.

Local equivalent (start the backend first with `DATABASE_URL` set so the
`InlineDispatcher` can run the job):

```bash
cd backend
uv run python scripts/async_smoke_test.py \
  --base-url http://localhost:8000 \
  --repo-url https://github.com/octocat/Hello-World \
  --timeout 120
```

Production-specific prerequisites for this path: `EXPORT_STORAGE=r2` (exports return
presigned R2 URLs; `local`/`vercel_blob` are rejected at startup) and `CORS_ORIGINS`
listing the real frontend origin. The export endpoint consumes one monthly export quota
and is rate limited (20 requests/60s per user).

---

### 4.1 Document intelligence (Phase 3)

Apply migrations `0006_project_facts` and `0007_project_business_metrics`:

```bash
cd backend
DATABASE_DIRECT_URL="postgresql://..." uv run alembic upgrade head
```

The backend image now installs Node.js, Chromium, and `@mermaid-js/mermaid-cli`, so the
image grows substantially (roughly 0.5–1 GB) and PDF rendering needs more memory than
before. Keep at least 1 GB of headroom per worker; Chromium is launched with
`--no-sandbox` because Chromium's sandbox is unavailable inside this container; the
renderer only receives generated Mermaid source.

| Variable | Default | Purpose |
| ----- | ----- | ----- |
| `MERMAID_RENDER_ENABLED` | `true` | Set `false` to skip Mermaid rendering and always use the code-block fallback. |
| `MERMAID_CLI_PATH` | `mmdc` | Path to the Mermaid CLI binary. |
| `MERMAID_RENDER_TIMEOUT_SECONDS` | `20` | Per-diagram render timeout; a timeout falls back without failing the export. |

Rendering is best-effort: missing `mmdc`, a Chromium crash, or a malformed diagram
leaves the escaped Mermaid source plus a language-appropriate note in the PDF. Exports
never fail solely because a diagram could not be rendered. Rendered PNGs are cached by
source hash in the system temp directory, so ephemeral filesystems simply re-render.

Verify in staging:

1. Generate a GEMASTIK or CLIENT_HANDOVER project with the async API and confirm the
   workspace preview shows a table and a Mermaid diagram.
2. Export the project and confirm the PDF contains the diagram image (not raw Mermaid
   text) and a table.
3. Temporarily set `MERMAID_RENDER_ENABLED=false`, export again, and confirm the PDF
   still succeeds with a readable code block and note.
4. Check `GET /api/v1/health` and `GET /api/v1/health/vector` after the migration; the
   new columns do not change their contract.

### 4.2 Xendit billing (Phase 4)

1. Create a Xendit account, start in **test mode**, and generate a secret API key with
   invoice write access.
2. Copy the **Webhook verification token** from Settings → Developers → Callbacks.
3. Register the invoice webhook URL: `https://<backend>/api/v1/webhooks/xendit`.
4. Set backend env:

| Variable | Example |
| ----- | ----- |
| `BILLING_ENABLED` | `true` |
| `XENDIT_SECRET_KEY` | `xnd_development_...` |
| `XENDIT_WEBHOOK_TOKEN` | callback token |
| `XENDIT_INVOICE_DURATION_SECONDS` | `604800` |
| `XENDIT_PRO_PRICE_IDR` | `99000` |
| `XENDIT_PROJECT_PACK_PRICE_IDR` | `29000` |
| `XENDIT_SUCCESS_REDIRECT_URL` | `https://app.example.com/plans` |
| `XENDIT_FAILURE_REDIRECT_URL` | `https://app.example.com/plans` |
| `XENDIT_SUBSCRIPTIONS_ENABLED` | `false` until the session flow is verified |
| `INTERNAL_CLERK_USER_IDS` / `INTERNAL_EMAILS` | your Clerk ID/email for unlimited access |

5. Apply migration `0008_billing`, then verify:
   - `GET /api/v1/billing/plans` returns the catalog with server prices and internal hidden.
   - `POST /api/v1/billing/checkout` with `Idempotency-Key` returns an invoice URL.
   - Paying a sandbox invoice sends a webhook and upgrades the user exactly once.
   - Replaying the webhook returns `duplicate` and does not extend the period again.
   - `GET /api/v1/billing/status` shows the active plan, period end, and invoice history.
6. Run the smoke script with sandbox keys:
   `cd backend && uv run python scripts/billing_smoke.py --amount 29000`.

Production fail-fast: with `BILLING_ENABLED=true`, missing Xendit key/token, localhost
redirect URLs, or non-positive prices prevent startup. Keep `XENDIT_SUBSCRIPTIONS_ENABLED=false`
until a sandbox subscription completes and its cycle webhooks are observed.

### 4.3 Backups, alerts, retention, and incident readiness

**Backups**

- Enable Neon **Point-in-Time Restore** and keep the production branch protected. Create a
  separate Neon branch per environment; never run production on the Development branch.
- Enable R2 object versioning (or a lifecycle rule that expires `exports/` after
  `EXPORT_RETENTION_DAYS`). R2 exports are private and time-limited by signed URLs.
- Run a quarterly restore drill: branch from PITR → point staging at it → run
  `tests/test_migrations.py` and a read-only smoke → record restore time.

**Alerts**

- Sentry: new issue, error-rate spike, p95 latency, release regression.
- Vercel: 5xx rate, function duration, deployment failure.
- Neon: storage > 80%, connection saturation, compute restarts.
- Inngest: failed runs, retry backlog, function timeouts.
- Xendit: webhook delivery failures; daily invoice/payment reconciliation.
- Uptime monitor: `/api/v1/health` and `/api/v1/health/vector` from outside the platform.

**Retention**

- `EXPORT_RETENTION_DAYS` defaults to 30. Schedule:
  `cd backend && uv run python scripts/cleanup_exports.py`
  (add `--dry-run` first). It removes local files and R2 objects under `exports/`.
- Uploaded audio is never persisted. Deleting a Clerk account triggers the
  `user.deleted` webhook, which deletes projects/jobs/usage and anonymizes the user.
- See `.docs/privacy-retention.md` for the data inventory and deletion procedure.

**Incident response**

Follow `.docs/incident-runbook.md`: severity, first 15 minutes, rollback, Neon restore,
secret rotation, failure playbooks, postmortem.

**Smoke**

```bash
cd backend
uv run python scripts/production_smoke.py --base-url https://<api-host>
uv run python scripts/load_smoke.py --base-url https://<api-host> --requests 200 --concurrency 20
```

## 5. Post-deploy smoke checklist

Run against the live production URLs after deployment.

1. **Root & health return 200**
   - `GET https://<backend>.vercel.app/` -> `200` `{"service":"proyekrapi-api","status":"ok"}`
   - `GET https://<backend>.vercel.app/api/v1/health` -> `200`, `checks.config == "ok"`,
     `checks.auth == "clerk"`, `checks.storage == "configured"`.
   - `GET https://<frontend>.vercel.app/` -> `200` (SPA HTML).
2. **Missing token in Clerk mode returns 401**
   - `GET https://<backend>.vercel.app/api/v1/me` with **no** `Authorization` header ->
     `401` `{"error_code":"UNAUTHORIZED",...}`.
   - A forged/expired/wrong-issuer token must also return `401` (never reach a handler).
3. **Cross-user download returns 404**
   - Download an artifact as user A, then request the same filename as user B ->
     `404 NOT_FOUND`. Downloads are scoped to the authenticated user's directory, so a
     foreign file simply does not exist for user B (this also avoids leaking existence).
4. **429 burst and quota behavior**
   - `429` requires production Upstash Redis to be configured and reachable; in
     dev/test with `RATE_LIMIT_ENABLED=false`, no Upstash URL/token, or no database the
     limiter is bypassed.
   - Exceed the per-user `generate` bucket (10 requests/60s) or `export` bucket
     (20 requests/60s) -> `429 {"error_code":"RATE_LIMIT_EXCEEDED",...}`.
   - Exhaust the authenticated user's plan quota (free: 3 projects / 10 exports) and
     call the route again -> `429 RATE_LIMIT_EXCEEDED` before generation/export runs.
   - With `RATE_LIMIT_ENABLED=true` in production, a Redis outage must return `503
     RATE_LIMITER_UNAVAILABLE`, never silently allow.
5. **Signed R2 URL expires**
   - After export, confirm `download_urls.pdf_url` / `readme_url` are presigned R2 URLs
     (`X-Amz-Signature` in the query string) and expire after 600 seconds; re-fetching
     after expiry returns an access-denied response.
6. **CSP allows Google Fonts and the API origin; no console errors**
   - Confirm the production CSP `connect-src` includes the real backend origin (the
     `https://<API_ORIGIN>` placeholder has been replaced), and `style-src`/`font-src`
     allow `https://fonts.googleapis.com` / `https://fonts.gstatic.com`.
   - Open the browser console: **no** CSP violation errors and **no** other console
     errors; fonts and Clerk UI load.
7. **`check_env.py` exit codes**
   - `ENVIRONMENT=production` with all required keys -> exit `0` and
     `Production configuration is valid.`
   - `ENVIRONMENT=production` with a missing required key -> exit `1` and the missing
     key listed.
   - `ENVIRONMENT` not `production` -> exit `0` and
     `ENVIRONMENT is not production; nothing to validate.`
8. **Async create -> poll -> export succeeds**
   - Run `backend/scripts/async_smoke_test.py` as described in section 4.5 -> exit `0`,
     `202` create, `COMPLETED` at `progress: 100` with `result_available: true`, and a
     `200` export with PDF/README URLs.
   - `GET /api/v1/health/vector` -> `200`, `backend == "postgres"`, `dimension == 768`.
     Job-scoped chunks are deleted when a job completes successfully (vector cleanup), so
     the smoke project is not expected to raise the chunk count permanently.
   - Inngest shows one `proyekrapi/job.requested` run for the smoke job, and a forced
     retry does not create a second project.

The backend fails fast on boot if any required production key is missing
(`create_app` -> `validate_required`), so a misconfigured deploy will not start.
