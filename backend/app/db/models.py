"""SQLAlchemy 2.0 ORM models for BriefReady on NeonDB Postgres."""

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Declarative base for all BriefReady models."""


class BriefSnapshot(Base):
    """Opt-in saved and shareable brief review snapshot."""

    __tablename__ = "brief_snapshots"
    __table_args__ = (
        CheckConstraint("char_length(raw_text) BETWEEN 1 AND 10000", name="ck_brief_raw_text_len"),
        Index("idx_brief_snapshots_slug", "slug"),
        Index("idx_brief_snapshots_owner_user_id", "owner_user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(24), unique=True, nullable=False)
    edit_token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # Neon Auth (Better Auth) user ID when saved by a signed-in user
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False, default="Untitled Brief Review")
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    draft_brief: Mapped[dict] = mapped_column(JSONB, nullable=False)
    schema_version: Mapped[str] = mapped_column(String(16), nullable=False, default="1.0")
    source_meta: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    items: Mapped[list["BriefItem"]] = relationship(
        back_populates="brief",
        cascade="all, delete-orphan",
        order_by="BriefItem.sort_order",
    )
    questions: Mapped[list["BriefQuestion"]] = relationship(
        back_populates="brief",
        cascade="all, delete-orphan",
        order_by="BriefQuestion.rank",
    )
    revisions: Mapped[list["BriefRevision"]] = relationship(
        back_populates="brief",
        cascade="all, delete-orphan",
        order_by="BriefRevision.revision_num",
    )


class BriefItem(Base):
    """Normalized finding item belonging to a saved BriefSnapshot."""

    __tablename__ = "brief_items"
    __table_args__ = (
        UniqueConstraint("brief_id", "client_item_id", name="uq_brief_item_client_id"),
        CheckConstraint(
            "dimension IN ('deliverables', 'features', 'constraints', 'dates', 'responsibilities')",
            name="ck_brief_item_dimension",
        ),
        CheckConstraint("status IN ('confirmed', 'unclear', 'missing')", name="ck_brief_item_status"),
        CheckConstraint("start_char IS NULL OR start_char >= 0", name="ck_brief_item_start_char"),
        CheckConstraint("end_char IS NULL OR end_char > start_char", name="ck_brief_item_end_char"),
        Index("idx_brief_items_brief_id", "brief_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    brief_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("brief_snapshots.id", ondelete="CASCADE"), nullable=False
    )
    client_item_id: Mapped[str] = mapped_column(String(64), nullable=False)
    dimension: Mapped[str] = mapped_column(String(32), nullable=False)
    field_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    quote_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    start_char: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    end_char: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    match_type: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    source: Mapped[str] = mapped_column(String(24), nullable=False)
    downgraded_from: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    downgrade_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    user_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    brief: Mapped["BriefSnapshot"] = relationship(back_populates="items")


class BriefQuestion(Base):
    """Severity-ranked clarifying question belonging to a saved BriefSnapshot."""

    __tablename__ = "brief_questions"
    __table_args__ = (
        UniqueConstraint("brief_id", "client_q_id", name="uq_brief_question_client_id"),
        CheckConstraint("priority IN ('blocker', 'scope', 'logistics')", name="ck_brief_question_priority"),
        CheckConstraint("rank >= 1", name="ck_brief_question_rank"),
        Index("idx_brief_questions_brief_id", "brief_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    brief_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("brief_snapshots.id", ondelete="CASCADE"), nullable=False
    )
    client_q_id: Mapped[str] = mapped_column(String(64), nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False)
    rank: Mapped[int] = mapped_column(Integer, nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    linked_item_ids: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    resolved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    brief: Mapped["BriefSnapshot"] = relationship(back_populates="questions")


class BriefRevision(Base):
    """Revision history entry for edits and future Phase 2 reply reconciliation."""

    __tablename__ = "brief_revisions"
    __table_args__ = (
        UniqueConstraint("brief_id", "revision_num", name="uq_brief_revision_num"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    brief_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("brief_snapshots.id", ondelete="CASCADE"), nullable=False
    )
    revision_num: Mapped[int] = mapped_column(Integer, nullable=False)
    change_summary: Mapped[str] = mapped_column(String(240), nullable=False)
    snapshot_patch: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    brief: Mapped["BriefSnapshot"] = relationship(back_populates="revisions")


class AnalysisRun(Base):
    """Privacy-safe telemetry for /analyze latency and grounding proof (NO PII/raw text)."""

    __tablename__ = "analysis_runs"
    __table_args__ = (Index("idx_analysis_runs_created_at", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_char_count: Mapped[int] = mapped_column(Integer, nullable=False)
    source_word_count: Mapped[int] = mapped_column(Integer, nullable=False)
    model_id: Mapped[str] = mapped_column(String(100), nullable=False)
    used_fallback: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    schema_retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    analysis_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    confirmed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unclear_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    missing_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    quotes_verified_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    quotes_downgraded_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ScopePreset(Base):
    """Built-in and future Phase 1 scope checklists."""

    __tablename__ = "scope_presets"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    expected_slots: Mapped[list] = mapped_column(JSONB, nullable=False)
    sample_requests: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
