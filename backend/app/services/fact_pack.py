import json
import logging
import posixpath
import re
import tomllib
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from pathlib import PurePosixPath

from app.mcp_server.github_api import CommitSummary, RepoTreePayload
from app.schemas.facts import (
    CommitFact,
    EndpointFact,
    RepoFacts,
    SecurityFacts,
    TestFacts,
)

logger = logging.getLogger(__name__)

MAX_ENDPOINTS: int = 50
MAX_ENV_VARS: int = 40
MAX_COMMITS: int = 10
MAX_TREE_ENTRIES: int = 12
MAX_COMMIT_MESSAGE_CHARS: int = 200
MAX_SCAN_CHARS: int = 200_000

_EXTENSION_LANGUAGES: dict[str, str] = {
    ".py": "Python",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".mjs": "JavaScript",
    ".cjs": "JavaScript",
    ".go": "Go",
    ".rs": "Rust",
    ".java": "Java",
    ".kt": "Kotlin",
    ".rb": "Ruby",
    ".php": "PHP",
    ".cs": "C#",
    ".c": "C",
    ".h": "C",
    ".cpp": "C++",
    ".hpp": "C++",
    ".swift": "Swift",
    ".scala": "Scala",
    ".dart": "Dart",
    ".ex": "Elixir",
    ".exs": "Elixir",
    ".sql": "SQL",
    ".sh": "Shell",
    ".css": "CSS",
    ".html": "HTML",
    ".vue": "Vue",
    ".svelte": "Svelte",
}

_CODE_SUFFIXES: frozenset[str] = frozenset(
    {
        ".py",
        ".js",
        ".jsx",
        ".ts",
        ".tsx",
        ".mjs",
        ".cjs",
        ".go",
        ".rb",
        ".php",
        ".java",
        ".kt",
        ".rs",
    }
)

_ECOSYSTEM_BY_MANIFEST: dict[str, str] = {
    "package.json": "Node.js",
    "pyproject.toml": "Python",
    "requirements.txt": "Python",
    "go.mod": "Go",
    "Cargo.toml": "Rust",
    "composer.json": "PHP",
    "Gemfile": "Ruby",
    "pom.xml": "Java",
}

_DEPENDENCY_TECHS: dict[str, str] = {
    "fastapi": "FastAPI",
    "flask": "Flask",
    "django": "Django",
    "starlette": "Starlette",
    "sqlalchemy": "SQLAlchemy",
    "pydantic": "Pydantic",
    "alembic": "Alembic",
    "uvicorn": "Uvicorn",
    "gunicorn": "Gunicorn",
    "celery": "Celery",
    "redis": "Redis",
    "httpx": "HTTPX",
    "asyncpg": "asyncpg",
    "psycopg": "psycopg",
    "psycopg2": "psycopg",
    "pgvector": "pgvector",
    "chromadb": "ChromaDB",
    "react": "React",
    "react-dom": "React",
    "next": "Next.js",
    "vue": "Vue",
    "svelte": "Svelte",
    "express": "Express",
    "fastify": "Fastify",
    "@nestjs/core": "NestJS",
    "prisma": "Prisma",
    "@prisma/client": "Prisma",
    "tailwindcss": "Tailwind CSS",
    "typescript": "TypeScript",
    "webpack": "Webpack",
    "vite": "Vite",
    "axios": "Axios",
    "zustand": "Zustand",
    "redux": "Redux",
    "react-router": "React Router",
    "react-router-dom": "React Router",
    "framer-motion": "Framer Motion",
    "leaflet": "Leaflet",
    "d3": "D3",
    "three": "Three.js",
    "chart.js": "Chart.js",
    "echarts": "ECharts",
    "pytest": "pytest",
    "jest": "Jest",
    "vitest": "Vitest",
    "mocha": "Mocha",
    "cypress": "Cypress",
    "playwright": "Playwright",
    "@playwright/test": "Playwright",
    "selenium": "Selenium",
    "laravel/framework": "Laravel",
    "symfony/framework-bundle": "Symfony",
}

