from pydantic import BaseModel, Field


class EndpointFact(BaseModel):
    method: str
    path: str
    source: str


class CommitFact(BaseModel):
    sha: str
    message: str
    author: str
    date: str


class TestFacts(BaseModel):
    files: int = Field(default=0, ge=0)
    frameworks: list[str] = Field(default_factory=list)


class SecurityFacts(BaseModel):
    safe_files_count: int = Field(default=0, ge=0)
    blocked_files_count: int = Field(default=0, ge=0)


class RepoFacts(BaseModel):
    repo: str
    language: str
    topics: list[str] = Field(default_factory=list)
    file_count: int = Field(default=0, ge=0)
    safe_files: list[str] = Field(default_factory=list)
    blocked_files: list[str] = Field(default_factory=list)
    tree_summary: dict[str, int] = Field(default_factory=dict)
    languages: dict[str, int] = Field(default_factory=dict)
    tech_stack: list[str] = Field(default_factory=list)
    endpoints: list[EndpointFact] = Field(default_factory=list)
    tests: TestFacts = Field(default_factory=TestFacts)
    deployment: list[str] = Field(default_factory=list)
    commits: list[CommitFact] = Field(default_factory=list)
    security: SecurityFacts = Field(default_factory=SecurityFacts)
    env_vars: list[str] = Field(default_factory=list)
