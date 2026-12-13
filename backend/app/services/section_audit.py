import hashlib
import re
from collections.abc import Sequence
from datetime import UTC, datetime

from app.schemas.artifacts import ArtifactRequirement
from app.schemas.audit import AuditFinding, AuditSeverity, SectionAudit
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ProjectMetrics
from app.schemas.project import AutonomyMode
from app.services.artifacts import validate_artifacts, validate_numeric_claims

CLARIFICATION_HEADING = "### Klarifikasi"
MIN_SECTION_WORDS = 60

_PLACEHOLDER_PATTERN = re.compile(r"\b(?:TODO|TBD)\b|\(EMPTY\)|lorem ipsum", re.IGNORECASE)
_SECTION_REF_PATTERN = re.compile(r"^sec_(\d+)$")
_WORD_PATTERN = re.compile(r"\b[\w-]+\b", re.UNICODE)
_EMPTY_FACTS = RepoFacts(repo="", language="")


def canonical_content(content: str) -> str:
    return content.replace("\r\n", "\n").replace("\r", "\n").strip()


def format_section_ref(section_id: str) -> str:
    match = _SECTION_REF_PATTERN.fullmatch(section_id.strip())
    if match is None:
        return section_id
    return f"Bab {match.group(1)}"


def content_hash(content: str) -> str:
    digest = hashlib.sha256(canonical_content(content).encode("utf-8")).hexdigest()
    return f"sha256:{digest}"


def strip_clarification_block(content: str) -> str:
    normalized = canonical_content(content)
    marker = f"\n{CLARIFICATION_HEADING}"
    index = normalized.find(marker)
    if index == -1 and normalized.startswith(CLARIFICATION_HEADING):
        return ""
    if index == -1:
        return normalized
    return normalized[:index].rstrip()


def _finding(code: str, severity: AuditSeverity, message: str) -> dict[str, str]:
    return {"code": code, "severity": severity.value, "message": message}


def deterministic_findings(
    section_id: str,
    content: str,
    requirements: Sequence[ArtifactRequirement],
    metrics: ProjectMetrics | None,
    has_facts: bool,
) -> list[dict[str, str]]:
    del section_id
    normalized = canonical_content(content)
    generated = strip_clarification_block(normalized)
    findings: list[dict[str, str]] = []

    if not generated:
        findings.append(_finding("EMPTY", AuditSeverity.ERROR, "Bagian masih kosong."))
    else:
        words = len(_WORD_PATTERN.findall(generated))
        if words < MIN_SECTION_WORDS:
            findings.append(
                _finding(
                    "TOO_SHORT",
                    AuditSeverity.ERROR,
                    f"Bagian terlalu pendek ({words} kata, minimal {MIN_SECTION_WORDS}).",
                )
            )
        if _PLACEHOLDER_PATTERN.search(generated):
            findings.append(
                _finding(
                    "PLACEHOLDER",
                    AuditSeverity.ERROR,
                    "Masih ada penanda TODO, TBD, (EMPTY), atau lorem ipsum.",
                )
            )

    validation = validate_artifacts(generated, requirements)
    table_requirements = [item for item in requirements if item.kind == "table"]
    mermaid_requirements = [item for item in requirements if item.kind == "mermaid"]
    for requirement in table_requirements[validation.table_count :]:
        findings.append(
            _finding(
                "MISSING_TABLE",
                AuditSeverity.ERROR,
                f"{requirement.label} belum ada.",
            )
        )
    for requirement in mermaid_requirements[validation.diagram_count :]:
        findings.append(
            _finding(
                "MISSING_MERMAID",
                AuditSeverity.ERROR,
                f"{requirement.label} belum ada.",
            )
        )
    for invalid in validation.invalid:
        findings.append(
            _finding(
                "INVALID_MERMAID",
                AuditSeverity.ERROR,
                f"Blok Mermaid tidak valid: {invalid}.",
            )
        )

    if metrics is None:
        findings.append(
            _finding(
                "NO_METRICS",
                AuditSeverity.WARNING,
                "Metrik bisnis belum tersedia; klaim angka tidak diverifikasi otomatis.",
            )
        )
    else:
        for claim in validate_numeric_claims(generated, _EMPTY_FACTS, metrics):
            findings.append(
                _finding(
                    "UNSUPPORTED_NUMBER",
                    AuditSeverity.ERROR,
                    f"Klaim angka {claim} tidak didukung metrik bisnis.",
                )
            )

    if not has_facts:
        findings.append(
            _finding(
                "NO_REPO_FACTS",
                AuditSeverity.WARNING,
                "Fakta repositori tidak tersedia; klaim teknis tidak dapat diverifikasi.",
            )
        )

    return findings


def classify_autonomy_mode(score: float) -> AutonomyMode:
    if score > 90.0:
        return AutonomyMode.AUTOMATE
    if score >= 70.0:
        return AutonomyMode.AUGMENT
    return AutonomyMode.NEEDS_INPUT


def build_section_audit(
    section_id: str,
    content: str,
    score: float,
    review_note: str,
    findings: list[dict[str, str]] | list[AuditFinding],
    now: datetime,
) -> SectionAudit:
    normalized_findings = [
        finding if isinstance(finding, AuditFinding) else AuditFinding.model_validate(finding)
        for finding in findings
    ]
    has_error = any(finding.severity == AuditSeverity.ERROR for finding in normalized_findings)
    bounded_score = max(0.0, min(100.0, score))
    return SectionAudit(
        section_id=section_id,
        status="FAILED" if has_error or bounded_score < 70.0 else "PASSED",
        score=bounded_score,
        mode=classify_autonomy_mode(bounded_score),
        review_note=review_note.strip(),
        findings=normalized_findings,
        content_hash=content_hash(content),
        checked_at=now.astimezone(UTC),
    )


def _audit_value(audit: SectionAudit | dict[str, object] | None, key: str) -> object:
    if audit is None:
        return None
    if isinstance(audit, SectionAudit):
        return getattr(audit, key)
    return audit.get(key)


def is_audit_fresh(audit: SectionAudit | dict[str, object] | None, content: str) -> bool:
    stored_hash = _audit_value(audit, "content_hash")
    return isinstance(stored_hash, str) and stored_hash == content_hash(content)


def audit_gate_failures(
    sections: Sequence[tuple[str, str, SectionAudit | dict[str, object] | None]],
) -> list[str]:
    failures: list[str] = []
    for section_id, content, audit in sections:
        status = _audit_value(audit, "status")
        if audit is None or status != "PASSED" or not is_audit_fresh(audit, content):
            failures.append(section_id)
    return failures
