import argparse
import sys

import httpx


def _check(name: str, ok: bool, detail: str) -> bool:
    print(f"{'PASS' if ok else 'FAIL'} {name}: {detail}")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only production smoke checks.")
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--token", default="")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {args.token}"} if args.token else {}
    ok = True
    with httpx.Client(timeout=20.0) as client:
        try:
            health = client.get(f"{base}/api/v1/health")
            body = health.json()
            ok &= _check(
                "health",
                health.status_code == 200 and body.get("status") in {"ok", "degraded"},
                f"status={health.status_code} body={body.get('status')}",
            )
        except Exception as exc:
            ok &= _check("health", False, type(exc).__name__)

        try:
            vector = client.get(f"{base}/api/v1/health/vector")
            body = vector.json()
            ok &= _check(
                "vector",
                vector.status_code == 200
                and body.get("backend") == "postgres"
                and body.get("dimension") == 768,
                (
                    f"status={vector.status_code} "
                    f"backend={body.get('backend')} "
                    f"dimension={body.get('dimension')}"
                ),
            )
        except Exception as exc:
            ok &= _check("vector", False, type(exc).__name__)

        if args.token:
            try:
                plans = client.get(f"{base}/api/v1/billing/plans", headers=headers)
                body = plans.json()
                ok &= _check(
                    "billing_plans",
                    plans.status_code == 200 and isinstance(body.get("items"), list),
                    f"status={plans.status_code} items={len(body.get('items', []))}",
                )
            except Exception as exc:
                ok &= _check("billing_plans", False, type(exc).__name__)
        else:
            print("SKIP billing_plans: no token supplied")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
