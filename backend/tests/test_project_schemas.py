from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from app.schemas.project import (
    AutonomyMode,
    BusinessSectionOutput,
    ProjectOutputs,
    ProjectResult,
    SecurityReport,
    TemplateType,
)
from app.schemas.projects import (
    CreateProjectRequest,
    JobStatus,
    JobStatusResponse,
    JobStep,
    ProjectDetail,
    ProjectListResponse,
    ProjectSummary,
    ReadmeDraftResponse,
    UpdateReadmeDraftRequest,
    UpdateSectionDraftRequest,
)


def _project_result() -> ProjectResult:
    return ProjectResult(
        job_id="job_98765abc",
        status="COMPLETED",
        overall_confidence=88.5,
        autonomy_mode=AutonomyMode.AUGMENT,
        security_report=SecurityReport(scanned_files_count=24),
        audio_transcript="Transkrip contoh",
        outputs=ProjectOutputs(
            technical_readme="# ProyekRapi AI",
            business_sections=[
                BusinessSectionOutput(
                    section_id="sec_1",
                    title="Bab 1: Latar Belakang",
                    content="Latar belakang",
                    confidence_score=95.0,
                    mode=AutonomyMode.AUTOMATE,
                )
            ],
        ),
    )


def _project_summary() -> ProjectSummary:
    return ProjectSummary(
        id="123e4567-e89b-12d3-a456-426614174000",
        title="ProyekRapi AI",
        repo_url="https://github.com/octocat/Hello-World",
        template_type=TemplateType.GEMASTIK,
        status=JobStatus.RUNNING,
        updated_at=datetime(2026, 12, 12, 12, 0, tzinfo=UTC),
    )


def test_job_status_values_are_uppercase() -> None:
    assert [status.value for status in JobStatus] == [
        "QUEUED",
        "RUNNING",
        "COMPLETED",
        "FAILED",
    ]


def test_job_step_values_follow_pipeline_order() -> None:
    assert [step.value for step in JobStep] == [
        "QUEUED",
        "SCANNING",
        "TRANSCRIBING",
        "FILTERING",
        "EMBEDDING",
        "RETRIEVING",
        "GENERATING_README",
        "GENERATING_SECTIONS",
        "VERIFYING",
        "PERSISTING",
        "COMPLETED",
        "FAILED",
    ]


def test_create_project_request_requires_repo_url_and_template() -> None:
    with pytest.raises(ValidationError):
        CreateProjectRequest(template_type=TemplateType.GEMASTIK)
    with pytest.raises(ValidationError):
        CreateProjectRequest(repo_url="https://github.com/octocat/Hello-World")
    with pytest.raises(ValidationError):
        CreateProjectRequest(repo_url="", template_type=TemplateType.GEMASTIK)
    with pytest.raises(ValidationError):
        CreateProjectRequest(
            repo_url="https://github.com/octocat/Hello-World",
            template_type="gemastik",
        )


def test_create_project_request_defaults_and_metrics() -> None:
    request = CreateProjectRequest(
        repo_url="https://github.com/octocat/Hello-World",
        template_type=TemplateType.NASA_SPACE_APPS,
    )
    assert request.text_notes == ""
    assert request.allowed_folders == ""
    assert request.metrics is None

    with_metrics = CreateProjectRequest(
        repo_url="https://github.com/octocat/Hello-World",
        template_type=TemplateType.GEMASTIK,
        text_notes="Catatan",
        allowed_folders="src,app",
        metrics={
            "target_users": "UMKM",
            "problem": "Manual",
            "solution": "Otomatis",
            "impact_metrics": [{"value": 12.5, "unit": "%", "source": "survei"}],
            "competitors": ["Contoh"],
            "assumptions": ["Belum divalidasi"],
        },
    )
    assert with_metrics.metrics is not None
    assert with_metrics.metrics.target_users == "UMKM"
    assert with_metrics.metrics.impact_metrics[0].value == 12.5
    assert with_metrics.model_dump(mode="json")["template_type"] == "GEMASTIK"


