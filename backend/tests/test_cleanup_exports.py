import os
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from scripts.cleanup_exports import cleanup_local


def _write(path: Path, age_days: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("export", encoding="utf-8")
    stamp = time.time() - age_days * 86400
    os.utime(path, (stamp, stamp))


def test_cleanup_local_removes_only_expired_files(tmp_path: Path) -> None:
    _write(tmp_path / "user_a" / "old.pdf", 40)
    _write(tmp_path / "user_b" / "new.pdf", 2)
    cutoff = datetime.now(UTC) - timedelta(days=30)

    removed, freed = cleanup_local(tmp_path, cutoff, dry_run=False)

    assert removed == 1
    assert freed == len("export")
    assert not (tmp_path / "user_a" / "old.pdf").exists()
    assert (tmp_path / "user_b" / "new.pdf").exists()


def test_cleanup_local_dry_run_keeps_files(tmp_path: Path) -> None:
    _write(tmp_path / "old.pdf", 40)
    cutoff = datetime.now(UTC) - timedelta(days=30)

    removed, freed = cleanup_local(tmp_path, cutoff, dry_run=True)

    assert removed == 1
    assert freed == len("export")
    assert (tmp_path / "old.pdf").exists()


def test_cleanup_local_missing_directory_is_safe(tmp_path: Path) -> None:
    removed, freed = cleanup_local(tmp_path / "missing", datetime.now(UTC), dry_run=False)

    assert (removed, freed) == (0, 0)
