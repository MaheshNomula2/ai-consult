from __future__ import annotations
from pydantic import BaseModel, Field


class QueryRequest(BaseModel):
    question: str = Field(min_length=3, max_length=4000)
    top_k: int = Field(default=5, ge=1, le=12)
    context: dict[str, str] = Field(default_factory=dict)


class Source(BaseModel):
    title: str
    url: str
    section: str = ""
    relevance: float
    image_context: list[str] = Field(default_factory=list)


class QueryResponse(BaseModel):
    answer: str
    status: str
    sources: list[Source]
    confidence: float | None = None
    needs_human: bool = False
    mode: str


class EscalationRequest(BaseModel):
    question: str = Field(min_length=3, max_length=4000)
    reason: str = Field(min_length=3, max_length=1000)
    evidence: list[dict] = Field(default_factory=list)


class ResolveEscalationRequest(BaseModel):
    expert_answer: str = Field(min_length=3, max_length=10000)
    reviewed_by: str = Field(min_length=2, max_length=200)
    expires_at: str | None = None


class ScopeRequest(BaseModel):
    project_id: str = Field(min_length=1, max_length=120)
    transcript_id: str = Field(min_length=1, max_length=120)
    transcript: str = Field(min_length=20, max_length=200000)
    follow_up: bool = False
    approved_baseline_id: int | None = None
    change_log: dict | None = None


class ScopeApprovalRequest(BaseModel):
    reviewed_by: str = Field(min_length=2, max_length=200)


class AuditRequest(BaseModel):
    kind: str = Field(min_length=1, max_length=50)
    payload: dict