_GO_DEPENDENCY_TECHS: dict[str, str] = {
    "gin-gonic/gin": "Gin",
    "labstack/echo": "Echo",
    "gofiber/fiber": "Fiber",
    "go-chi/chi": "Chi",
    "gorm.io/gorm": "GORM",
    "spf13/cobra": "Cobra",
}

_CARGO_DEPENDENCY_TECHS: dict[str, str] = {
    "actix-web": "Actix Web",
    "axum": "Axum",
    "rocket": "Rocket",
    "tokio": "Tokio",
    "serde": "Serde",
    "clap": "Clap",
    "sqlx": "SQLx",
    "diesel": "Diesel",
}

_TEST_FRAMEWORKS: frozenset[str] = frozenset(
    {"pytest", "jest", "vitest", "mocha", "cypress", "playwright", "@playwright/test", "selenium"}
)

_TEST_PATH_PATTERN: re.Pattern[str] = re.compile(
    r"(^|/)(tests?|__tests__|specs?)/|(^|/)(test_[^/]+\.py|[^/]+_test\.(py|go|rs))$"
    r"|(^|/)[^/]+\.(test|spec)\.[cm]?[jt]sx?$"
)

_DECORATOR_ENDPOINT_PATTERN: re.Pattern[str] = re.compile(
    r"@\s*[\w.]+\.(get|post|put|patch|delete|head|options|route)\s*\(\s*"
    r"(?:[rRbBuUfF]{1,2})?['\"]([^'\"\n]+)['\"]"
)
_JS_ENDPOINT_PATTERN: re.Pattern[str] = re.compile(
    r"\b(?:app|router|server|fastify)\.(get|post|put|patch|delete|head|options|all)\s*\(\s*"
    r"['\"`]([^'\"`\n]+)['\"`]"
)
_FLASK_METHODS_PATTERN: re.Pattern[str] = re.compile(r"methods\s*=\s*\[([^\]]*)\]")
_QUOTED_METHOD_PATTERN: re.Pattern[str] = re.compile(r"['\"]([A-Za-z]+)['\"]")

_ENV_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"os\.environ\[\s*['\"]([A-Z][A-Z0-9_]*)['\"]"),
    re.compile(r"os\.environ\.get\(\s*['\"]([A-Z][A-Z0-9_]*)['\"]"),
    re.compile(r"os\.getenv\(\s*['\"]([A-Z][A-Z0-9_]*)['\"]"),
    re.compile(r"process\.env\.([A-Z][A-Z0-9_]*)"),
    re.compile(r"process\.env\[\s*['\"]([A-Z][A-Z0-9_]*)['\"]"),
)

_DEPLOYMENT_BY_PATH: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(^|/)Dockerfile[^/]*$"), "Docker"),
    (re.compile(r"(^|/)(docker-)?compose\.ya?ml$"), "Docker Compose"),
    (re.compile(r"^\.github/workflows/[^/]+\.ya?ml$"), "GitHub Actions"),
    (re.compile(r"(^|/)\.gitlab-ci\.yml$"), "GitLab CI"),
    (re.compile(r"(^|/)vercel\.json$"), "Vercel"),
    (re.compile(r"(^|/)netlify\.toml$"), "Netlify"),
    (re.compile(r"(^|/)Procfile$"), "Heroku"),
    (re.compile(r"(^|/)fly\.toml$"), "Fly.io"),
    (re.compile(r"(^|/)railway\.(json|toml)$"), "Railway"),
    (re.compile(r"(^|/)render\.ya?ml$"), "Render"),
    (re.compile(r"(^|/)serverless\.ya?ml$"), "Serverless Framework"),
    (re.compile(r"(^|/)firebase\.json$"), "Firebase"),
    (re.compile(r"(^|/)Jenkinsfile$"), "Jenkins"),
    (re.compile(r"(^|/)(k8s|kubernetes|helm)(/|$)"), "Kubernetes"),
)


