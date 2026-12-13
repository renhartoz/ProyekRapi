from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.project import AutonomyMode


class AuditSeverity(StrEnum):
    ERROR = "error"
    WARNING = "warning"


class AuditFinding(BaseModel):
    code: str
    severity: AuditSeverity
    message: str


class SectionAudit(BaseModel):
    section_id: str
    status: Literal["PASSED", "FAILED"]
    score: float = Field(ge=0.0, le=100.0)
    mode: AutonomyMode
    review_note: str = ""
    findings: list[AuditFinding] = Field(default_factory=list)
    content_hash: str
    checked_at: datetime
    fresh: bool = True


class ProjectAuditRequest(BaseModel):
    section_ids: list[str] | None = None


class ProjectAuditResponse(BaseModel):
    sections: list[SectionAudit] = Field(default_factory=list)
