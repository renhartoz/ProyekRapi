import logging
import sys
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.core.config import Settings

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _ensure_backend_on_path() -> None:
    backend_path = str(BACKEND_DIR)
    if backend_path not in sys.path:
        sys.path.insert(0, backend_path)


def run_check(settings: "Settings") -> int:
    if settings.environment != "production":
        logging.info("ENVIRONMENT is not production; nothing to validate.")
        return 0
    problems = settings.production_config_problems()
    if not problems:
        logging.info("Production configuration is valid.")
        return 0
    for problem in problems:
        logging.info("- %s", problem)
    return 1


def main() -> int:
    _ensure_backend_on_path()
    from app.core.config import Settings

    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    return run_check(Settings())


if __name__ == "__main__":
    raise SystemExit(main())
