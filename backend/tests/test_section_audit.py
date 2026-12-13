from datetime import UTC, datetime

from app.core.template_specs import get_template_spec
from app.schemas.facts import RepoFacts
from app.schemas.metrics import ImpactMetric, ProjectMetrics
from app.schemas.project import TemplateType
from app.services.section_audit import (
    audit_gate_failures,
    build_section_audit,
    content_hash,
    deterministic_findings,
    format_section_ref,
    is_audit_fresh,
    strip_clarification_block,
)

_SPEC = get_template_spec(TemplateType.GEMASTIK)
_SECTION_5 = next(section for section in _SPEC.sections if section.section_id == "sec_5")
_FACTS = RepoFacts(repo="acme/demo", language="Python")
_METRICS = ProjectMetrics(
    target_users="tim engineering",
    impact_metrics=[ImpactMetric(value=30, unit="%")],
)
_LONG_CONTENT = "Kalimat bukti proyek. " * 80


def _codes(findings: list[dict[str, str]]) -> set[str]:
    return {finding["code"] for finding in findings}


def test_content_hash_normalizes_line_endings_and_whitespace() -> None:
    assert content_hash("  a\r\nb  ") == content_hash("a\nb")


def test_strip_clarification_block_keeps_generated_content() -> None:
    content = "Isi asli.\n\n### Klarifikasi\n\nTambahan pengguna."
    assert strip_clarification_block(content) == "Isi asli."


def test_empty_content_is_an_error() -> None:
    findings = deterministic_findings("sec_5", "   ", _SECTION_5.required_artifacts, _METRICS, True)
    assert "EMPTY" in _codes(findings)
    assert findings[0]["severity"] == "error"


def test_short_content_is_an_error() -> None:
    findings = deterministic_findings(
        "sec_5", "Terlalu pendek.", _SECTION_5.required_artifacts, _METRICS, True
    )
    assert "TOO_SHORT" in _codes(findings)


def test_placeholder_is_an_error() -> None:
    findings = deterministic_findings(
        "sec_5", f"{_LONG_CONTENT}\nTODO isi tabel.", _SECTION_5.required_artifacts, _METRICS, True
    )
    assert "PLACEHOLDER" in _codes(findings)


def test_missing_required_tables_are_errors() -> None:
    findings = deterministic_findings(
        "sec_5", _LONG_CONTENT, _SECTION_5.required_artifacts, _METRICS, True
    )
    assert "MISSING_TABLE" in _codes(findings)


def test_unsupported_number_is_an_error_outside_clarification() -> None:
    content = f"{_LONG_CONTENT}\nPeningkatan 77% terukur."
    requirements = ()
    findings = deterministic_findings("sec_5", content, requirements, _METRICS, True)
    assert "UNSUPPORTED_NUMBER" in _codes(findings)

    clarification = f"{_LONG_CONTENT}\n\n### Klarifikasi\n\nPeningkatan 77% terukur."
    findings = deterministic_findings("sec_5", clarification, requirements, _METRICS, True)
    assert "UNSUPPORTED_NUMBER" not in _codes(findings)


def test_missing_facts_and_metrics_are_warnings() -> None:
    findings = deterministic_findings("sec_5", _LONG_CONTENT, (), None, False)
    codes = _codes(findings)
    assert "NO_REPO_FACTS" in codes
    assert "NO_METRICS" in codes
    assert all(finding["severity"] == "warning" for finding in findings)


def test_build_section_audit_passes_only_without_errors_and_score_at_least_70() -> None:
    now = datetime.now(UTC)
    passed = build_section_audit("sec_5", _LONG_CONTENT, 82.0, "Baik.", [], now)
    failed = build_section_audit(
        "sec_5",
        _LONG_CONTENT,
        95.0,
        "",
        [{"code": "MISSING_TABLE", "severity": "error", "message": "Tabel hilang."}],
        now,
    )

    assert passed.status == "PASSED"
    assert passed.mode.value == "AUGMENT"
    assert failed.status == "FAILED"


def test_is_audit_fresh_compares_hash() -> None:
    hash_value = content_hash("Isi.")
    audit = {"content_hash": hash_value}
    assert is_audit_fresh(audit, "Isi.") is True
    assert is_audit_fresh(audit, "Isi lain.") is False
    assert is_audit_fresh(None, "Isi.") is False


def test_audit_gate_reports_missing_stale_and_failed_sections() -> None:
    content = "Isi."
    fresh = build_section_audit("sec_1", content, 88.0, "", [], datetime.now(UTC)).model_dump(
        mode="json"
    )
    stale = {**fresh, "content_hash": content_hash("Versi lama.")}
    failed = {
        **fresh,
        "status": "FAILED",
        "findings": [{"code": "EMPTY", "severity": "error", "message": "Kosong."}],
    }

    assert audit_gate_failures([]) == []
    assert audit_gate_failures([("sec_1", content, fresh)]) == []
    assert audit_gate_failures([("sec_1", content, stale)]) == ["sec_1"]
    assert audit_gate_failures([("sec_1", content, failed)]) == ["sec_1"]
    assert audit_gate_failures([("sec_1", content, None)]) == ["sec_1"]


def test_format_section_ref_uses_bab_labels() -> None:
    assert format_section_ref("sec_1") == "Bab 1"
    assert format_section_ref("sec_12") == "Bab 12"
    assert format_section_ref("custom") == "custom"
