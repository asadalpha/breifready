"""Strict Pydantic v2 schemas for internal LLM extraction and verified API responses."""

from datetime import datetime
from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Dimension(str, Enum):
    DELIVERABLES = "deliverables"
    FEATURES = "features"
    CONSTRAINTS = "constraints"
    DATES = "dates"
    RESPONSIBILITIES = "responsibilities"


class ItemStatus(str, Enum):
    CONFIRMED = "confirmed"
    UNCLEAR = "unclear"
    MISSING = "missing"


class QuestionPriority(str, Enum):
    BLOCKER = "blocker"
    SCOPE = "scope"
    LOGISTICS = "logistics"


class ScopeType(str, Enum):
    WEBSITE = "website"
    APP_OR_TOOL = "app_or_tool"
    AUTOMATION = "automation"
    BRAND_DESIGN = "brand_design"
    GENERAL = "general"


# ---------------------------------------------------------------------------
# Internal LLM Extraction Contract (never returned directly to client)
# ---------------------------------------------------------------------------


class RawExtractedItem(BaseModel):
    """Single requirement/gap candidate emitted by the open-weight LLM."""

    model_config = ConfigDict(extra="forbid")

    dimension: Dimension
    field_key: Optional[str] = Field(
        default=None,
        description=(
            "Optional canonical slot: core_deliverable, page_count, features, "
            "visual_style, timeline, budget, content_owner, hosting_domain, "
            "revisions, definition_of_done"
        ),
    )
    label: str = Field(min_length=2, max_length=120)
    summary: str = Field(min_length=2, max_length=400)
    status: ItemStatus
    verbatim_quote: Optional[str] = Field(
        default=None,
        description="Exact contiguous substring from client message. Required for confirmed/unclear.",
    )
    reason: Optional[str] = Field(default=None, max_length=300)


class RawQuestionItem(BaseModel):
    """Candidate clarifying question suggested by the LLM."""

    model_config = ConfigDict(extra="forbid")

    priority: QuestionPriority
    question: str = Field(min_length=8, max_length=260)
    related_label: str = Field(min_length=1, max_length=120)


class RawLLMExtraction(BaseModel):
    """Strict structured output payload expected from OpenRouter."""

    model_config = ConfigDict(extra="forbid")

    scope_type: ScopeType = Field(default=ScopeType.GENERAL)
    items: list[RawExtractedItem] = Field(default_factory=list, max_length=40)
    suggested_questions: list[RawQuestionItem] = Field(default_factory=list, max_length=10)


# ---------------------------------------------------------------------------
# Verified Public API Contract
# ---------------------------------------------------------------------------


class QuoteSpan(BaseModel):
    """Verified character-indexed quote pointing directly into raw_text."""

    quote: str
    start_char: int = Field(ge=0)
    end_char: int = Field(gt=0)
    match_type: Literal["exact", "normalized"]


class FindingItem(BaseModel):
    """Verified requirement, ambiguity, or missing decision shown to the user."""

    id: str
    dimension: Dimension
    field_key: Optional[str] = None
    label: str
    value: str
    status: ItemStatus
    reason: Optional[str] = None
    quote_span: Optional[QuoteSpan] = None
    source: Literal["model", "lexicon", "rule_fallback", "user"]
    downgraded_from: Optional[ItemStatus] = None
    downgrade_note: Optional[str] = None
    user_note: Optional[str] = None


class DeliverableChecklistItem(BaseModel):
    """Checkable deliverable derived strictly from Confirmed findings."""

    id: str
    finding_id: str
    title: str
    checked: bool = False


class ScopedBriefField(BaseModel):
    """Dynamic brief field tailored to the detected ScopeType."""

    key: str
    label: str
    value: str = "To be confirmed"


