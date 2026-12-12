import argparse
import asyncio
import sys
import uuid

from app.core.config import Settings
from app.services.xendit import XenditClient


async def _run(amount: int) -> int:
    settings = Settings()
    if not settings.xendit_secret_key:
        print("XENDIT_SECRET_KEY is required.", file=sys.stderr)
        return 2
    client = XenditClient(settings)
    invoice = await client.create_invoice(
        external_id=f"smoke_{uuid.uuid4().hex}",
        amount=amount,
        description="ProyekRapi billing smoke test",
        payer_email=None,
    )
    print(f"invoice_id={invoice.id}")
    print(f"status={invoice.status}")
    print(f"url={invoice.invoice_url}")
    print(f"expires_at={invoice.expires_at}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a Xendit sandbox invoice.")
    parser.add_argument("--amount", type=int, default=29000)
    args = parser.parse_args()
    return asyncio.run(_run(args.amount))


if __name__ == "__main__":
    raise SystemExit(main())
