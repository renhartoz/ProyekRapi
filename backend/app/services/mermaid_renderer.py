import hashlib
import json
import logging
import shutil
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4

logger = logging.getLogger(__name__)

_PUPPETEER_ARGS = ["--no-sandbox", "--disable-setuid-sandbox"]


class MermaidRenderer:
    def __init__(
        self,
        cli_path: str = "mmdc",
        timeout_seconds: float = 20.0,
        cache_dir: Path | None = None,
        enabled: bool = True,
    ) -> None:
        self._cli_path = cli_path
        self._timeout_seconds = timeout_seconds
        self._cache_dir = cache_dir or Path(tempfile.gettempdir()) / "proyekrapi-mermaid"
        self._enabled = enabled

    def available(self) -> bool:
        return self._enabled and shutil.which(self._cli_path) is not None

    def render(self, source: str) -> bytes | None:
        if not source.strip() or not self.available():
            return None
        digest = hashlib.sha256(source.encode("utf-8")).hexdigest()
        cache_path = self._cache_dir / f"{digest}.png"
        cached = self._read_cache(cache_path)
        if cached is not None:
            return cached
        return self._render_uncached(source, cache_path)

    def _read_cache(self, cache_path: Path) -> bytes | None:
        try:
            if cache_path.is_file() and cache_path.stat().st_size > 0:
                return cache_path.read_bytes()
        except OSError:
            logger.warning("Failed to read Mermaid cache file", exc_info=True)
        return None

    def _render_uncached(self, source: str, cache_path: Path) -> bytes | None:
        work_dir = self._cache_dir / f".work-{uuid4().hex}"
        try:
            work_dir.mkdir(parents=True, exist_ok=True)
            input_path = work_dir / "diagram.mmd"
            output_path = work_dir / "diagram.png"
            config_path = work_dir / "puppeteer.json"
            input_path.write_text(source, encoding="utf-8")
            config_path.write_text(json.dumps({"args": _PUPPETEER_ARGS}), encoding="utf-8")
            result = subprocess.run(
                [
                    self._cli_path,
                    "-i",
                    str(input_path),
                    "-o",
                    str(output_path),
                    "-b",
                    "transparent",
                    "-w",
                    "1400",
                    "-p",
                    str(config_path),
                ],
                capture_output=True,
                timeout=self._timeout_seconds,
                check=False,
            )
            if result.returncode != 0 or not output_path.is_file():
                logger.warning("Mermaid render failed with exit code %s", result.returncode)
                return None
            payload = output_path.read_bytes()
            if not payload:
                return None
            self._write_cache(cache_path, payload)
            return payload
        except (OSError, subprocess.SubprocessError):
            logger.warning("Mermaid renderer could not complete", exc_info=True)
            return None
        finally:
            shutil.rmtree(work_dir, ignore_errors=True)

    def _write_cache(self, cache_path: Path, payload: bytes) -> None:
        try:
            self._cache_dir.mkdir(parents=True, exist_ok=True)
            temp_path = self._cache_dir / f".{cache_path.stem}.{uuid4().hex}.tmp"
            temp_path.write_bytes(payload)
            temp_path.replace(cache_path)
        except OSError:
            logger.warning("Failed to write Mermaid cache file", exc_info=True)
