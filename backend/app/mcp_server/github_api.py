import asyncio
import logging
import re
from dataclasses import dataclass
from types import TracebackType
from typing import Self
from urllib.parse import quote, urlsplit

import httpx

from app.core.exceptions import AppError, ErrorCode

logger = logging.getLogger(__name__)

GITHUB_API_BASE_URL: str = "https://api.github.com"
GITHUB_API_VERSION: str = "2022-11-28"
GITHUB_USER_AGENT: str = "ProyekRapi-AI"
GITHUB_SEGMENT_PATTERN: re.Pattern[str] = re.compile(r"^[A-Za-z0-9._-]+$")
MAX_CONCURRENT_FILE_FETCHES: int = 8


@dataclass(frozen=True)
class RepoCoordinates:
    owner: str
    repo: str


@dataclass(frozen=True)
class RepoTreePayload:
    owner: str
    repo: str
    default_branch: str
    description: str
    language: str
    topics: list[str]
    files: list[dict[str, object]]


@dataclass(frozen=True)
class CommitSummary:
    sha: str
    message: str
    author: str
    date: str


def parse_github_url(repo_url: str) -> RepoCoordinates:
    cleaned = repo_url.strip()
    parsed = urlsplit(cleaned)
    if parsed.scheme != "https" or parsed.netloc.lower() != "github.com":
        raise AppError(
            status_code=400,
            error_code=ErrorCode.INVALID_REPO_URL,
            message="URL repositori harus menggunakan format https://github.com/{owner}/{repo}.",
        )
    if parsed.query or parsed.fragment or not parsed.path.startswith("/"):
        raise AppError(
            status_code=400,
            error_code=ErrorCode.INVALID_REPO_URL,
            message="URL repositori GitHub tidak valid.",
        )

    trimmed_path = parsed.path[1:].rstrip("/")
    segments = trimmed_path.split("/") if trimmed_path else []
    if len(segments) != 2:
        raise AppError(
            status_code=400,
            error_code=ErrorCode.INVALID_REPO_URL,
            message="URL repositori harus menyertakan owner dan nama repositori.",
        )

    owner = segments[0]
    repo = segments[1].removesuffix(".git")
    if (
        not owner
        or not repo
        or owner in {".", ".."}
        or repo in {".", ".."}
        or not GITHUB_SEGMENT_PATTERN.fullmatch(owner)
        or not GITHUB_SEGMENT_PATTERN.fullmatch(repo)
    ):
        raise AppError(
            status_code=400,
            error_code=ErrorCode.INVALID_REPO_URL,
            message="Nama owner atau repositori GitHub tidak valid.",
        )

    return RepoCoordinates(owner=owner, repo=repo)


