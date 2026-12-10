import posixpath
import re
from dataclasses import dataclass
from pathlib import PurePosixPath

from pathspec import GitIgnoreSpec

from app.core.exceptions import AppError, ErrorCode

SENSITIVE_EXACT_FILENAMES: frozenset[str] = frozenset(
    {
        ".env",
        ".gitignore",
        ".npmrc",
        ".pypirc",
        ".netrc",
        ".htpasswd",
    }
)

SENSITIVE_EXTENSIONS: tuple[str, ...] = (
    ".env",
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".jks",
    ".keystore",
)

SENSITIVE_FILENAME_PREFIXES: tuple[str, ...] = (
    ".env.",
    "id_rsa",
    "id_ed25519",
)

SENSITIVE_EXACT_SEGMENTS: frozenset[str] = frozenset({".aws", ".ssh"})

SENSITIVE_SEGMENT_SUBSTRINGS: tuple[str, ...] = (
    "secret",
    "credential",
    "service_account",
    "firebase-adminsdk",
)

VENDOR_AND_BUILD_DIRS: frozenset[str] = frozenset(
    {
        "node_modules",
        "dist",
        "build",
        ".next",
        "__pycache__",
        ".venv",
        "venv",
        ".git",
        ".pytest_cache",
        ".ruff_cache",
        ".mypy_cache",
    }
)

NON_TEXT_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".ico",
        ".svg",
        ".pdf",
        ".zip",
        ".tar",
        ".gz",
        ".woff",
        ".woff2",
        ".ttf",
        ".mp3",
        ".wav",
        ".m4a",
        ".mp4",
        ".pyc",
        ".so",
        ".exe",
        ".lock",
    }
)

PRIORITY_FILENAMES: frozenset[str] = frozenset(
    {
        "package.json",
        "requirements.txt",
        "pyproject.toml",
        "Dockerfile",
        "vercel.json",
        "Makefile",
        "README.md",
    }
)

PEM_PRIVATE_KEY_PATTERN: re.Pattern[str] = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")

SECRET_REDACTION_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?<![A-Za-z0-9_])gsk_[A-Za-z0-9]{16,}"), "[REDACTED_SECRET]"),
    (re.compile(r"(?<![A-Za-z0-9_])(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}"), "[REDACTED_SECRET]"),
    (re.compile(r"(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}"), "[REDACTED_SECRET]"),
    (re.compile(r"(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}"), "[REDACTED_SECRET]"),
    (re.compile(r"(?<![A-Za-z0-9_])AKIA[0-9A-Z]{16}"), "[REDACTED_SECRET]"),
    (
        re.compile(r"((?:postgres|postgresql|mysql|mongodb|redis)://)[^:\s]+:[^@\s]+@"),
        r"\1[REDACTED_SECRET]@",
    ),
    (
        re.compile(
            r"""(?i)(api_key|secret_key|access_token|private_key|password|passwd|client_secret)"""
            r"""(["']?\s*[:=]\s*["'])(?!\[REDACTED_SECRET\])([^"']{6,})(["'])"""
        ),
        r"\1\2[REDACTED_SECRET]\4",
    ),
)


@dataclass
class PathFilterResult:
    allowed_paths: list[str]
    blocked_sensitive_files: list[str]
    excluded_by_folder: list[str]
    skipped_non_text: list[str]


@dataclass
class ContentSanitizeResult:
    safe_files: dict[str, str]
    newly_blocked_files: list[str]
    redacted_secret_count: int


