import re
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

MAX_TARGET_USERS_CHARS: int = 2_000
MAX_PROBLEM_CHARS: int = 4_000
MAX_SOLUTION_CHARS: int = 4_000
MAX_IMPACT_METRICS: int = 50
MAX_COMPETITORS: int = 50
MAX_COMPETITOR_CHARS: int = 300
MAX_ASSUMPTIONS: int = 50
MAX_ASSUMPTION_CHARS: int = 1_000
MAX_UNIT_CHARS: int = 64
MAX_SOURCE_CHARS: int = 500

USER_PROVIDED_METRICS_HEADING: str = (
    "## USER-PROVIDED METRICS (unverified; do not call these facts)"
)
METRICS_END_MARKER: str = "END OF USER-PROVIDED METRICS (unverified claims)"

Competitor = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_COMPETITOR_CHARS),
]
Assumption = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_ASSUMPTION_CHARS),
]
Unit = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_UNIT_CHARS),
]
Source = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_SOURCE_CHARS)]


class ImpactMetric(BaseModel):
    value: float = Field(ge=0, allow_inf_nan=False)
    unit: Unit
    source: Source = ""


class ProjectMetrics(BaseModel):
    target_users: str = Field(default="", max_length=MAX_TARGET_USERS_CHARS)
    problem: str = Field(default="", max_length=MAX_PROBLEM_CHARS)
    solution: str = Field(default="", max_length=MAX_SOLUTION_CHARS)
    impact_metrics: list[ImpactMetric] = Field(
        default_factory=list,
        max_length=MAX_IMPACT_METRICS,
    )
    competitors: list[Competitor] = Field(default_factory=list, max_length=MAX_COMPETITORS)
    assumptions: list[Assumption] = Field(default_factory=list, max_length=MAX_ASSUMPTIONS)


def _source_label(source: str) -> str:
    normalized = source.strip().lower()
    if normalized in {"assumption", "assumptions", "asumsi"}:
        return "assumption"
    return "user-provided"


_UNTRUSTED_LABEL_PREFIXES: tuple[str, ...] = (
    "repository facts",
    "business context",
    "user-provided metrics",
    "shared retrieved evidence",
    "end of user-provided metrics",
)
_MARKDOWN_DECORATION_PATTERN: re.Pattern[str] = re.compile(r"^[\s>*_`#-]*(?:\d+[.)]\s*)?")
_SETEXT_UNDERLINE_PATTERN: re.Pattern[str] = re.compile(r"^=+\s*$")


def _looks_like_prompt_label(line: str) -> bool:
    probe = _MARKDOWN_DECORATION_PATTERN.sub("", line).lstrip().lower()
    return probe.startswith(_UNTRUSTED_LABEL_PREFIXES) or bool(
        _SETEXT_UNDERLINE_PATTERN.match(line)
    )


def _neutralize_user_text(value: str) -> str:
    neutralized: list[str] = []
    for line in value.splitlines():
        stripped = line.lstrip()
        if stripped.startswith("#") or _looks_like_prompt_label(stripped):
            neutralized.append(f"- {line}")
        else:
            neutralized.append(line)
    return "\n".join(neutralized)


def _format_metric(metric: ImpactMetric) -> str:
    label = _source_label(metric.source)
    detail = ""
    if label == "user-provided" and metric.source.strip():
        detail = f" ({metric.source.strip()})"
    return _neutralize_user_text(f"{metric.value:g} {metric.unit} — source: {label}{detail}")


def metrics_to_markdown(metrics: ProjectMetrics | None) -> str:
    if metrics is None:
        return ""

    lines: list[str] = []
    target_users = metrics.target_users.strip()
    problem = metrics.problem.strip()
    solution = metrics.solution.strip()
    if target_users:
        lines.append(_neutralize_user_text(f"- Target users: {target_users}"))
    if problem:
        lines.append(_neutralize_user_text(f"- Problem: {problem}"))
    if solution:
        lines.append(_neutralize_user_text(f"- Solution: {solution}"))
    if metrics.impact_metrics:
        lines.append("- Impact metrics:")
        lines.extend(f"  - {_format_metric(metric)}" for metric in metrics.impact_metrics)
    if metrics.competitors:
        lines.append(_neutralize_user_text(f"- Competitors: {', '.join(metrics.competitors)}"))
    if metrics.assumptions:
        lines.append("- Assumptions:")
        lines.extend(
            _neutralize_user_text(f"  - {assumption}") for assumption in metrics.assumptions
        )

    if not lines:
        return ""
    return "\n".join([USER_PROVIDED_METRICS_HEADING, "", *lines])