class GitHubAPIClient:
    def __init__(
        self,
        token: str = "",
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._token: str = token.strip()
        self._external_client: httpx.AsyncClient | None = http_client
        self._owned_client: httpx.AsyncClient | None = None

    async def __aenter__(self) -> Self:
        if self._external_client is None and self._owned_client is None:
            self._owned_client = httpx.AsyncClient(
                base_url=GITHUB_API_BASE_URL,
                timeout=30.0,
            )
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owned_client is not None:
            await self._owned_client.aclose()
            self._owned_client = None

    async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload:
        encoded_owner = quote(owner, safe="")
        encoded_repo = quote(repo, safe="")
        repo_resp = await self._get(f"/repos/{encoded_owner}/{encoded_repo}")
        self._raise_for_status(repo_resp)
        repo_data = self._parse_json(repo_resp)
        if not isinstance(repo_data, dict):
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Respons metadata repositori GitHub tidak valid.",
            )

        default_branch = str(repo_data.get("default_branch") or "main")
        description = str(repo_data.get("description") or "")
        language = str(repo_data.get("language") or "")
        raw_topics = repo_data.get("topics")
        topics = [str(topic) for topic in raw_topics] if isinstance(raw_topics, list) else []

        encoded_branch = quote(default_branch, safe="/")
        tree_resp = await self._get(
            f"/repos/{encoded_owner}/{encoded_repo}/git/trees/{encoded_branch}",
            params={"recursive": "1"},
        )
        if tree_resp.status_code == 409:
            return RepoTreePayload(
                owner=owner,
                repo=repo,
                default_branch=default_branch,
                description=description,
                language=language,
                topics=topics,
                files=[],
            )
        self._raise_for_status(tree_resp)
        tree_data = self._parse_json(tree_resp)
        raw_tree = tree_data.get("tree", []) if isinstance(tree_data, dict) else []

        files: list[dict[str, object]] = []
        if isinstance(raw_tree, list):
            for entry in raw_tree:
                if not isinstance(entry, dict) or entry.get("type") != "blob":
                    continue
                path_val = entry.get("path")
                if not isinstance(path_val, str) or not path_val:
                    continue
                raw_size = entry.get("size")
                size_val = int(raw_size) if isinstance(raw_size, int) else 0
                files.append({"path": path_val, "type": "blob", "size": size_val})

        return RepoTreePayload(
            owner=owner,
            repo=repo,
            default_branch=default_branch,
            description=description,
            language=language,
            topics=topics,
            files=files,
        )

    async def get_recent_commits(
        self,
        owner: str,
        repo: str,
        limit: int = 10,
    ) -> list[CommitSummary]:
        if limit <= 0:
            return []
        encoded_owner = quote(owner, safe="")
        encoded_repo = quote(repo, safe="")
        per_page = min(limit, 100)
        resp = await self._get(
            f"/repos/{encoded_owner}/{encoded_repo}/commits",
            params={"per_page": per_page},
        )
        if resp.status_code == 409:
            return []
        self._raise_for_status(resp)
        raw_commits = self._parse_json(resp)
        if not isinstance(raw_commits, list):
            return []

        summaries: list[CommitSummary] = []
        for entry in raw_commits[:limit]:
            if not isinstance(entry, dict):
                continue
            commit_obj = entry.get("commit")
            commit_dict = commit_obj if isinstance(commit_obj, dict) else {}
            author_obj = commit_dict.get("author")
            author_dict = author_obj if isinstance(author_obj, dict) else {}
            summaries.append(
                CommitSummary(
                    sha=str(entry.get("sha") or ""),
                    message=str(commit_dict.get("message") or ""),
                    author=str(author_dict.get("name") or ""),
                    date=str(author_dict.get("date") or ""),
                )
            )
        return summaries

    async def get_file_contents(
        self,
        owner: str,
        repo: str,
        paths: list[str],
        ref: str = "",
    ) -> dict[str, str]:
        unique_paths = list(dict.fromkeys(paths))
        if not unique_paths:
            return {}

        encoded_owner = quote(owner, safe="")
        encoded_repo = quote(repo, safe="")
        semaphore = asyncio.Semaphore(MAX_CONCURRENT_FILE_FETCHES)
        clean_ref = ref.strip()
        params: dict[str, str | int] | None = {"ref": clean_ref} if clean_ref else None

        contents: dict[str, str] = {}

        async def fetch_one(path: str) -> None:
            clean_path = path.lstrip("/")
            if not clean_path:
                return
            encoded_path = quote(clean_path, safe="/")
            async with semaphore:
                resp = await self._get(
                    f"/repos/{encoded_owner}/{encoded_repo}/contents/{encoded_path}",
                    params=params,
                    accept="application/vnd.github.raw+json",
                )
            if resp.status_code == 404:
                return
            self._raise_for_status(resp)
            contents[path] = resp.content.decode("utf-8", errors="replace")

        try:
            async with asyncio.TaskGroup() as task_group:
                for path in unique_paths:
                    task_group.create_task(fetch_one(path))
        except* AppError as eg:
            raise eg.exceptions[0] from None

        return {path: contents[path] for path in unique_paths if path in contents}

    def _build_headers(self, accept: str = "application/vnd.github+json") -> dict[str, str]:
        headers: dict[str, str] = {
            "Accept": accept,
            "X-GitHub-Api-Version": GITHUB_API_VERSION,
            "User-Agent": GITHUB_USER_AGENT,
        }
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        return headers

    async def _get(
        self,
        path: str,
        params: dict[str, str | int] | None = None,
        accept: str = "application/vnd.github+json",
    ) -> httpx.Response:
        headers = self._build_headers(accept=accept)
        client = self._external_client or self._owned_client
        try:
            if client is not None:
                return await client.get(path, params=params, headers=headers)
            async with httpx.AsyncClient(base_url=GITHUB_API_BASE_URL, timeout=30.0) as ephemeral:
                return await ephemeral.get(path, params=params, headers=headers)
        except httpx.HTTPError as exc:
            logger.exception("GitHub API request failed")
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="GitHub API request failed.",
            ) from exc

    def _parse_json(self, response: httpx.Response) -> object:
        try:
            return response.json()
        except ValueError as exc:
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Respons JSON dari GitHub API tidak valid.",
            ) from exc

    def _is_rate_limited(self, response: httpx.Response) -> bool:
        if response.status_code == 429:
            return True
        if response.status_code != 403:
            return False
        remaining = response.headers.get("X-RateLimit-Remaining", "")
        return remaining == "0" or "rate limit" in response.text.lower()

    def _raise_for_status(self, response: httpx.Response) -> None:
        status = response.status_code
        if 200 <= status < 300:
            return
        if self._is_rate_limited(response):
            raise AppError(
                status_code=429,
                error_code=ErrorCode.RATE_LIMIT_EXCEEDED,
                message=(
                    "Batas permintaan GitHub API terlampaui. Coba lagi nanti atau gunakan token."
                ),
            )
        if status in {401, 403, 404}:
            raise AppError(
                status_code=400,
                error_code=ErrorCode.INVALID_REPO_URL,
                message="Repositori tidak ditemukan atau bersifat privat tanpa token akses.",
            )
        raise AppError(
            status_code=500,
            error_code=ErrorCode.INTERNAL_SERVER_ERROR,
            message=f"Permintaan ke GitHub API gagal dengan status {status}.",
        )