class SecurityFilter:
    def __init__(self, max_files: int = 60, max_file_bytes: int = 150_000) -> None:
        self.max_files: int = max_files
        self.max_file_bytes: int = max_file_bytes

    def parse_allowed_folders(self, raw: str | None) -> list[str]:
        if not raw:
            return []
        folders: list[str] = []
        for segment in raw.split(","):
            cleaned = segment.strip().replace("\\", "/")
            if ".." in PurePosixPath(cleaned).parts:
                raise AppError(
                    400,
                    ErrorCode.INVALID_INPUT,
                    "Invalid allowed_folders path.",
                )
            normalized = self._normalize_folder(segment)
            if normalized:
                folders.append(normalized)
        return folders

    def filter_paths(
        self,
        repo_paths: list[str],
        gitignore_content: str | None = None,
        allowed_folders: list[str] | None = None,
        file_sizes: dict[str, int] | None = None,
    ) -> PathFilterResult:
        gitignore_spec = self._build_gitignore_spec(gitignore_content)
        has_folder_filter = allowed_folders is not None and any(
            entry.strip() for entry in allowed_folders
        )
        normalized_folders = [
            folder
            for raw_folder in (allowed_folders or [])
            if (folder := self._normalize_folder(raw_folder))
        ]

        candidates: list[str] = []
        blocked_sensitive_files: list[str] = []
        excluded_by_folder: list[str] = []
        skipped_non_text: list[str] = []

        for raw_path in repo_paths:
            norm_path = self._normalize_path(raw_path)
            if not norm_path:
                continue

            if self._has_parent_traversal(norm_path) or self._is_hardcoded_sensitive(norm_path):
                blocked_sensitive_files.append(norm_path)
                continue

            if self._is_vendor_or_build_path(norm_path):
                skipped_non_text.append(norm_path)
                continue

            if has_folder_filter and not self._is_in_allowed_folders(norm_path, normalized_folders):
                excluded_by_folder.append(norm_path)
                continue

            if gitignore_spec is not None and gitignore_spec.match_file(norm_path):
                blocked_sensitive_files.append(norm_path)
                continue

            if self._is_non_text_or_oversized(raw_path, norm_path, file_sizes):
                skipped_non_text.append(norm_path)
                continue

            candidates.append(norm_path)

        ordered_allowed = sorted(candidates, key=self._path_sort_key)[: self.max_files]
        return PathFilterResult(
            allowed_paths=ordered_allowed,
            blocked_sensitive_files=blocked_sensitive_files,
            excluded_by_folder=excluded_by_folder,
            skipped_non_text=skipped_non_text,
        )

    def sanitize_content(self, path: str, content: str) -> tuple[str | None, int]:
        if PEM_PRIVATE_KEY_PATTERN.search(content):
            return None, 1

        sanitized = content
        redacted_count = 0
        for pattern, replacement in SECRET_REDACTION_RULES:
            sanitized, count = pattern.subn(replacement, sanitized)
            redacted_count += count
        return sanitized, redacted_count

    def sanitize_files(self, files: dict[str, str]) -> ContentSanitizeResult:
        safe_files: dict[str, str] = {}
        newly_blocked_files: list[str] = []
        redacted_secret_count = 0

        for path, content in files.items():
            sanitized, count = self.sanitize_content(path, content)
            if sanitized is None:
                newly_blocked_files.append(path)
            else:
                safe_files[path] = sanitized
                redacted_secret_count += count

        return ContentSanitizeResult(
            safe_files=safe_files,
            newly_blocked_files=newly_blocked_files,
            redacted_secret_count=redacted_secret_count,
        )

    def _normalize_posix(self, raw: str, strip_trailing_slash: bool) -> str:
        cleaned = raw.strip().replace("\\", "/")
        while cleaned.startswith(("/", "./")):
            cleaned = cleaned[1:] if cleaned.startswith("/") else cleaned[2:]
        if strip_trailing_slash:
            cleaned = cleaned.rstrip("/")
        if not cleaned:
            return ""
        normalized = posixpath.normpath(cleaned)
        if normalized in {"", "."}:
            return ""
        return normalized

    def _normalize_path(self, path: str) -> str:
        return self._normalize_posix(path, strip_trailing_slash=False)

    def _normalize_folder(self, folder: str) -> str:
        normalized = self._normalize_posix(folder, strip_trailing_slash=True)
        if not normalized or self._has_parent_traversal(normalized):
            return ""
        return normalized

    def _has_parent_traversal(self, norm_path: str) -> bool:
        return ".." in PurePosixPath(norm_path).parts

    def _build_gitignore_spec(self, gitignore_content: str | None) -> GitIgnoreSpec | None:
        if not gitignore_content:
            return None
        lines = [
            line
            for line in gitignore_content.splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ]
        if not lines:
            return None
        return GitIgnoreSpec.from_lines(lines)

    def _is_hardcoded_sensitive(self, norm_path: str) -> bool:
        posix_path = PurePosixPath(norm_path)
        filename_lower = posix_path.name.lower()

        if filename_lower in SENSITIVE_EXACT_FILENAMES:
            return True
        if filename_lower.endswith(SENSITIVE_EXTENSIONS):
            return True
        if filename_lower.startswith(SENSITIVE_FILENAME_PREFIXES):
            return True

        for part in posix_path.parts:
            part_lower = part.lower()
            if part_lower in SENSITIVE_EXACT_SEGMENTS:
                return True
            if any(token in part_lower for token in SENSITIVE_SEGMENT_SUBSTRINGS):
                return True
        return False

    def _is_vendor_or_build_path(self, norm_path: str) -> bool:
        parts = PurePosixPath(norm_path).parts
        return any(part in VENDOR_AND_BUILD_DIRS for part in parts)

    def _is_in_allowed_folders(self, norm_path: str, allowed_folders: list[str]) -> bool:
        return any(
            norm_path == folder or norm_path.startswith(f"{folder}/") for folder in allowed_folders
        )

    def _is_non_text_or_oversized(
        self,
        raw_path: str,
        norm_path: str,
        file_sizes: dict[str, int] | None,
    ) -> bool:
        suffix = PurePosixPath(norm_path).suffix.lower()
        if suffix in NON_TEXT_EXTENSIONS:
            return True
        if file_sizes is None:
            return False
        size = file_sizes.get(raw_path, file_sizes.get(norm_path))
        return size is not None and size > self.max_file_bytes

    def _path_sort_key(self, norm_path: str) -> tuple[int, str]:
        posix_path = PurePosixPath(norm_path)
        is_priority_name = posix_path.name in PRIORITY_FILENAMES or posix_path.name.startswith(
            "docker-compose"
        )
        if is_priority_name and len(posix_path.parts) == 1:
            return (0, norm_path)
        if is_priority_name:
            return (1, norm_path)
        return (2, norm_path)
