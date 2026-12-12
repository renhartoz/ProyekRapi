import hashlib
import json
import logging
import os
import shutil
import signal
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4

logger = logging.getLogger(__name__)

_PUPPETEER_ARGS = ["--no-sandbox", "--disable-setuid-sandbox"]
_CACHE_VERSION = "v1"
_MAX_RENDER_BYTES = 8 * 1024 * 1024
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_MERMAID_CONFIG = {
    "securityLevel": "strict",
    "htmlLabels": False,
    "theme": "neutral",
    "flowchart": {"htmlLabels": False},
    "sequence": {"htmlLabels": False},
}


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
        cache_key = f"{_CACHE_VERSION}|1400|neutral|{source}"
        digest = hashlib.sha256(cache_key.encode("utf-8", errors="replace")).hexdigest()
        cache_path = self._cache_dir / f"{digest}.png"
        cached = self._read_cache(cache_path)
        if cached is not None:
            return cached
        return self._render_uncached(source, cache_path)

    def _read_cache(self, cache_path: Path) -> bytes | None:
        try:
            if cache_path.is_file() and cache_path.stat().st_size > 0:
                payload = cache_path.read_bytes()
                if self._is_valid_png(payload):
                    return payload
        except OSError:
            logger.warning("Failed to read Mermaid cache file", exc_info=True)
        return None

    def _render_uncached(self, source: str, cache_path: Path) -> bytes | None:
        work_dir = self._cache_dir / f".work-{uuid4().hex}"
        try:
            work_dir.mkdir(parents=True, exist_ok=True)
            input_path = work_dir / "diagram.mmd"
            output_path = work_dir / "diagram.png"
            puppeteer_path = work_dir / "puppeteer.json"
            mermaid_path = work_dir / "mermaid.json"
            input_path.write_text(source, encoding="utf-8", errors="replace")
            puppeteer_path.write_text(json.dumps({"args": _PUPPETEER_ARGS}), encoding="utf-8")
            mermaid_path.write_text(json.dumps(_MERMAID_CONFIG), encoding="utf-8")
            return_code = self._run_cli(
                input_path,
                output_path,
                puppeteer_path,
                mermaid_path,
            )
            if return_code != 0 or not output_path.is_file():
                logger.warning("Mermaid render failed with exit code %s", return_code)
                return None
            payload = output_path.read_bytes()
            if not self._is_valid_png(payload):
                logger.warning("Mermaid renderer produced invalid PNG output")
                return None
            self._write_cache(cache_path, payload)
            return payload
        except Exception:
            logger.warning("Mermaid renderer could not complete", exc_info=True)
            return None
        finally:
            shutil.rmtree(work_dir, ignore_errors=True)

    def _run_cli(
        self,
        input_path: Path,
        output_path: Path,
        puppeteer_path: Path,
        mermaid_path: Path,
    ) -> int:
        process = subprocess.Popen(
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
                str(puppeteer_path),
                "-c",
                str(mermaid_path),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        try:
            process.communicate(timeout=self._timeout_seconds)
        except subprocess.TimeoutExpired:
            self._terminate(process)
            try:
                process.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                logger.warning("Mermaid renderer did not exit after termination")
            logger.warning("Mermaid render timed out after %ss", self._timeout_seconds)
            return -1
        return process.returncode if process.returncode is not None else -1

    def _terminate(self, process: subprocess.Popen[bytes]) -> None:
        try:
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            process.kill()

    def _is_valid_png(self, payload: bytes) -> bool:
        return (
            len(payload) >= 24
            and len(payload) <= _MAX_RENDER_BYTES
            and payload.startswith(_PNG_SIGNATURE)
        )

    def _write_cache(self, cache_path: Path, payload: bytes) -> None:
        try:
            self._cache_dir.mkdir(parents=True, exist_ok=True)
            temp_path = self._cache_dir / f".{cache_path.stem}.{uuid4().hex}.tmp"
            temp_path.write_bytes(payload)
            temp_path.replace(cache_path)
        except OSError:
            logger.warning("Failed to write Mermaid cache file", exc_info=True)
