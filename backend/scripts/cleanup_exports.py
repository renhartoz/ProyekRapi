import argparse
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.core.config import Settings


def cleanup_local(root: Path, cutoff: datetime, dry_run: bool) -> tuple[int, int]:
    resolved = root.resolve()
    if resolved == Path(resolved.anchor) or not root.exists():
        return 0, 0
    removed = 0
    freed = 0
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        try:
            modified = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
        except OSError:
            continue
        if modified >= cutoff:
            continue
        try:
            size = path.stat().st_size
            if not dry_run:
                path.unlink()
            removed += 1
            freed += size
        except OSError:
            continue
    return removed, freed


def cleanup_r2(settings: Settings, cutoff: datetime, dry_run: bool) -> tuple[int, int]:
    if not settings.r2_bucket:
        return 0, 0
    import boto3

    client = boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint or None,
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
    )
    removed = 0
    freed = 0
    paginator = client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=settings.r2_bucket, Prefix="exports/"):
        stale = []
        for item in page.get("Contents", []):
            modified = item.get("LastModified")
            key = item.get("Key")
            if not isinstance(modified, datetime) or not isinstance(key, str):
                continue
            if modified >= cutoff:
                continue
            stale.append({"Key": key})
            removed += 1
            freed += int(item.get("Size") or 0)
        if stale and not dry_run:
            for start in range(0, len(stale), 1000):
                response = client.delete_objects(
                    Bucket=settings.r2_bucket,
                    Delete={"Objects": stale[start : start + 1000]},
                )
                errors = response.get("Errors") or []
                if errors:
                    print(f"warning: {len(errors)} R2 objects failed to delete", file=sys.stderr)
    return removed, freed


def main() -> int:
    parser = argparse.ArgumentParser(description="Delete expired export artifacts.")
    parser.add_argument("--days", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    days = args.days if args.days is not None else settings.export_retention_days
    if days < 1:
        print("Retention must be at least one day.", file=sys.stderr)
        return 2
    cutoff = datetime.now(UTC) - timedelta(days=days)
    removed, freed = cleanup_local(Path(settings.export_dir), cutoff, args.dry_run)
    r2_removed, r2_freed = cleanup_r2(settings, cutoff, args.dry_run)
    mode = "dry-run" if args.dry_run else "deleted"
    print(f"local {mode}: {removed} files, {freed} bytes")
    print(f"r2 {mode}: {r2_removed} objects, {r2_freed} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