_DEPENDENCY_NAME_PATTERN: re.Pattern[str] = re.compile(
    r"^(@[a-z0-9_.-]+/[a-z0-9_.-]+|[a-z0-9_.-]+)"
)
_REQUIREMENT_LINE_PATTERN: re.Pattern[str] = re.compile(
    r"^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[A-Za-z0-9_,.\- ]*\])?"
    r"(?:\s*(?:===|==|~=|!=|<=|>=|<|>|@|;).*)?$"
)


def _normalize_dependency(raw: str) -> str:
    token = raw.strip().lower()
    if not token or token.startswith(("#", "-", "git+", "http:", "https:", "file:")):
        return ""
    token = token.split(";", 1)[0].strip()
    match = _DEPENDENCY_NAME_PATTERN.match(token)
    return match.group(1) if match is not None else ""


def _parse_package_json(content: str) -> set[str] | None:
    try:
        parsed = json.loads(content)
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(parsed, dict):
        return None
    dependencies: set[str] = set()
    for key in ("dependencies", "devDependencies", "peerDependencies"):
        section = parsed.get(key)
        if isinstance(section, dict):
            dependencies.update(_normalize_dependency(str(name)) for name in section)
    return {name for name in dependencies if name}


def _parse_pyproject(content: str) -> set[str] | None:
    try:
        parsed = tomllib.loads(content)
    except (tomllib.TOMLDecodeError, ValueError):
        return None
    dependencies: set[str] = set()
    project = parsed.get("project")
    if isinstance(project, dict):
        declared = project.get("dependencies")
        if isinstance(declared, list):
            dependencies.update(_normalize_dependency(str(item)) for item in declared)
        optional = project.get("optional-dependencies")
        if isinstance(optional, dict):
            for items in optional.values():
                if isinstance(items, list):
                    dependencies.update(_normalize_dependency(str(item)) for item in items)
    tool = parsed.get("tool")
    if isinstance(tool, dict):
        poetry = tool.get("poetry")
        if isinstance(poetry, dict):
            for section_name in ("dependencies", "dev-dependencies"):
                dependencies.update(
                    _normalize_dependency(str(name))
                    for name in _toml_mapping_keys(poetry.get(section_name), exclude={"python"})
                )
            groups = poetry.get("group")
            if isinstance(groups, dict):
                for group in groups.values():
                    if isinstance(group, dict):
                        dependencies.update(
                            _normalize_dependency(str(name))
                            for name in _toml_mapping_keys(group.get("dependencies"))
                        )
    build_system = parsed.get("build-system")
    if isinstance(build_system, dict):
        requires = build_system.get("requires")
        if isinstance(requires, list):
            dependencies.update(_normalize_dependency(str(item)) for item in requires)
    return {name for name in dependencies if name}


def _toml_mapping_keys(value: object, exclude: set[str] | None = None) -> set[str]:
    if not isinstance(value, dict):
        return set()
    skipped = exclude or set()
    return {str(name) for name in value if str(name).lower() not in skipped}


def _parse_requirements(content: str) -> set[str] | None:
    dependencies: set[str] = set()
    for raw_line in content.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or line.startswith(("-", ".", "/", "\\")):
            continue
        if "://" in line or line.startswith("git+"):
            continue
        match = _REQUIREMENT_LINE_PATTERN.match(line)
        if match is None:
            continue
        dependencies.add(match.group(1).lower())
    return dependencies


def _parse_go_mod(content: str) -> set[str] | None:
    dependencies: set[str] = set()
    in_block = False
    for line in content.splitlines():
        stripped = line.split("//", 1)[0].strip()
        if not stripped:
            continue
        if stripped.startswith("require ("):
            in_block = True
            continue
        if in_block and stripped == ")":
            in_block = False
            continue
        if in_block or stripped.startswith("require "):
            body = stripped.removeprefix("require ").strip()
            parts = body.split()
            if parts:
                dependencies.add(parts[0])
    return dependencies


