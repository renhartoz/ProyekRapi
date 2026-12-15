import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.schemas.artifacts import ArtifactKind, ArtifactRequirement
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ProjectMetrics
from app.schemas.project import AutonomyMode, BusinessSectionOutput

__all__ = [
    "ArtifactKind",
    "ArtifactRequirement",
    "ArtifactValidation",
    "aggregate_autonomy_mode",
    "apply_section_validation",
    "count_gfm_tables",
    "extract_mermaid_blocks",
    "is_valid_mermaid",
    "iter_mermaid_blocks",
    "MermaidBlock",
    "normalize_mermaid_source",
    "validate_artifacts",
    "validate_numeric_claims",
]

_FENCE_PATTERN: re.Pattern[str] = re.compile(r"^[ \t]{0,3}(?P<fence>`{3,}|~{3,})(?P<info>[^`\n]*)$")
_DELIMITER_CELL_PATTERN: re.Pattern[str] = re.compile(r"^:?-+:?$")
_MERMAID_HEADER_PATTERN: re.Pattern[str] = re.compile(
    r"^[ \t]*(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?"
    r"|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph)\b"
)
_MERMAID_SQUARE_LABEL_PATTERN: re.Pattern[str] = re.compile(
    r"(?P<node>\b[A-Za-z_][\w-]*)\[(?P<label>[^\[\]\n\"]+)\]"
)
_MERMAID_LABEL_QUOTE_CHARS: frozenset[str] = frozenset("(){}")
_PERCENTAGE_PATTERN: re.Pattern[str] = re.compile(r"\d+(?:[.,]\d+)?\s*%")
_CURRENCY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"Rp\s?\d[\d.,]*", re.IGNORECASE),
    re.compile(r"\$\s?\d[\d.,]*"),
    re.compile(r"\b(?:USD|IDR|EUR|SGD)\s?\d[\d.,]*", re.IGNORECASE),
)
_NUMERIC_TOKEN_PATTERN: re.Pattern[str] = re.compile(r"\d[\d.,]*")
_ALLOWED_CURRENCY_UNITS: frozenset[str] = frozenset(
    {"rp", "idr", "usd", "$", "juta", "ribu", "million", "billion"}
)
_MAX_NOTE_ITEMS: int = 3


@dataclass(frozen=True)
class ArtifactValidation:
    missing: tuple[str, ...]
    invalid: tuple[str, ...]
    table_count: int
    diagram_count: int


@dataclass(frozen=True)
class MermaidBlock:
    start_line: int
    end_line: int
    source: str
    closed: bool = True


def _split_fence(line: str) -> tuple[str, str] | None:
    match = _FENCE_PATTERN.match(line)
    if match is None:
        return None
    fence = match.group("fence")
    return fence[0], match.group("info").strip()


def _split_table_row(line: str) -> list[str]:
    stripped = line.strip()
    if "|" not in stripped:
        return []
    body = stripped.replace("\\|", "\x00")
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|"):
        body = body[:-1]
    return [cell.replace("\x00", "|").strip() for cell in body.split("|")]


def _is_delimiter_row(line: str) -> bool:
    if "|" not in line:
        return False
    cells = _split_table_row(line)
    if not cells:
        return False
    return all(_DELIMITER_CELL_PATTERN.match(cell) is not None for cell in cells)


def _is_header_row(line: str) -> bool:
    cells = _split_table_row(line)
    if not cells:
        return False
    if _is_delimiter_row(line):
        return False
    return any(cell for cell in cells)


def count_gfm_tables(content: str) -> int:
    lines = content.splitlines()
    count = 0
    in_fence = False
    fence_char = ""
    index = 0
    while index < len(lines):
        fence = _split_fence(lines[index])
        if fence is not None:
            char, _info = fence
            if not in_fence:
                in_fence = True
                fence_char = char
            elif char == fence_char:
                in_fence = False
                fence_char = ""
            index += 1
            continue
        if in_fence:
            index += 1
            continue
        if len(lines[index]) - len(lines[index].lstrip(" ")) >= 4:
            index += 1
            continue
        if index + 1 < len(lines) and _is_header_row(lines[index]):
            delimiter = lines[index + 1]
            if _is_delimiter_row(delimiter):
                header_cells = _split_table_row(lines[index])
                delimiter_cells = _split_table_row(delimiter)
                if header_cells and len(header_cells) == len(delimiter_cells):
                    count += 1
                    index += 2
                    continue
        index += 1
    return count


