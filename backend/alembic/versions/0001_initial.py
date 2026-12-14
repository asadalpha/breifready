"""Initial BriefReady schema for NeonDB Postgres + Neon Auth ownership.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-14
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")

    op.create_table(
        "brief_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("slug", sa.String(length=24), nullable=False, unique=True),
        sa.Column("edit_token_hash", sa.String(length=64), nullable=False),
        sa.Column("owner_user_id", sa.String(length=128), nullable=True),
        sa.Column("title", sa.String(length=160), nullable=False, server_default="Untitled Brief Review"),
        sa.Column("raw_text", sa.Text(), nullable=False),
        sa.Column("draft_brief", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("schema_version", sa.String(length=16), nullable=False, server_default="1.0"),
        sa.Column("source_meta", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("char_length(raw_text) BETWEEN 1 AND 10000", name="ck_brief_raw_text_len"),
    )
    op.create_index("idx_brief_snapshots_slug", "brief_snapshots", ["slug"])
    op.create_index("idx_brief_snapshots_owner_user_id", "brief_snapshots", ["owner_user_id"])

    op.create_table(
        "brief_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "brief_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("brief_snapshots.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("client_item_id", sa.String(length=64), nullable=False),
        sa.Column("dimension", sa.String(length=32), nullable=False),
        sa.Column("field_key", sa.String(length=64), nullable=True),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("quote_text", sa.Text(), nullable=True),
        sa.Column("start_char", sa.Integer(), nullable=True),
        sa.Column("end_char", sa.Integer(), nullable=True),
        sa.Column("match_type", sa.String(length=16), nullable=True),
        sa.Column("source", sa.String(length=24), nullable=False),
        sa.Column("downgraded_from", sa.String(length=16), nullable=True),
        sa.Column("downgrade_note", sa.Text(), nullable=True),
        sa.Column("user_note", sa.Text(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("brief_id", "client_item_id", name="uq_brief_item_client_id"),
        sa.CheckConstraint(
            "dimension IN ('deliverables', 'features', 'constraints', 'dates', 'responsibilities')",
            name="ck_brief_item_dimension",
        ),
        sa.CheckConstraint("status IN ('confirmed', 'unclear', 'missing')", name="ck_brief_item_status"),
        sa.CheckConstraint("start_char IS NULL OR start_char >= 0", name="ck_brief_item_start_char"),
        sa.CheckConstraint("end_char IS NULL OR end_char > start_char", name="ck_brief_item_end_char"),
    )
    op.create_index("idx_brief_items_brief_id", "brief_items", ["brief_id"])

    op.create_table(
        "brief_questions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "brief_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("brief_snapshots.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("client_q_id", sa.String(length=64), nullable=False),
        sa.Column("priority", sa.String(length=16), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column("linked_item_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("resolved", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("brief_id", "client_q_id", name="uq_brief_question_client_id"),
        sa.CheckConstraint("priority IN ('blocker', 'scope', 'logistics')", name="ck_brief_question_priority"),
        sa.CheckConstraint("rank >= 1", name="ck_brief_question_rank"),
    )
    op.create_index("idx_brief_questions_brief_id", "brief_questions", ["brief_id"])

    op.create_table(
        "brief_revisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "brief_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("brief_snapshots.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("revision_num", sa.Integer(), nullable=False),
        sa.Column("change_summary", sa.String(length=240), nullable=False),
        sa.Column("snapshot_patch", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("brief_id", "revision_num", name="uq_brief_revision_num"),
    )

    op.create_table(
        "analysis_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("source_char_count", sa.Integer(), nullable=False),
        sa.Column("source_word_count", sa.Integer(), nullable=False),
        sa.Column("model_id", sa.String(length=100), nullable=False),
        sa.Column("used_fallback", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("schema_retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("analysis_ms", sa.Integer(), nullable=False),
        sa.Column("confirmed_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unclear_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("missing_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("quotes_verified_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("quotes_downgraded_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("idx_analysis_runs_created_at", "analysis_runs", ["created_at"])

    op.create_table(
        "scope_presets",
        sa.Column("id", sa.String(length=48), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("expected_slots", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("sample_requests", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("scope_presets")
    op.drop_index("idx_analysis_runs_created_at", table_name="analysis_runs")
    op.drop_table("analysis_runs")
    op.drop_table("brief_revisions")
    op.drop_index("idx_brief_questions_brief_id", table_name="brief_questions")
    op.drop_table("brief_questions")
    op.drop_index("idx_brief_items_brief_id", table_name="brief_items")
    op.drop_table("brief_items")
    op.drop_index("idx_brief_snapshots_owner_user_id", table_name="brief_snapshots")
    op.drop_index("idx_brief_snapshots_slug", table_name="brief_snapshots")
    op.drop_table("brief_snapshots")
