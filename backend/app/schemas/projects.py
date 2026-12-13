import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field

from app.schemas.audit import SectionAudit
from app.schemas.metrics import ProjectMetrics
from app.schemas.project import ProjectResult, TemplateType


class JobStatus(StrEnum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class JobStep(StrEnum):
    QUEUED = "QUEUED"
    SCANNING = "SCANNING"
    TRANSCRIBING = "TRANSCRIBING"
    FILTERING = "FILTERING"
    EMBEDDING = "EMBEDDING"
    RETRIEVING = "RETRIEVING"
    GENERATING_README = "GENERATING_README"
    GENERATING_SECTIONS = "GENERATING_SECTIONS"
    VERIFYING = "VERIFYING"
    PERSISTING = "PERSISTING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class CreateProjectRequest(BaseModel):
    repo_url: str = Field(min_length=1, max_length=2048)
    template_type: TemplateType
    text_notes: str = ""
    allowed_folders: str = ""
    metrics: ProjectMetrics | None = None


class CreateProjectResponse(BaseModel):
    job_id: str
    project_id: str
    status: JobStatus


class SectionDraftResponse(BaseModel):
    section_id: str
    content: str
    version: int = Field(ge=0)


class JobStatusResponse(BaseModel):
    job_id: str
    project_id: str
    status: JobStatus
    step: JobStep
    progress: int = Field(ge=0, le=100)
    error_code: str | None = None
    message: str | None = None
    result_available: bool


class ProjectSummary(BaseModel):
    id: str
    title: str
    repo_url: str
    template_type: TemplateType
    status: JobStatus
    updated_at: datetime
    job_id: uuid.UUID | None = None


class ProjectListResponse(BaseModel):
    items: list[ProjectSummary] = Field(default_factory=list)
    total: int = Field(ge=0)


class ProjectDetail(BaseModel):
    summary: ProjectSummary
    result: ProjectResult
    section_drafts: dict[str, str] = Field(default_factory=dict)
    section_versions: dict[str, int] = Field(default_factory=dict)
    readme_draft: str = ""
    readme_version: int = Field(default=0, ge=0)
    metrics: dict[str, object] | None = None
    business_metrics: ProjectMetrics | None = None
    section_audits: dict[str, SectionAudit] = Field(default_factory=dict)
    section_contexts: dict[str, str] = Field(default_factory=dict)


class UpdateSectionDraftRequest(BaseModel):
    content: str
    version: int = Field(ge=0)


class UpdateReadmeDraftRequest(BaseModel):
    content: str
    version: int = Field(ge=0)


class ReadmeDraftResponse(BaseModel):
    content: str
    version: int = Field(ge=0)


class UpdateSectionContextRequest(BaseModel):
    context: str


class SectionContextResponse(BaseModel):
    section_id: str
    context: str


class RewriteSectionResponse(BaseModel):
    section_id: str
    content: str
