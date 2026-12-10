from app.services.security import SecurityFilter


def test_filter_paths_blocks_env_keys_secrets_and_gitignore_entries() -> None:
    security = SecurityFilter()
    repo_paths = [
        ".env",
        ".env.local",
        "backend/.env.production",
        ".gitignore",
        "config/secret_key.pem",
        "certs/private.key",
        "secrets/firebase-adminsdk-abc.json",
        "internal_notes/ignored_secret.txt",
        "src/main.py",
        "package.json",
        "node_modules/pkg/index.js",
        "assets/logo.png",
    ]
    gitignore = "internal_notes/\n*.log\n"
    result = security.filter_paths(repo_paths, gitignore_content=gitignore)

    assert "src/main.py" in result.allowed_paths
    assert "package.json" in result.allowed_paths
    assert "node_modules/pkg/index.js" not in result.allowed_paths
    assert "assets/logo.png" not in result.allowed_paths

    expected_blocked = {
        ".env",
        ".env.local",
        "backend/.env.production",
        ".gitignore",
        "config/secret_key.pem",
        "certs/private.key",
        "secrets/firebase-adminsdk-abc.json",
        "internal_notes/ignored_secret.txt",
    }
    assert expected_blocked.issubset(set(result.blocked_sensitive_files))
    assert expected_blocked.isdisjoint(set(result.allowed_paths))


def test_filter_paths_enforces_allowed_folders_isolation() -> None:
    security = SecurityFilter()
    repo_paths = ["src/app.py", "app/routes.py", "private/notes.md", "pyproject.toml"]
    result = security.filter_paths(repo_paths, allowed_folders=["src", "app"])
    assert set(result.allowed_paths) == {"src/app.py", "app/routes.py"}
    assert "private/notes.md" in result.excluded_by_folder
    assert "pyproject.toml" in result.excluded_by_folder


def test_sanitize_content_redacts_inline_secrets_and_blocks_private_key_blocks() -> None:
    security = SecurityFilter()
    files = {
        "src/config.py": (
            'GROQ_API_KEY = "gsk_1234567890abcdef1234567890abcdef"\n'
            'GITHUB_TOKEN = "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"\n'
            'AWS_KEY = "AKIAIOSFODNN7EXAMPLE"\n'
            'DB_URL = "postgres://admin:supersecretpass@db.internal:5432/prod"\n'
            'APP_NAME = "ProyekRapi"\n'
        ),
        "src/embedded_key.txt": (
            "-----BEGIN RSA PRIVATE KEY-----\n"
            "MIIEowIBAAKCAQEA1234567890\n"
            "-----END RSA PRIVATE KEY-----\n"
        ),
    }
    result = security.sanitize_files(files)
    assert "src/embedded_key.txt" in result.newly_blocked_files
    assert "src/embedded_key.txt" not in result.safe_files

    sanitized = result.safe_files["src/config.py"]
    assert "gsk_1234567890" not in sanitized
    assert "ghp_ABCDEF" not in sanitized
    assert "AKIAIOSFODNN7EXAMPLE" not in sanitized
    assert "supersecretpass" not in sanitized
    assert "[REDACTED_SECRET]" in sanitized
    assert 'APP_NAME = "ProyekRapi"' in sanitized
    assert result.redacted_secret_count >= 4


def test_parse_allowed_folders_normalizes_slashes_and_whitespace() -> None:
    security = SecurityFilter()
    assert security.parse_allowed_folders(None) == []
    assert security.parse_allowed_folders("  , / , ") == []
    assert security.parse_allowed_folders(" /src/ , app/api/ , docs ") == [
        "src",
        "app/api",
        "docs",
    ]


def test_filter_paths_skips_oversized_files_and_prioritizes_manifests() -> None:
    security = SecurityFilter()
    extra_sources = [f"src/module_{idx:02d}.py" for idx in range(70)]
    repo_paths = [
        *extra_sources,
        "src/huge_dump.py",
        "README.md",
        "package.json",
    ]
    result = security.filter_paths(
        repo_paths,
        file_sizes={"src/huge_dump.py": 150_001, "src/module_00.py": 1000},
    )
    assert "src/huge_dump.py" in result.skipped_non_text
    assert "src/huge_dump.py" not in result.allowed_paths
    assert len(result.allowed_paths) == 60
    assert result.allowed_paths[:2] == ["README.md", "package.json"] or set(
        result.allowed_paths[:2]
    ) == {"README.md", "package.json"}
    assert result.allowed_paths[2] == "src/module_00.py"


def test_sanitize_content_redacts_openai_github_pat_and_inline_assignments() -> None:
    security = SecurityFilter()
    content = (
        'OPENAI = "sk-proj-1234567890abcdefghij1234"\n'
        'PAT = "github_pat_1234567890abcdefghij"\n'
        'client_secret = "very-sensitive-value"\n'
    )
    sanitized, count = security.sanitize_content("src/auth.py", content)
    assert sanitized is not None
    assert "sk-proj-" not in sanitized
    assert "github_pat_" not in sanitized
    assert "very-sensitive-value" not in sanitized
    assert count >= 3


def test_filter_paths_blocks_traversal_and_normalizes_dot_slash_folders() -> None:
    security = SecurityFilter()
    assert security.parse_allowed_folders("/./src/, ././app/") == ["src", "app"]

    repo_paths = [
        "/./src/app.py",
        "src/../private/notes.md",
        "../outside/leak.txt",
        "src/../../root_escape.py",
    ]
    result = security.filter_paths(
        repo_paths,
        gitignore_content="private/\n",
        allowed_folders=["/./src/"],
    )
    assert result.allowed_paths == ["src/app.py"]
    assert "private/notes.md" in result.excluded_by_folder
    assert "private/notes.md" not in result.allowed_paths
    assert "../outside/leak.txt" in result.blocked_sensitive_files
    assert "../root_escape.py" in result.blocked_sensitive_files

    gitignore_result = security.filter_paths(
        ["src/../private/notes.md"],
        gitignore_content="private/\n",
    )
    assert "private/notes.md" in gitignore_result.blocked_sensitive_files
    assert gitignore_result.allowed_paths == []


def test_sanitize_content_redacts_json_and_dict_quoted_keys() -> None:
    security = SecurityFilter()
    content = (
        '{"password": "my-db-password", "client_secret": "very-sensitive-value"}\n'
        "{'api_key': 'raw-inline-key', 'app': 'ProyekRapi'}\n"
    )
    sanitized, count = security.sanitize_content("config/settings.json", content)
    assert sanitized is not None
    assert "my-db-password" not in sanitized
    assert "very-sensitive-value" not in sanitized
    assert "raw-inline-key" not in sanitized
    assert '"password": "[REDACTED_SECRET]"' in sanitized
    assert '"client_secret": "[REDACTED_SECRET]"' in sanitized
    assert "'api_key': '[REDACTED_SECRET]'" in sanitized
    assert "'app': 'ProyekRapi'" in sanitized
    assert count == 3