def iter_mermaid_blocks(content: str) -> list[MermaidBlock]:
    lines = content.splitlines()
    blocks: list[MermaidBlock] = []
    index = 0
    while index < len(lines):
        fence = _split_fence(lines[index])
        if fence is None:
            index += 1
            continue
        fence_char, info = fence
        start_line = index
        body: list[str] = []
        index += 1
        while index < len(lines):
            closing = _split_fence(lines[index])
            if closing is not None and closing[0] == fence_char and closing[1] == "":
                break
            body.append(lines[index])
            index += 1
        closed = index < len(lines)
        if info.lower() == "mermaid" and closed:
            blocks.append(
                MermaidBlock(
                    start_line=start_line,
                    end_line=index,
                    source="\n".join(body).strip("\r\n"),
                )
            )
        index += 1
    return blocks


def extract_mermaid_blocks(content: str) -> list[str]:
    return [block.source for block in iter_mermaid_blocks(content)]


def _has_balanced_brackets(text: str) -> bool:
    pairs = {")": "(", "]": "[", "}": "{"}
    stack: list[str] = []
    for char in text:
        if char in "([{":
            stack.append(char)
        elif char in ")]}":
            if not stack or stack.pop() != pairs[char]:
                return False
    return not stack


def is_valid_mermaid(block: str) -> bool:
    stripped = block.strip()
    if not stripped:
        return False
    lines = [line for line in stripped.splitlines() if line.strip()]
    if not lines or _MERMAID_HEADER_PATTERN.match(lines[0]) is None:
        return False
    if not any(line.strip() for line in lines[1:]):
        return False
    if stripped.count('"') % 2 != 0:
        return False
    return _has_balanced_brackets(stripped)


def normalize_mermaid_source(source: str) -> str:
    def _quote_label(match: re.Match[str]) -> str:
        label = match.group("label")
        if not any(char in _MERMAID_LABEL_QUOTE_CHARS for char in label):
            return match.group(0)
        if (
            (label.startswith("(") and label.endswith(")"))
            or (label.startswith("/") and label.endswith("/"))
            or (label.startswith("\\") and label.endswith("\\"))
        ):
            return match.group(0)
        return f'{match.group("node")}["{label}"]'

    return _MERMAID_SQUARE_LABEL_PATTERN.sub(_quote_label, source)


def validate_artifacts(
    content: str,
    requirements: Sequence[ArtifactRequirement],
) -> ArtifactValidation:
    table_count = count_gfm_tables(content)
    mermaid_blocks = extract_mermaid_blocks(content)
    diagram_count = len(mermaid_blocks)
    invalid = tuple(
        f"mermaid block {position}"
        for position, block in enumerate(mermaid_blocks, start=1)
        if not is_valid_mermaid(block)
    )

    required_tables = [item for item in requirements if item.kind == "table"]
    required_diagrams = [item for item in requirements if item.kind == "mermaid"]
    missing: list[str] = []
    if table_count < len(required_tables):
        missing.extend(dict.fromkeys(item.label for item in required_tables))
    if diagram_count < len(required_diagrams):
        missing.extend(dict.fromkeys(item.label for item in required_diagrams))

    return ArtifactValidation(
        missing=tuple(missing),
        invalid=invalid,
        table_count=table_count,
        diagram_count=diagram_count,
    )


def _strip_fenced_blocks(content: str) -> str:
    lines = content.splitlines()
    kept: list[str] = []
    in_fence = False
    fence_char = ""
    for line in lines:
        fence = _split_fence(line)
        if fence is not None:
            char, _info = fence
            if not in_fence:
                in_fence = True
                fence_char = char
            elif char == fence_char:
                in_fence = False
                fence_char = ""
            continue
        if not in_fence:
            kept.append(line)
    return "\n".join(kept)


def _parse_number(raw: str) -> float | None:
    token = raw.strip()
    if not token:
        return None
    if "," in token and "." in token:
        if token.rfind(",") > token.rfind("."):
            token = token.replace(".", "").replace(",", ".")
        else:
            token = token.replace(",", "")
    elif "," in token:
        parts = token.split(",")
        if len(parts) == 2 and len(parts[1]) == 3 and parts[0]:
            token = token.replace(",", "")
        else:
            token = token.replace(",", ".")
    elif "." in token:
        parts = token.split(".")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and parts[0]):
            token = token.replace(".", "")
    try:
        return float(token)
    except ValueError:
        return None


def _supported_percentages(metrics: ProjectMetrics | None) -> set[float]:
    if metrics is None:
        return set()
    return {float(metric.value) for metric in metrics.impact_metrics if metric.unit.strip() == "%"}


