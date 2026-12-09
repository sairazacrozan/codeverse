from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator
import re

GITHUB_OWNER_RE = re.compile(r"^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$")
GITHUB_REPO_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
BRANCH_RE = re.compile(r"^[a-zA-Z0-9._/\-]+$")

MAX_CONTEXT_FILES = 12
MAX_TOTAL_CONTEXT_CHARS = 70_000


class RepositoryInfo(BaseModel):
    owner: str = Field(..., min_length=1, max_length=39)
    name: str = Field(..., min_length=1, max_length=100)
    default_branch: str = Field(default="main", min_length=1, max_length=150)
    description: str = Field(default="", max_length=1000)
    primary_language: Optional[str] = Field(default=None, max_length=80)

    @field_validator("owner")
    @classmethod
    def validate_owner(cls, value: str) -> str:
        if not GITHUB_OWNER_RE.match(value):
            raise ValueError("Invalid GitHub repository owner identifier.")
        return value

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        if value in {".", ".."} or not GITHUB_REPO_RE.match(value):
            raise ValueError("Invalid GitHub repository name.")
        return value

    @field_validator("default_branch")
    @classmethod
    def validate_branch(cls, value: str) -> str:
        if ".." in value or not BRANCH_RE.match(value):
            raise ValueError("Invalid branch identifier.")
        return value


class ContextFile(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)
    language: str = Field(default="Plain Text", max_length=60)
    start_line: int = Field(default=1, ge=1, le=500_000)
    end_line: int = Field(default=1, ge=1, le=500_000)
    content: str = Field(..., min_length=0, max_length=20_000)
    reason: str = Field(default="Retrieved repository context", max_length=240)

    @field_validator("path")
    @classmethod
    def validate_path(cls, value: str) -> str:
        if value.startswith("/") or ".." in value.split("/"):
            raise ValueError("Invalid repository file path.")
        return value

    @model_validator(mode="after")
    def validate_line_order(self) -> "ContextFile":
        if self.end_line < self.start_line:
            raise ValueError("end_line must be greater than or equal to start_line.")
        return self


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=4000)


class DependencySummary(BaseModel):
    files_analyzed: int = Field(default=0, ge=0)
    internal_dependencies: int = Field(default=0, ge=0)
    external_packages: list[str] = Field(default_factory=list, max_length=40)
    top_imported_files: list[str] = Field(default_factory=list, max_length=12)
    circular_dependencies: list[str] = Field(default_factory=list, max_length=10)
    selected_file_imports: list[str] = Field(default_factory=list, max_length=30)
    selected_file_dependents: list[str] = Field(default_factory=list, max_length=30)
    selected_file_symbols: list[str] = Field(default_factory=list, max_length=30)


class AssistantRequest(BaseModel):
    repository: RepositoryInfo
    action: Literal["qa", "explain", "review", "refactor", "overview"] = "qa"
    question: str = Field(..., min_length=1, max_length=2000)
    selected_file: Optional[str] = Field(default=None, max_length=500)
    context_files: list[ContextFile] = Field(default_factory=list, max_length=MAX_CONTEXT_FILES)
    dependency_summary: Optional[DependencySummary] = None
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)

    @field_validator("question")
    @classmethod
    def validate_question_not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Question cannot be empty.")
        return stripped

    @model_validator(mode="after")
    def validate_total_context_budget(self) -> "AssistantRequest":
        total_chars = sum(len(f.content) for f in self.context_files)
        if total_chars > MAX_TOTAL_CONTEXT_CHARS:
            raise ValueError(
                f"Total retrieved context size ({total_chars} chars) exceeds the {MAX_TOTAL_CONTEXT_CHARS} character limit."
            )
        return self


class SourceReference(BaseModel):
    file_path: str
    line_range: str
    reason: str


class AssistantResponse(BaseModel):
    answer: str
    references: list[SourceReference]
    action: str
    provider: str
    model: str
    retrieved_files: list[str]