def test_job_status_response_contract_and_progress_bounds() -> None:
    response = JobStatusResponse(
        job_id="job_98765abc",
        project_id="123e4567-e89b-12d3-a456-426614174000",
        status=JobStatus.RUNNING,
        step=JobStep.GENERATING_SECTIONS,
        progress=60,
        error_code=None,
        message=None,
        result_available=False,
    )
    dumped = response.model_dump(mode="json")
    assert dumped["status"] == "RUNNING"
    assert dumped["step"] == "GENERATING_SECTIONS"
    assert dumped["progress"] == 60
    assert dumped["result_available"] is False

    with pytest.raises(ValidationError):
        JobStatusResponse(
            job_id="job_98765abc",
            project_id="123e4567-e89b-12d3-a456-426614174000",
            status=JobStatus.QUEUED,
            step=JobStep.QUEUED,
            progress=101,
            result_available=False,
        )
    with pytest.raises(ValidationError):
        JobStatusResponse(
            job_id="job_98765abc",
            project_id="123e4567-e89b-12d3-a456-426614174000",
            status=JobStatus.QUEUED,
            step=JobStep.QUEUED,
            progress=-1,
            result_available=False,
        )
    with pytest.raises(ValidationError):
        JobStatusResponse(
            job_id="job_98765abc",
            project_id="123e4567-e89b-12d3-a456-426614174000",
            status=JobStatus.QUEUED,
            step="scanning",
            progress=0,
            result_available=False,
        )


def test_project_summary_serializes_enums_and_timestamp() -> None:
    dumped = _project_summary().model_dump(mode="json")
    assert dumped["template_type"] == "GEMASTIK"
    assert dumped["status"] == "RUNNING"
    assert dumped["updated_at"] == "2026-12-12T12:00:00Z"

    with pytest.raises(ValidationError):
        ProjectSummary(
            id="123e4567-e89b-12d3-a456-426614174000",
            repo_url="https://github.com/octocat/Hello-World",
            template_type=TemplateType.GEMASTIK,
            status=JobStatus.RUNNING,
            updated_at=datetime(2026, 12, 12, 12, 0, tzinfo=UTC),
        )


def test_project_list_response_pagination_contract() -> None:
    response = ProjectListResponse(items=[_project_summary()], total=1)
    dumped = response.model_dump(mode="json")
    assert dumped["total"] == 1
    assert dumped["items"][0]["id"] == "123e4567-e89b-12d3-a456-426614174000"

    assert ProjectListResponse(total=0).model_dump(mode="json") == {"items": [], "total": 0}

    with pytest.raises(ValidationError):
        ProjectListResponse(items=[], total=-1)


def test_project_detail_requires_summary_and_result() -> None:
    detail = ProjectDetail(
        summary=_project_summary(),
        result=_project_result(),
        section_drafts={"sec_1": "Draf bagian"},
        section_versions={"sec_1": 2},
        readme_draft="# ProyekRapi AI",
        readme_version=4,
        metrics={"duration_ms": 900},
    )
    dumped = detail.model_dump(mode="json")
    assert dumped["summary"]["status"] == "RUNNING"
    assert dumped["result"]["autonomy_mode"] == "AUGMENT"
    assert dumped["section_drafts"] == {"sec_1": "Draf bagian"}
    assert dumped["section_versions"] == {"sec_1": 2}
    assert dumped["readme_draft"] == "# ProyekRapi AI"
    assert dumped["readme_version"] == 4
    assert dumped["metrics"] == {"duration_ms": 900}

    assert (
        ProjectDetail(summary=_project_summary(), result=_project_result()).section_versions == {}
    )

    with pytest.raises(ValidationError):
        ProjectDetail(summary=_project_summary())
    with pytest.raises(ValidationError):
        ProjectDetail(result=_project_result())


def test_update_section_draft_request_requires_content_and_version() -> None:
    request = UpdateSectionDraftRequest(content="Teks final", version=2)
    assert request.model_dump(mode="json") == {"content": "Teks final", "version": 2}

    with pytest.raises(ValidationError):
        UpdateSectionDraftRequest(version=1)
    with pytest.raises(ValidationError):
        UpdateSectionDraftRequest(content="Teks final")
    with pytest.raises(ValidationError):
        UpdateSectionDraftRequest(content="Teks final", version=-1)


def test_readme_draft_request_and_response_require_version() -> None:
    request = UpdateReadmeDraftRequest(content="# README", version=3)
    assert request.model_dump(mode="json") == {"content": "# README", "version": 3}
    assert ReadmeDraftResponse(content="# README", version=4).model_dump(mode="json") == {
        "content": "# README",
        "version": 4,
    }

    with pytest.raises(ValidationError):
        UpdateReadmeDraftRequest(content="# README")
    with pytest.raises(ValidationError):
        UpdateReadmeDraftRequest(content="# README", version=-1)
    with pytest.raises(ValidationError):
        ReadmeDraftResponse(content="# README", version=-1)