def _parse_cargo(content: str) -> set[str] | None:
    try:
        parsed = tomllib.loads(content)
    except (tomllib.TOMLDecodeError, ValueError):
        return None
    dependencies: set[str] = set()
    for section_name in ("dependencies", "dev-dependencies", "build-dependencies"):
        dependencies.update(_toml_mapping_keys(parsed.get(section_name)))
    workspace = parsed.get("workspace")
    if isinstance(workspace, dict):
        dependencies.update(_toml_mapping_keys(workspace.get("dependencies")))
    return {name.lower() for name in dependencies if name}


def _parse_composer(content: str) -> set[str] | None:
    try:
        parsed = json.loads(content)
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(parsed, dict):
        return None
    dependencies: set[str] = set()
    for key in ("require", "require-dev"):
        section = parsed.get(key)
        if isinstance(section, dict):
            dependencies.update(str(name).lower() for name in section)
    return dependencies


def _parse_manifest(filename: str, content: str) -> set[str] | None:
    if not content.strip():
        return None
    if filename == "package.json":
        return _parse_package_json(content)
    if filename == "pyproject.toml":
        return _parse_pyproject(content)
    if filename == "requirements.txt":
        return _parse_requirements(content)
    if filename == "go.mod":
        return _parse_go_mod(content)
    if filename == "Cargo.toml":
        return _parse_cargo(content)
    if filename == "composer.json":
        return _parse_composer(content)
    return None


def _display_tech(dependency: str, filename: str) -> str | None:
    if filename == "go.mod":
        for fragment, tech in _GO_DEPENDENCY_TECHS.items():
            if fragment in dependency:
                return tech
        return None
    if filename == "Cargo.toml":
        return _CARGO_DEPENDENCY_TECHS.get(dependency)
    return _DEPENDENCY_TECHS.get(dependency)


def _detect_stack(
    tree_paths: Sequence[str],
    safe_files: Mapping[str, str],
) -> tuple[list[str], set[str]]:
    ecosystems: set[str] = set()
    tech: set[str] = set()
    detected_dependencies: set[str] = set()
    for path in sorted(tree_paths):
        filename = posixpath.basename(path)
        ecosystem = _ECOSYSTEM_BY_MANIFEST.get(filename)
        if ecosystem is None:
            continue
        ecosystems.add(ecosystem)
        dependencies = _parse_manifest(filename, safe_files.get(path, ""))
        if dependencies is None:
            continue
        detected_dependencies.update(dependencies)
        for dependency in dependencies:
            label = _display_tech(dependency, filename)
            if label is not None:
                tech.add(label)
    return sorted(ecosystems | tech), detected_dependencies


def _count_languages(tree_paths: Sequence[str]) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for path in tree_paths:
        suffix = PurePosixPath(path).suffix.lower()
        language = _EXTENSION_LANGUAGES.get(suffix)
        if language is not None:
            counts[language] += 1
    return dict(sorted(counts.items()))


def _summarize_tree(tree_paths: Sequence[str]) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for path in tree_paths:
        normalized = path.strip().lstrip("/")
        if not normalized:
            continue
        top_level = normalized.split("/", 1)[0]
        counts[top_level] += 1
    ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return dict(ordered[:MAX_TREE_ENTRIES])


def _line_number(content: str, index: int) -> int:
    return content.count("\n", 0, index) + 1


def _flask_methods(content: str, match: re.Match[str]) -> list[str]:
    line_start = content.rfind("\n", 0, match.start()) + 1
    line_end = content.find("\n", match.end())
    line = content[line_start:] if line_end == -1 else content[line_start:line_end]
    methods_match = _FLASK_METHODS_PATTERN.search(line)
    if methods_match is None:
        return ["GET"]
    methods = [
        found.upper() for found in _QUOTED_METHOD_PATTERN.findall(methods_match.group(1))
    ]
    return methods or ["GET"]


