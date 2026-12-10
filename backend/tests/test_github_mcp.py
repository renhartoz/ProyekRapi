import asyncio
from pathlib import Path

import anyio
import httpx
import pytest
from mcp import ClientSession
from mcp.shared.message import SessionMessage

from app.core.exceptions import AppError, ErrorCode
from app.mcp_server import github_server
from app.mcp_server.client import GitHubMCPClient
from app.mcp_server.github_api import GitHubAPIClient, parse_github_url


def test_parse_github_url_accepts_valid_and_rejects_invalid() -> None:
    coords = parse_github_url("https://github.com/octocat/Hello-World.git")
    assert coords.owner == "octocat"
    assert coords.repo == "Hello-World"

    coords_slash = parse_github_url("https://github.com/octocat/Hello-World/")
    assert coords_slash.repo == "Hello-World"

    for bad in ["https://gitlab.com/a/b", "not-a-url", "https://github.com/only-owner"]:
        with pytest.raises(AppError) as exc_info:
            parse_github_url(bad)
        assert exc_info.value.status_code == 400
        assert exc_info.value.error_code == ErrorCode.INVALID_REPO_URL


@pytest.mark.asyncio
async def test_github_api_client_fetches_tree_commits_and_files() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/repos/acme/demo":
            return httpx.Response(
                200,
                json={
                    "default_branch": "main",
                    "description": "Demo repo",
                    "language": "Python",
                    "topics": ["fastapi"],
                },
            )
        if path == "/repos/acme/demo/git/trees/main":
            return httpx.Response(
                200,
                json={
                    "tree": [
                        {"path": "src/main.py", "type": "blob", "size": 120},
                        {"path": "src", "type": "tree"},
                        {"path": ".env", "type": "blob", "size": 40},
                    ]
                },
            )
        if path == "/repos/acme/demo/commits":
            return httpx.Response(
                200,
                json=[
                    {
                        "sha": "abc1234",
                        "commit": {
                            "message": "Initial commit",
                            "author": {"name": "Dev", "date": "2026-01-01T00:00:00Z"},
                        },
                    }
                ],
            )
        if path == "/repos/acme/demo/contents/src/main.py":
            return httpx.Response(200, text="print('hello')")
        return httpx.Response(404, json={"message": "Not Found"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        tree = await client.get_repo_tree("acme", "demo")
        assert tree.default_branch == "main"
        assert [f["path"] for f in tree.files] == ["src/main.py", ".env"]
        commits = await client.get_recent_commits("acme", "demo", limit=5)
        assert commits[0].sha == "abc1234"
        files = await client.get_file_contents("acme", "demo", ["src/main.py"], ref="main")
        assert files == {"src/main.py": "print('hello')"}


@pytest.mark.asyncio
async def test_github_api_error_mapping() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "missing" in request.url.path:
            return httpx.Response(404, json={"message": "Not Found"})
        return httpx.Response(
            403,
            headers={"X-RateLimit-Remaining": "0"},
            json={"message": "API rate limit exceeded"},
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        with pytest.raises(AppError) as not_found:
            await client.get_repo_tree("acme", "missing")
        assert not_found.value.status_code == 400
        assert not_found.value.error_code == ErrorCode.INVALID_REPO_URL

        with pytest.raises(AppError) as rate_limited:
            await client.get_repo_tree("acme", "throttled")
        assert rate_limited.value.status_code == 429
        assert rate_limited.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_mcp_stdio_server_lists_expected_tools() -> None:
    async with GitHubMCPClient() as mcp_client:
        tool_names = await mcp_client.list_tool_names()
    assert {"get_repo_tree", "get_recent_commits", "get_file_contents"}.issubset(set(tool_names))


def test_parse_github_url_edge_cases() -> None:
    repo_ending_with_git = parse_github_url("https://github.com/my-org/my-git")
    assert repo_ending_with_git.owner == "my-org"
    assert repo_ending_with_git.repo == "my-git"

    dotted_repo = parse_github_url("https://github.com/my-org/.github.git/")
    assert dotted_repo.repo == ".github"

    invalid_urls = [
        "http://github.com/octocat/Hello-World",
        "https://github.com/octocat/Hello-World?tab=readme",
        "https://github.com/octocat/Hello-World#top",
        "https://github.com/octocat/Hello-World/tree/main",
        "https://github.com/octocat/.git",
        "https://github.com/../Hello-World",
        "https://github.com//octocat/Hello-World",
    ]
    for bad in invalid_urls:
        with pytest.raises(AppError) as exc_info:
            parse_github_url(bad)
        assert exc_info.value.status_code == 400
        assert exc_info.value.error_code == ErrorCode.INVALID_REPO_URL


@pytest.mark.asyncio
async def test_github_api_client_headers_encoding_missing_files_and_binary() -> None:
    captured_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        raw_path_only = request.url.raw_path.split(b"?")[0]
        if raw_path_only == b"/repos/acme/demo/contents/docs/my%20file.md":
            return httpx.Response(200, text="hello world")
        if request.url.path == "/repos/acme/demo/contents/bin/data.bin":
            return httpx.Response(200, content=b"abc\xff\xfe")
        if request.url.path == "/repos/acme/demo/contents/missing.txt":
            return httpx.Response(404, json={"message": "Not Found"})
        if request.url.path == "/repos/acme/empty":
            return httpx.Response(200, json={"default_branch": "main"})
        if request.url.path == "/repos/acme/empty/git/trees/main":
            return httpx.Response(409, json={"message": "Git Repository is empty."})
        if request.url.path == "/repos/acme/empty/commits":
            return httpx.Response(409, json={"message": "Git Repository is empty."})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(token="ghp_testtoken", http_client=http)
        contents = await client.get_file_contents(
            "acme",
            "demo",
            ["docs/my file.md", "bin/data.bin", "missing.txt"],
            ref="dev",
        )
        assert contents["docs/my file.md"] == "hello world"
        assert contents["bin/data.bin"] == "abc\ufffd\ufffd"
        assert "missing.txt" not in contents

        empty_tree = await client.get_repo_tree("acme", "empty")
        assert empty_tree.files == []
        empty_commits = await client.get_recent_commits("acme", "empty")
        assert empty_commits == []

    file_req = next(req for req in captured_requests if "contents" in req.url.path)
    assert file_req.headers["Accept"] == "application/vnd.github.raw+json"
    assert file_req.headers["X-GitHub-Api-Version"] == "2022-11-28"
    assert file_req.headers["User-Agent"] == "ProyekRapi-AI"
    assert file_req.headers["Authorization"] == "Bearer ghp_testtoken"
    assert file_req.url.params.get("ref") == "dev"


@pytest.mark.asyncio
async def test_github_api_additional_error_statuses() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "unauth" in request.url.path:
            return httpx.Response(401, json={"message": "Bad credentials"})
        if "forbidden" in request.url.path:
            return httpx.Response(403, json={"message": "Forbidden"})
        if "bodylimit" in request.url.path:
            return httpx.Response(403, json={"message": "API rate limit exceeded for user"})
        return httpx.Response(429, json={"message": "Too many requests"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        for repo_name in ("unauth", "forbidden"):
            with pytest.raises(AppError) as err:
                await client.get_repo_tree("acme", repo_name)
            assert err.value.status_code == 400
            assert err.value.error_code == ErrorCode.INVALID_REPO_URL

        for repo_name in ("bodylimit", "toomany"):
            with pytest.raises(AppError) as err:
                await client.get_repo_tree("acme", repo_name)
            assert err.value.status_code == 429
            assert err.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED


@pytest.mark.asyncio
async def test_mcp_roundtrip_payloads_and_error_propagation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/repos/acme/demo":
            return httpx.Response(
                200,
                json={
                    "default_branch": "main",
                    "description": "Demo repo",
                    "language": "Python",
                    "topics": ["mcp"],
                },
            )
        if path == "/repos/acme/demo/git/trees/main":
            return httpx.Response(
                200,
                json={"tree": [{"path": "README.md", "type": "blob", "size": 10}]},
            )
        if path == "/repos/acme/demo/commits":
            return httpx.Response(
                200,
                json=[
                    {
                        "sha": "def5678",
                        "commit": {
                            "message": "Add MCP server",
                            "author": {"name": "Dev", "date": "2026-01-02T00:00:00Z"},
                        },
                    }
                ],
            )
        if path == "/repos/acme/demo/contents/README.md":
            return httpx.Response(200, text="# Demo")
        return httpx.Response(404, json={"message": "Not Found"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        monkeypatch.setattr(
            github_server,
            "_create_api_client",
            lambda: GitHubAPIClient(http_client=http),
        )
        s2c_send, s2c_recv = anyio.create_memory_object_stream[SessionMessage](16)
        c2s_send, c2s_recv = anyio.create_memory_object_stream[SessionMessage](16)

        async with anyio.create_task_group() as tg:
            tg.start_soon(
                github_server.mcp._lowlevel_server.run,
                c2s_recv,
                s2c_send,
                github_server.mcp._lowlevel_server.create_initialization_options(),
            )
            async with ClientSession(s2c_recv, c2s_send) as session:
                await session.initialize()
                mcp_client = GitHubMCPClient()
                mcp_client._session = session

                tree = await mcp_client.get_repo_tree("acme", "demo")
                assert tree.owner == "acme"
                assert tree.topics == ["mcp"]
                assert tree.files == [{"path": "README.md", "type": "blob", "size": 10}]

                commits = await mcp_client.get_recent_commits("acme", "demo", limit=3)
                assert len(commits) == 1
                assert commits[0].sha == "def5678"

                files = await mcp_client.get_file_contents(
                    "acme", "demo", ["README.md"], ref="main"
                )
                assert files == {"README.md": "# Demo"}

                with pytest.raises(AppError) as missing_err:
                    await mcp_client.get_repo_tree("acme", "nonexistent")
                assert missing_err.value.status_code == 400
                assert missing_err.value.error_code == ErrorCode.INVALID_REPO_URL

                tg.cancel_scope.cancel()


@pytest.mark.asyncio
async def test_mcp_stdio_client_works_from_arbitrary_cwd(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.chdir(tmp_path)
    async with GitHubMCPClient(github_token="ghp_forwarded") as mcp_client:
        tool_names = await mcp_client.list_tool_names()
    assert {"get_repo_tree", "get_recent_commits", "get_file_contents"}.issubset(set(tool_names))


@pytest.mark.asyncio
async def test_get_file_contents_cancels_sibling_tasks_on_rate_limit() -> None:
    exited = False
    in_flight = 0
    started_paths: list[str] = []
    requests_after_exit: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        nonlocal in_flight
        path = request.url.path
        if exited:
            requests_after_exit.append(path)
        started_paths.append(path)
        if path.endswith("/file_00.py"):
            return httpx.Response(429, json={"message": "API rate limit exceeded"})
        in_flight += 1
        try:
            await asyncio.sleep(0.05)
            return httpx.Response(200, text="ok")
        finally:
            in_flight -= 1

    transport = httpx.MockTransport(handler)
    paths = [f"src/file_{idx:02d}.py" for idx in range(16)]
    async with GitHubAPIClient() as client:
        if client._owned_client is not None:
            await client._owned_client.aclose()
        client._owned_client = httpx.AsyncClient(
            base_url="https://api.github.com",
            transport=transport,
        )
        with pytest.raises(AppError) as exc_info:
            await client.get_file_contents("acme", "demo", paths, ref="main")
        exited = True
        in_flight_at_exit = in_flight

    await asyncio.sleep(0.1)
    assert exc_info.value.status_code == 429
    assert exc_info.value.error_code == ErrorCode.RATE_LIMIT_EXCEEDED
    assert in_flight_at_exit == 0
    assert requests_after_exit == []
    assert len(started_paths) < len(paths)


@pytest.mark.asyncio
async def test_github_api_sanitizes_transport_exception_message(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("internal proxy 10.0.0.5 refused", request=request)

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(base_url="https://api.github.com", transport=transport) as http:
        client = GitHubAPIClient(http_client=http)
        with pytest.raises(AppError) as exc_info:
            await client.get_repo_tree("acme", "demo")

    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR
    assert exc_info.value.message == "GitHub API request failed."
    assert "10.0.0.5" not in exc_info.value.message
    assert "GitHub API request failed" in caplog.text
