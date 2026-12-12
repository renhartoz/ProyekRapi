# Privacy, Retention, and Deletion (UU PDP)

This document describes the personal data ProyekRapi stores, why, how long it is kept, and how
deletion works.

## Data inventory

| Data | Where | Purpose | Retention |
| --- | --- | --- | --- |
| Clerk user ID, email, name | `users` | authentication and account identity | until account deletion |
| Repository URL, template, notes | `projects`, `jobs` | document generation | until user deletion |
| Generated README/sections | `project_sections`, `projects.readme_draft` | user-editable output | until user deletion |
| Repository chunks/embeddings | `document_chunks` | retrieval during a job | deleted at job completion; user deletion removes remaining rows |
| Uploaded audio | memory only | transcription | not persisted |
| PDF/Markdown exports | local `EXPORT_DIR` or R2 `exports/` | user download | `EXPORT_RETENTION_DAYS` (default 30) |
| Usage events (project/export counts) | `usage_events` | quotas and billing | until user deletion |
| Billing invoices/payment events | `billing_invoices`, `payment_events` | accounting, fraud prevention, tax | retained as required for financial records |
| Subscription metadata | `subscriptions` | entitlements | until user deletion |
| Application logs/Sentry | logging/Sentry | operations and security | per provider retention; no secrets or audio |

No card data or payment tokens are stored. Checkout is hosted by Xendit.

## Deletion

1. Clerk sends `user.deleted` to `POST /api/v1/webhooks/clerk`.
2. The backend verifies the Svix signature (`CLERK_WEBHOOK_SECRET`).
3. It deletes the user's projects, jobs, drafts, sections, chunks, usage events, and
   export records, then cancels and clears the subscription row (provider IDs removed).
4. It anonymizes the user row: email and name are cleared, `clerk_user_id` is replaced with
   `deleted_<random>`, and the plan is reset to Free.
5. It removes local and R2 export files for that user immediately.
6. Billing invoices and payment events remain linked to the anonymized user row for
   accounting. Payer email and invoice URLs are scrubbed; only amounts, statuses, currency,
   and provider IDs are retained.
7. The retention job (`scripts/cleanup_exports.py`) is a backstop for missed webhooks or
   other stale exports.

If a deletion request is missed (webhook failure), run the same anonymization manually for
the Clerk user ID. Do not delete the anonymized user row if billing records reference it.

## Operator commands

```bash
# Preview expired exports
cd backend && uv run python scripts/cleanup_exports.py --dry-run

# Delete expired exports (local and R2 when configured)
cd backend && uv run python scripts/cleanup_exports.py

# Verify a deletion removed projects/jobs and anonymized the user
psql "$DATABASE_DIRECT_URL" -c \
  "select clerk_user_id, email, name, plan from users where clerk_user_id like 'deleted_%';"
```

## User requests

- Access/correction: the user can view and edit projects and drafts in the app.
- Deletion: delete the Clerk account; the webhook performs the deletion above.
- Export: the user can download PDF/Markdown until retention removes them.
- Contact: replace this line with the production privacy contact before launch.

## Security notes

- Never log raw webhook payloads, Clerk JWTs, Xendit keys, or full database URLs.
- Sentry is configured with default PII scrubbing; keep `send_default_pii` disabled.
- Backups inherit the same access controls; restore only into controlled environments.