def _detect_endpoints(safe_files: Mapping[str, str]) -> list[EndpointFact]:
    endpoints: list[EndpointFact] = []
    seen: set[tuple[str, str]] = set()
    for path in sorted(safe_files):
        if PurePosixPath(path).suffix.lower() not in _CODE_SUFFIXES:
            continue
        content = safe_files[path]
        if not content or len(content) > MAX_SCAN_CHARS:
            continue
        for pattern in (_DECORATOR_ENDPOINT_PATTERN, _JS_ENDPOINT_PATTERN):
            for match in pattern.finditer(content):
                method = match.group(1).upper()
                route = match.group(2).strip()
                if not route.startswith("/"):
                    continue
                methods = _flask_methods(content, match) if method == "ROUTE" else [method]
                for resolved in methods:
                    key = (resolved, route)
                    if key in seen:
                        continue
                    seen.add(key)
                    endpoints.append(
                        EndpointFact(
                            method=resolved,
                            path=route,
                            source=f"{path}:{_line_number(content, match.start())}",
                        )
                    )
                    if len(endpoints) >= MAX_ENDPOINTS:
                        return endpoints
    return endpoints


def _detect_tests(
    tree_paths: Sequence[str],
    dependencies: set[str],
) -> TestFacts:
    files = sum(1 for path in tree_paths if _TEST_PATH_PATTERN.search(path))
    frameworks = sorted(
        _DEPENDENCY_TECHS[name]
        for name in dependencies
        if name in _TEST_FRAMEWORKS and name in _DEPENDENCY_TECHS
    )
    return TestFacts(files=files, frameworks=frameworks)


def _detect_deployment(tree_paths: Sequence[str]) -> list[str]:
    found: set[str] = set()
    for path in tree_paths:
        for pattern, label in _DEPLOYMENT_BY_PATH:
            if pattern.search(path):
                found.add(label)
    return sorted(found)


def _detect_env_vars(safe_files: Mapping[str, str]) -> list[str]:
    names: set[str] = set()
    for path in sorted(safe_files):
        content = safe_files[path]
        if not content or len(content) > MAX_SCAN_CHARS:
            continue
        for pattern in _ENV_PATTERNS:
            names.update(pattern.findall(content))
    return sorted(names)[:MAX_ENV_VARS]


def _detect_commits(commits: Iterable[CommitSummary]) -> list[CommitFact]:
    facts: list[CommitFact] = []
    for commit in list(commits)[:MAX_COMMITS]:
        headline = commit.message.splitlines()[0].strip() if commit.message else ""
        facts.append(
            CommitFact(
                sha=commit.sha[:7],
                message=headline[:MAX_COMMIT_MESSAGE_CHARS],
                author=commit.author,
                date=commit.date,
            )
        )
    return facts


def _tree_paths(tree: RepoTreePayload) -> list[str]:
    paths: list[str] = []
    for entry in tree.files:
        if not isinstance(entry, dict):
            continue
        raw_path = entry.get("path")
        if isinstance(raw_path, str) and raw_path.strip():
            paths.append(raw_path)
    return paths


def _repo_label(tree: RepoTreePayload) -> str:
    label = f"{tree.owner}/{tree.repo}".strip("/")
    return label or "unknown"


def _assemble(
    tree: RepoTreePayload,
    commits: Sequence[CommitSummary],
    safe_files: Mapping[str, str],
    blocked_files: Sequence[str],
) -> RepoFacts:
    clean_safe_files = {
        path: content
        for path, content in safe_files.items()
        if isinstance(path, str) and isinstance(content, str)
    }
    tree_paths = _tree_paths(tree)
    tech_stack, dependencies = _detect_stack(tree_paths, clean_safe_files)
    blocked = sorted({str(path) for path in blocked_files if str(path)})
    return RepoFacts(
        repo=_repo_label(tree),
        language=tree.language or "unknown",
        topics=list(tree.topics),
        file_count=len(tree_paths),
        safe_files=sorted(clean_safe_files),
        blocked_files=blocked,
        tree_summary=_summarize_tree(tree_paths),
        languages=_count_languages(tree_paths),
        tech_stack=tech_stack,
        endpoints=_detect_endpoints(clean_safe_files),
        tests=_detect_tests(tree_paths, dependencies),
        deployment=_detect_deployment(tree_paths),
        commits=_detect_commits(commits),
        security=SecurityFacts(
            safe_files_count=len(clean_safe_files),
            blocked_files_count=len(blocked),
        ),
        env_vars=_detect_env_vars(clean_safe_files),
    )