class DraftBrief(BaseModel):
    """Synchronized draft brief where unresolved fields default to 'To be confirmed'."""

    scope_type: ScopeType = ScopeType.GENERAL
    scope_label: str = "General Scope"
    summary: str
    core_deliverable: str = "To be confirmed"
    pages: str = "To be confirmed"
    timeline: str = "To be confirmed"
    budget: str = "To be confirmed"
    content_owner: str = "To be confirmed"
    hosting_owner: str = "To be confirmed"
    definition_of_done: str = "To be confirmed"
    scoped_fields: list[ScopedBriefField] = Field(default_factory=list)
    deliverables_checklist: list[DeliverableChecklistItem] = Field(default_factory=list)
    confirmed_constraints: list[str] = Field(default_factory=list)
    confirmed_responsibilities: list[str] = Field(default_factory=list)


class ClientQuestion(BaseModel):
    """Severity-ranked, plain-English clarifying question for the client."""

    id: str
    priority: QuestionPriority
    rank: int = Field(ge=1)
    question: str
    linked_item_ids: list[str] = Field(default_factory=list)
    resolved: bool = False


class AnalysisMeta(BaseModel):
    """Non-PII execution metadata and grounding counts."""

    analysis_ms: int = Field(ge=0)
    model_id: str
    used_fallback: bool
    schema_retry_count: int = Field(ge=0)
    total_findings: int = Field(ge=0)
    confirmed_count: int = Field(ge=0)
    unclear_count: int = Field(ge=0)
    missing_count: int = Field(ge=0)
    quotes_verified_count: int = Field(ge=0)
    quotes_downgraded_count: int = Field(ge=0)


class AnalyzeRequest(BaseModel):
    """Input payload for POST /api/v1/analyze."""

    text: str = Field(min_length=1, max_length=10000)
    preset_id: Optional[str] = Field(default=None, max_length=50)

    @field_validator("text")
    @classmethod
    def validate_non_whitespace_and_no_nul(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("Input must not contain NUL characters.")
        if not value.strip():
            raise ValueError("Client message must contain non-whitespace text.")
        return value


class AnalysisResult(BaseModel):
    """Full verified analysis response returned by /api/v1/analyze."""

    schema_version: Literal["1.0"] = "1.0"
    raw_text: str
    findings: list[FindingItem]
    draft_brief: DraftBrief
    questions: list[ClientQuestion]
    meta: AnalysisMeta


# ---------------------------------------------------------------------------
# Opt-in Saved Brief Snapshot Schemas (NeonDB)
# ---------------------------------------------------------------------------


class SaveBriefRequest(BaseModel):
    """Payload for persisting a reviewed brief snapshot to NeonDB."""

    title: str = Field(default="Untitled Brief Review", min_length=1, max_length=160)
    raw_text: str = Field(min_length=1, max_length=10000)
    findings: list[FindingItem]
    draft_brief: DraftBrief
    questions: list[ClientQuestion]
    source_meta: dict = Field(default_factory=dict)
    expires_in_days: Optional[int] = Field(default=30, ge=1, le=365)


class UpdateBriefRequest(BaseModel):
    """Payload for updating an existing saved brief snapshot."""

    title: Optional[str] = Field(default=None, min_length=1, max_length=160)
    findings: Optional[list[FindingItem]] = None
    draft_brief: Optional[DraftBrief] = None
    questions: Optional[list[ClientQuestion]] = None
    change_summary: str = Field(default="Updated brief review", min_length=1, max_length=240)


class BriefSnapshotResponse(BaseModel):
    """Saved brief snapshot returned by /api/v1/briefs/{slug}."""

    id: str
    slug: str
    title: str
    raw_text: str
    findings: list[FindingItem]
    draft_brief: DraftBrief
    questions: list[ClientQuestion]
    can_edit: bool
    owner_user_id: Optional[str] = None
    expires_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class SaveBriefResponse(BaseModel):
    """Response returned upon creating a saved brief snapshot."""

    id: str
    slug: str
    share_url: str
    edit_token: str
    expires_at: Optional[datetime] = None


class BriefListItem(BaseModel):
    """Summary item for an authenticated user's saved briefs."""

    id: str
    slug: str
    title: str
    scope_label: str = "General Scope"
    core_deliverable: str
    confirmed_count: int
    unclear_count: int
    missing_count: int
    created_at: datetime
    updated_at: datetime


class SampleRequest(BaseModel):
    """Built-in sample client message."""

    id: str
    title: str
    channel: str
    text: str
    description: str