def _supported_currency(metrics: ProjectMetrics | None) -> set[float]:
    if metrics is None:
        return set()
    return {
        float(metric.value)
        for metric in metrics.impact_metrics
        if metric.unit.strip().lower() in _ALLOWED_CURRENCY_UNITS
    }


def validate_numeric_claims(
    content: str,
    facts: RepoFacts,
    metrics: ProjectMetrics | None,
) -> list[str]:
    stripped = _strip_fenced_blocks(content)
    percentages = _supported_percentages(metrics)
    currency = _supported_currency(metrics)

    unsupported: list[str] = []
    seen: set[str] = set()

    for match in _PERCENTAGE_PATTERN.finditer(stripped):
        claim = match.group(0).strip()
        if claim in seen:
            continue
        numeric = _parse_number(claim[:-1].strip())
        if numeric is not None and numeric in percentages:
            continue
        seen.add(claim)
        unsupported.append(claim)

    for pattern in _CURRENCY_PATTERNS:
        for match in pattern.finditer(stripped):
            claim = match.group(0).strip()
            if claim in seen:
                continue
            numeric_match = _NUMERIC_TOKEN_PATTERN.search(claim)
            numeric = _parse_number(numeric_match.group(0)) if numeric_match else None
            if numeric is not None and numeric in currency:
                continue
            seen.add(claim)
            unsupported.append(claim)

    return unsupported


def aggregate_autonomy_mode(sections: Sequence[BusinessSectionOutput]) -> AutonomyMode:
    if not sections:
        return AutonomyMode.NEEDS_INPUT
    if any(section.mode == AutonomyMode.NEEDS_INPUT for section in sections):
        return AutonomyMode.NEEDS_INPUT
    if any(section.mode == AutonomyMode.AUGMENT for section in sections):
        return AutonomyMode.AUGMENT
    return AutonomyMode.AUTOMATE


def _is_indonesian(language: str) -> bool:
    return language.strip().lower().startswith(("indonesian", "bahasa", "id"))


def _validation_base_note(language: str) -> str:
    if _is_indonesian(language):
        return (
            "Validasi otomatis: bagian ini belum memiliki tabel/diagram wajib atau "
            "memuat angka tanpa sumber. Periksa kembali sebelum ekspor."
        )
    return (
        "Automated validation: this section is missing a required table/diagram or "
        "contains unsourced numbers. Review before export."
    )


def _validation_details(
    validation: ArtifactValidation,
    unsupported: Sequence[str],
    language: str,
) -> list[str]:
    is_indonesian = _is_indonesian(language)
    budget = _MAX_NOTE_ITEMS
    details: list[str] = []

    if validation.missing and budget > 0:
        labels = list(validation.missing[:budget])
        budget -= len(labels)
        joined = ", ".join(labels)
        details.append(
            f"Tabel/diagram wajib belum ada: {joined}."
            if is_indonesian
            else f"Missing required artifacts: {joined}."
        )

    if validation.invalid and budget > 0:
        labels = list(validation.invalid[:budget])
        budget -= len(labels)
        joined = ", ".join(labels)
        details.append(
            f"Diagram tidak valid: {joined}." if is_indonesian else f"Invalid diagrams: {joined}."
        )

    if unsupported and budget > 0:
        claims = list(unsupported[:budget])
        joined = ", ".join(claims)
        details.append(
            f"Angka tanpa sumber: {joined}." if is_indonesian else f"Unsourced numbers: {joined}."
        )

    return details


def apply_section_validation(
    section: BusinessSectionOutput,
    requirements: Sequence[ArtifactRequirement],
    facts: RepoFacts,
    metrics: ProjectMetrics | None,
    language: str,
) -> BusinessSectionOutput:
    validation = validate_artifacts(section.content, requirements)
    unsupported = validate_numeric_claims(section.content, facts, metrics)
    if not validation.missing and not validation.invalid and not unsupported:
        return section.model_copy()

    mode = section.mode if section.mode == AutonomyMode.NEEDS_INPUT else AutonomyMode.AUGMENT
    base_note = _validation_base_note(language)
    details = _validation_details(validation, unsupported, language)
    validation_note = " ".join([base_note, *details]).strip()

    existing_note = section.review_note.strip() if section.review_note else ""
    if not existing_note:
        review_note = validation_note
    elif validation_note in existing_note:
        review_note = existing_note
    else:
        review_note = f"{existing_note} {validation_note}"

    return section.model_copy(update={"mode": mode, "review_note": review_note})
