from enum import StrEnum

from pydantic import BaseModel, Field

from app.core.exceptions import ErrorCode


class TemplateType(StrEnum):
    GEMASTIK = "GEMASTIK"
    NASA_SPACE_APPS = "NASA_SPACE_APPS"
    CLIENT_HANDOVER = "CLIENT_HANDOVER"


class AutonomyMode(StrEnum):
    AUTOMATE = "AUTOMATE"
    AUGMENT = "AUGMENT"
    NEEDS_INPUT = "NEEDS_INPUT"


class SecurityReport(BaseModel):
    scanned_files_count: int = Field(ge=0)
    blocked_sensitive_files: list[str] = Field(default_factory=list)
    safe_files: list[str] = Field(default_factory=list)


class BusinessSectionOutput(BaseModel):
    section_id: str
    title: str
    content: str
    confidence_score: float = Field(ge=0.0, le=100.0)
    mode: AutonomyMode
    review_note: str | None = None


class ProjectOutputs(BaseModel):
    technical_readme: str
    business_sections: list[BusinessSectionOutput]
    work_title: str = ""


class ProjectResult(BaseModel):
    job_id: str
    status: str = "COMPLETED"
    overall_confidence: float = Field(ge=0.0, le=100.0)
    autonomy_mode: AutonomyMode
    security_report: SecurityReport
    audio_transcript: str | None = None
    outputs: ProjectOutputs


class GenerateProjectResponse(ProjectResult):
    pass


class ExportBusinessSection(BaseModel):
    section_id: str
    title: str
    content: str


class ExportProjectRequest(BaseModel):
    job_id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    template_type: TemplateType
    project_title: str = Field(min_length=1)
    technical_readme: str
    business_sections: list[ExportBusinessSection] = Field(min_length=1)


class DownloadUrls(BaseModel):
    pdf_url: str
    readme_url: str
    pdf_filename: str = ""
    readme_filename: str = ""


class ExportProjectResponse(BaseModel):
    download_urls: DownloadUrls


class ErrorResponse(BaseModel):
    error_code: ErrorCode
    message: str
