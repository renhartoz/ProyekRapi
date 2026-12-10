import json
import os
import sys
from contextlib import AsyncExitStack
from pathlib import Path
from types import TracebackType
from typing import NoReturn, Self

from mcp import ClientSession, types
from mcp.client.stdio import StdioServerParameters, stdio_client

from app.core.exceptions import AppError, ErrorCode
from app.mcp_server.github_api import CommitSummary, RepoTreePayload


class GitHubMCPClient:
    def __init__(
        self,
        github_token: str = "",
        python_executable: str = sys.executable,
    ) -> None:
        self._github_token: str = github_token.strip()
        self._python_executable: str = python_executable
        self._exit_stack: AsyncExitStack | None = None
        self._session: ClientSession | None = None

    async def __aenter__(self) -> Self:
        backend_root = str(Path(__file__).resolve().parents[2])
        env = dict(os.environ)
        existing_pythonpath = env.get("PYTHONPATH", "")
        if backend_root not in existing_pythonpath.split(os.pathsep):
            env["PYTHONPATH"] = (
                f"{backend_root}{os.pathsep}{existing_pythonpath}"
                if existing_pythonpath
                else backend_root
            )
        if self._github_token:
            env["GITHUB_TOKEN"] = self._github_token

        server_params = StdioServerParameters(
            command=self._python_executable,
            args=["-m", "app.mcp_server.github_server"],
            env=env,
            cwd=backend_root,
        )

        exit_stack = AsyncExitStack()
        try:
            read_stream, write_stream = await exit_stack.enter_async_context(
                stdio_client(server_params)
            )
            session = await exit_stack.enter_async_context(ClientSession(read_stream, write_stream))
            await session.initialize()
        except BaseException:
            await exit_stack.aclose()
            raise

        self._exit_stack = exit_stack
        self._session = session
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        if self._exit_stack is not None:
            try:
                await self._exit_stack.aclose()
            finally:
                self._exit_stack = None
                self._session = None

    async def list_tool_names(self) -> list[str]:
        session = self._require_session()
        response = await session.list_tools()
        return [tool.name for tool in response.tools]

    async def get_repo_tree(self, owner: str, repo: str) -> RepoTreePayload:
        payload = await self._call_tool("get_repo_tree", {"owner": owner, "repo": repo})
        raw_topics = payload.get("topics")
        topics = [str(topic) for topic in raw_topics] if isinstance(raw_topics, list) else []
        raw_files = payload.get("files")
        files: list[dict[str, object]] = (
            [item for item in raw_files if isinstance(item, dict)]
            if isinstance(raw_files, list)
            else []
        )
        return RepoTreePayload(
            owner=str(payload.get("owner") or owner),
            repo=str(payload.get("repo") or repo),
            default_branch=str(payload.get("default_branch") or "main"),
            description=str(payload.get("description") or ""),
            language=str(payload.get("language") or ""),
            topics=topics,
            files=files,
        )

    async def get_recent_commits(
        self,
        owner: str,
        repo: str,
        limit: int = 10,
    ) -> list[CommitSummary]:
        payload = await self._call_tool(
            "get_recent_commits",
            {"owner": owner, "repo": repo, "limit": limit},
        )
        raw_commits = payload.get("commits")
        if not isinstance(raw_commits, list):
            return []
        commits: list[CommitSummary] = []
        for item in raw_commits:
            if not isinstance(item, dict):
                continue
            commits.append(
                CommitSummary(
                    sha=str(item.get("sha") or ""),
                    message=str(item.get("message") or ""),
                    author=str(item.get("author") or ""),
                    date=str(item.get("date") or ""),
                )
            )
        return commits

    async def get_file_contents(
        self,
        owner: str,
        repo: str,
        paths: list[str],
        ref: str = "",
    ) -> dict[str, str]:
        payload = await self._call_tool(
            "get_file_contents",
            {"owner": owner, "repo": repo, "paths": paths, "ref": ref},
        )
        raw_files = payload.get("files")
        if not isinstance(raw_files, dict):
            return {}
        return {str(key): str(val) for key, val in raw_files.items()}

    def _require_session(self) -> ClientSession:
        if self._session is None:
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Sesi GitHubMCPClient belum diinisialisasi.",
            )
        return self._session

    async def _call_tool(self, name: str, arguments: dict[str, object]) -> dict[str, object]:
        session = self._require_session()
        result = await session.call_tool(name, arguments)
        if not isinstance(result, types.CallToolResult):
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="Respons tidak terduga dari GitHub MCP server.",
            )
        return self._extract_payload(result)

    def _extract_payload(self, result: types.CallToolResult) -> dict[str, object]:
        if result.is_error:
            text = self._extract_text_content(result)
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message=text or "Eksekusi alat GitHub MCP gagal.",
            )

        payload: dict[str, object] | None = None
        if isinstance(result.structured_content, dict):
            payload = result.structured_content
        else:
            text = self._extract_text_content(result)
            if text:
                try:
                    parsed = json.loads(text)
                except json.JSONDecodeError as exc:
                    raise AppError(
                        status_code=500,
                        error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                        message="Respons JSON dari GitHub MCP server tidak valid.",
                    ) from exc
                if isinstance(parsed, dict):
                    payload = parsed

        if payload is None:
            raise AppError(
                status_code=500,
                error_code=ErrorCode.INTERNAL_SERVER_ERROR,
                message="GitHub MCP server mengembalikan respons kosong.",
            )

        raw_error = payload.get("error")
        if isinstance(raw_error, dict):
            self._raise_tool_app_error(raw_error)

        return payload

    def _extract_text_content(self, result: types.CallToolResult) -> str:
        parts = [
            block.text
            for block in result.content
            if isinstance(block, types.TextContent) and block.text
        ]
        return "\n".join(parts)

    def _raise_tool_app_error(self, raw_error: dict[str, object]) -> NoReturn:
        raw_status = raw_error.get("status_code")
        status_code = int(raw_status) if isinstance(raw_status, int) else 500
        raw_code = str(raw_error.get("error_code") or ErrorCode.INTERNAL_SERVER_ERROR.value)
        try:
            error_code = ErrorCode(raw_code)
        except ValueError:
            error_code = ErrorCode.INTERNAL_SERVER_ERROR
        message = str(raw_error.get("message") or "Permintaan GitHub MCP gagal.")
        raise AppError(status_code=status_code, error_code=error_code, message=message)