def build_repo_facts(
    tree: RepoTreePayload,
    commits: Sequence[CommitSummary],
    safe_files: Mapping[str, str],
    blocked_files: Sequence[str],
) -> RepoFacts:
    try:
        return _assemble(tree, commits, safe_files, blocked_files)
    except Exception:
        logger.warning("Fact extraction failed; returning minimal facts", exc_info=True)
        return RepoFacts(repo=_repo_label(tree), language=tree.language or "unknown")


def _md_cell(value: str) -> str:
    return value.replace("\r", " ").replace("|", "\\|").replace("\n", " ").strip()


def facts_to_markdown(facts: RepoFacts) -> str:
    lines: list[str] = ["## Repository Facts (deterministic)", ""]
    lines.append(f"- Repository: {_md_cell(facts.repo)}")
    lines.append(f"- Primary language: {_md_cell(facts.language or 'unknown')}")
    lines.append(f"- Files in tree: {facts.file_count}")
    lines.append(f"- Files scanned (safe): {facts.security.safe_files_count}")
    lines.append(f"- Blocked sensitive files: {facts.security.blocked_files_count}")
    if facts.topics:
        lines.append(f"- Topics: {', '.join(_md_cell(topic) for topic in facts.topics)}")
    if facts.languages:
        language_text = ", ".join(
            f"{_md_cell(name)} ({count})" for name, count in facts.languages.items()
        )
        lines.append(f"- Languages: {language_text}")
    if facts.tech_stack:
        lines.append(f"- Tech stack: {', '.join(_md_cell(item) for item in facts.tech_stack)}")
    if facts.tests.files or facts.tests.frameworks:
        frameworks = ", ".join(facts.tests.frameworks) if facts.tests.frameworks else "unknown"
        lines.append(f"- Test files: {facts.tests.files}; frameworks: {frameworks}")
    if facts.deployment:
        lines.append(f"- Deployment and CI: {', '.join(facts.deployment)}")
    if facts.env_vars:
        lines.append(f"- Environment variables (names only): {', '.join(facts.env_vars)}")

    if facts.tree_summary:
        lines.extend(["", "### Repository Layout", "", "| Path | Files |", "| --- | --- |"])
        for name, count in facts.tree_summary.items():
            lines.append(f"| {_md_cell(name)} | {count} |")

    if facts.endpoints:
        lines.extend(
            [
                "",
                "### Detected Endpoints",
                "",
                "| Method | Path | Source |",
                "| --- | --- | --- |",
            ]
        )
        for endpoint in facts.endpoints:
            lines.append(
                f"| {_md_cell(endpoint.method)} | {_md_cell(endpoint.path)} "
                f"| {_md_cell(endpoint.source)} |"
            )

    if facts.commits:
        lines.extend(
            [
                "",
                "### Recent Commits",
                "",
                "| SHA | Summary | Author | Date |",
                "| --- | --- | --- | --- |",
            ]
        )
        for commit in facts.commits:
            lines.append(
                f"| {_md_cell(commit.sha)} | {_md_cell(commit.message)} "
                f"| {_md_cell(commit.author)} | {_md_cell(commit.date)} |"
            )

    if facts.blocked_files:
        lines.extend(["", "### Blocked Sensitive Files", ""])
        lines.extend(f"- {_md_cell(path)}" for path in facts.blocked_files)

    return "\n".join(lines).strip()
