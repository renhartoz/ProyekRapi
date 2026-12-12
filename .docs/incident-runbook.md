# Incident Runbook

## Severity

| Level | Example | Response |
| --- | --- | --- |
| SEV-1 | auth outage, data loss, cross-user exposure, billing double-charge | page owner immediately; freeze deploys |
| SEV-2 | generation failures, export outage, queue backlog > 15 min | respond within 30 min |
| SEV-3 | degraded latency, single-provider errors, cosmetic billing UI | next business day |

## First 15 minutes

1. Confirm scope: `/health`, `/health/vector`, Vercel logs, Sentry, Neon metrics, Inngest runs.
2. Decide: roll back, fail over, or mitigate.
3. Communicate status to affected users if SEV-1/2.
4. Preserve evidence: incident timestamp, request/job IDs, screenshots, relevant logs
   (redact secrets).
5. Do not rotate keys or restore databases until you know the cause, unless exposure is
   confirmed.

## Rollback

- Frontend/backend: redeploy the previous Vercel deployment.
- Database: migrations are additive; prefer forward fixes. Restore only for data loss.
- Xendit: disable checkout with `BILLING_ENABLED=false` and redeploy; entitlements keep
  working from existing rows.

## Database restore (Neon)

1. Identify the restore point (UTC) before the incident.
2. In Neon, create a branch from the PITR timestamp; do not overwrite production first.
3. Point a staging backend at the branch and run:
   `uv run pytest -q tests/test_migrations.py` and a read-only smoke.
4. Validate row counts for `users`, `projects`, `jobs`, `billing_invoices`.
5. Promote the branch or copy data with a reviewed script.

Run a restore drill quarterly and record the time to restore.

## Secrets rotation

- Clerk: rotate publishable/secret keys in Clerk and Vercel; redeploy.
- Xendit: generate a new secret key, update `XENDIT_SECRET_KEY`, revoke the old key.
- R2: rotate access keys, update backend env, verify signed downloads.
- Neon: rotate the database password, update pooled/direct URLs, restart.
- Upstash/Inngest/Groq: rotate tokens, update env, verify health and a test job.

Never paste secrets into tickets, chat, or logs.

## Failure playbooks

**Auth outage:** verify Clerk status and JWKS reachability; confirm issuer/JWKS/authorized
parties; roll back the last auth change. Never switch to `AUTH_MODE=dev` in production.

**Database outage:** check Neon status/connections; if the pooler is saturated, reduce
workers; fail closed with `503`, do not serve cached cross-user data.

**Queue backlog:** check Inngest run history and retries; confirm the worker can reach the
DB and GitHub; scale workers; failed jobs refund quota only on terminal failures.

**Export failure:** check WeasyPrint/Chromium and R2; `MERMAID_RENDER_ENABLED=false` forces
the code fallback; exports must never expose another user's files.

**Billing mismatch:** disable checkout, reconcile `billing_invoices` vs `payment_events`,
check webhook token and Xendit dashboard events, refund or grant manually, then re-enable.

## Alerting checklist

- Sentry: new issue, error-rate spike, p95 latency, release regression.
- Vercel: 5xx rate, function duration, deployment failure.
- Neon: storage > 80%, connection saturation, compute restarts.
- Inngest: failed runs, retry backlog, function timeout.
- Xendit: webhook delivery failures; daily invoice/payment reconciliation.
- Uptime: `/api/v1/health` and `/api/v1/health/vector` from an external monitor.

## Postmortem

Within 48 hours for SEV-1/2: timeline, root cause, user impact, detection gap, corrective
actions with owners and dates. Add a regression test for every code defect.
