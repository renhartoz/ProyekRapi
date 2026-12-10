import os
from dataclasses import asdict

from mcp.server.mcpserver import MCPServer

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.mcp_server.github_api import GitHubAPIClient

mcp: MCPServer = MCPServer("proyekrapi-github", log_level="WARNING")


def _resolve_github_token() -> str:
    env_token = os.environ.get("GITHUB_TOKEN", "").strip()
    if env_token:
        return env_token
    return get_settings().github_token.strip()


def _create_api_client() -> GitHubAPIClient:
    return GitHubAPIClient(token=_resolve_github_token())


def _error_payload(exc: AppError) -> dict[str, object]:
    return {
        "error": {
            "status_code": exc.status_code,
            "error_code": exc.error_code.value,
            "message": exc.message,
        }
    }


@mcp.tool(description="Fetch repository metadata and recursive blob tree from GitHub.")
async def get_repo_tree(owner: str, repo: str) -> dict[str, object]:
    try:
        async with _create_api_client() as client:
            payload = await client.get_repo_tree(owner, repo)
        return asdict(payload)
    except AppError as exc:
        return _error_payload(exc)


@mcp.tool(description="Fetch recent commit summaries for a GitHub repository.")
async def get_recent_commits(owner: str, repo: str, limit: int = 10) -> dict[str, object]:
    try:
        async with _create_api_client() as client:
            commits = await client.get_recent_commits(owner, repo, limit=limit)
        return {"commits": [asdict(commit) for commit in commits]}
    except AppError as exc:
        return _error_payload(exc)


@mcp.tool(description="Fetch raw UTF-8 decoded file contents for selected repository paths.")
async def get_file_contents(
    owner: str,
    repo: str,
    paths: list[str],
    ref: str = "",
) -> dict[str, object]:
    try:
        async with _create_api_client() as client:
            files = await client.get_file_contents(owner, repo, paths, ref=ref)
        return {"files": files}
    except AppError as exc:
        return _error_payload(exc)


if __name__ == "__main__":
    mcp.run(transport="stdio")
