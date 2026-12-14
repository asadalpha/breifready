"""Opt-in saved & shareable brief snapshot endpoints backed by NeonDB + Neon Auth."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.neon_auth import AuthenticatedUser, get_optional_user, get_required_user
from app.db.models import BriefItem, BriefQuestion, BriefRevision, BriefSnapshot
from app.db.session import get_db
from app.schemas.brief import (
    BriefListItem,
    BriefSnapshotResponse,
    ClientQuestion,
    DraftBrief,
    FindingItem,
    QuoteSpan,
    SaveBriefRequest,
    SaveBriefResponse,
    UpdateBriefRequest,
)

router = APIRouter(prefix="/briefs", tags=["briefs"])


def _require_db(db: Optional[AsyncSession]) -> AsyncSession:
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="NeonDB is not configured on this server.",
        )
    return db


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _can_edit_snapshot(
    snapshot: BriefSnapshot,
    user: Optional[AuthenticatedUser],
    edit_token: Optional[str],
) -> bool:
    if user is not None and snapshot.owner_user_id and snapshot.owner_user_id == user.user_id:
        return True
    if edit_token and secrets.compare_digest(_hash_token(edit_token), snapshot.edit_token_hash):
        return True
    return False


def _to_finding_schema(row: BriefItem) -> FindingItem:
    quote_span = None
    if row.quote_text is not None and row.start_char is not None and row.end_char is not None:
        quote_span = QuoteSpan(
            quote=row.quote_text,
            start_char=row.start_char,
            end_char=row.end_char,
            match_type=row.match_type or "exact",  # type: ignore[arg-type]
        )
    return FindingItem(
        id=row.client_item_id,
        dimension=row.dimension,  # type: ignore[arg-type]
        field_key=row.field_key,
        label=row.label,
        value=row.value,
        status=row.status,  # type: ignore[arg-type]
        reason=row.reason,
        quote_span=quote_span,
        source=row.source,  # type: ignore[arg-type]
        downgraded_from=row.downgraded_from,  # type: ignore[arg-type]
        downgrade_note=row.downgrade_note,
        user_note=row.user_note,
    )


def _to_question_schema(row: BriefQuestion) -> ClientQuestion:
    return ClientQuestion(
        id=row.client_q_id,
        priority=row.priority,  # type: ignore[arg-type]
        rank=row.rank,
        question=row.question_text,
        linked_item_ids=list(row.linked_item_ids or []),
        resolved=row.resolved,
    )


def _build_item_models(brief_id, findings: list[FindingItem]) -> list[BriefItem]:
    models: list[BriefItem] = []
    for idx, f in enumerate(findings):
        models.append(
            BriefItem(
                brief_id=brief_id,
                client_item_id=f.id,
                dimension=f.dimension.value,
                field_key=f.field_key,
                label=f.label,
                value=f.value,
                status=f.status.value,
                reason=f.reason,
                quote_text=f.quote_span.quote if f.quote_span else None,
                start_char=f.quote_span.start_char if f.quote_span else None,
                end_char=f.quote_span.end_char if f.quote_span else None,
                match_type=f.quote_span.match_type if f.quote_span else None,
                source=f.source,
                downgraded_from=f.downgraded_from.value if f.downgraded_from else None,
                downgrade_note=f.downgrade_note,
                user_note=f.user_note,
                sort_order=idx,
            )
        )
    return models


def _build_question_models(brief_id, questions: list[ClientQuestion]) -> list[BriefQuestion]:
    return [
        BriefQuestion(
            brief_id=brief_id,
            client_q_id=q.id,
            priority=q.priority.value,
            rank=q.rank,
            question_text=q.question,
            linked_item_ids=list(q.linked_item_ids),
            resolved=q.resolved,
        )
        for q in questions
    ]


@router.get("/mine", response_model=list[BriefListItem])
async def list_my_briefs(
    user: AuthenticatedUser = Depends(get_required_user),
    db: Optional[AsyncSession] = Depends(get_db),
) -> list[BriefListItem]:
    """List saved brief snapshots owned by the authenticated Neon Auth user."""
    session = _require_db(db)
    stmt = (
        select(BriefSnapshot)
        .options(selectinload(BriefSnapshot.items))
        .where(BriefSnapshot.owner_user_id == user.user_id)
        .order_by(BriefSnapshot.updated_at.desc())
        .limit(50)
    )
    snapshots = (await session.scalars(stmt)).all()
    results: list[BriefListItem] = []
    for snap in snapshots:
        confirmed = sum(1 for i in snap.items if i.status == "confirmed")
        unclear = sum(1 for i in snap.items if i.status == "unclear")
        missing = sum(1 for i in snap.items if i.status == "missing")
        results.append(
            BriefListItem(
                id=str(snap.id),
                slug=snap.slug,
                title=snap.title,
                scope_label=snap.draft_brief.get("scope_label", "General Scope"),
                core_deliverable=snap.draft_brief.get("core_deliverable", "To be confirmed"),
                confirmed_count=confirmed,
                unclear_count=unclear,
                missing_count=missing,
                created_at=snap.created_at,
                updated_at=snap.updated_at,
            )
        )
    return results


@router.post("", response_model=SaveBriefResponse, status_code=status.HTTP_201_CREATED)
async def create_brief_snapshot(
    payload: SaveBriefRequest,
    user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Optional[AsyncSession] = Depends(get_db),
) -> SaveBriefResponse:
    """Save a reviewed brief snapshot to NeonDB and return a shareable slug + edit token."""
    session = _require_db(db)
    slug = secrets.token_urlsafe(10)[:14]
    raw_edit_token = secrets.token_urlsafe(24)
    expires_at = (
        datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days)
        if payload.expires_in_days
        else None
    )

    snapshot = BriefSnapshot(
        slug=slug,
        edit_token_hash=_hash_token(raw_edit_token),
        owner_user_id=user.user_id if user else None,
        title=payload.title,
        raw_text=payload.raw_text,
        draft_brief=payload.draft_brief.model_dump(),
        source_meta=payload.source_meta,
        expires_at=expires_at,
    )
    session.add(snapshot)
    await session.flush()

    for item_model in _build_item_models(snapshot.id, payload.findings):
        session.add(item_model)
    for q_model in _build_question_models(snapshot.id, payload.questions):
        session.add(q_model)

    session.add(
        BriefRevision(
            brief_id=snapshot.id,
            revision_num=1,
            change_summary="Initial saved brief snapshot",
            snapshot_patch={"title": payload.title},
        )
    )
    try:
        await session.commit()
    except Exception as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not save brief snapshot to database.",
        ) from exc

    return SaveBriefResponse(
        id=str(snapshot.id),
        slug=snapshot.slug,
        share_url=f"/brief/{snapshot.slug}",
        edit_token=raw_edit_token,
        expires_at=snapshot.expires_at,
    )


async def _load_snapshot_or_404(session: AsyncSession, slug: str) -> BriefSnapshot:
    stmt = (
        select(BriefSnapshot)
        .options(selectinload(BriefSnapshot.items), selectinload(BriefSnapshot.questions))
        .where(BriefSnapshot.slug == slug)
    )
    snapshot = await session.scalar(stmt)
    if snapshot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Brief snapshot not found.")
    if snapshot.expires_at and snapshot.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Brief snapshot has expired.")
    return snapshot


@router.get("/{slug}", response_model=BriefSnapshotResponse)
async def get_brief_snapshot(
    slug: str,
    x_edit_token: Optional[str] = Header(default=None),
    user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Optional[AsyncSession] = Depends(get_db),
) -> BriefSnapshotResponse:
    """Load a saved brief snapshot by share slug."""
    session = _require_db(db)
    snapshot = await _load_snapshot_or_404(session, slug)
    return BriefSnapshotResponse(
        id=str(snapshot.id),
        slug=snapshot.slug,
        title=snapshot.title,
        raw_text=snapshot.raw_text,
        findings=[_to_finding_schema(i) for i in snapshot.items],
        draft_brief=DraftBrief.model_validate(snapshot.draft_brief),
        questions=[_to_question_schema(q) for q in snapshot.questions],
        can_edit=_can_edit_snapshot(snapshot, user, x_edit_token),
        owner_user_id=snapshot.owner_user_id,
        expires_at=snapshot.expires_at,
        created_at=snapshot.created_at,
        updated_at=snapshot.updated_at,
    )


@router.patch("/{slug}", response_model=BriefSnapshotResponse)
async def update_brief_snapshot(
    slug: str,
    payload: UpdateBriefRequest,
    x_edit_token: Optional[str] = Header(default=None),
    user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Optional[AsyncSession] = Depends(get_db),
) -> BriefSnapshotResponse:
    """Update a saved brief snapshot (requires owner session or valid X-Edit-Token)."""
    session = _require_db(db)
    snapshot = await _load_snapshot_or_404(session, slug)
    if not _can_edit_snapshot(snapshot, user, x_edit_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Edit permission required.")

    if payload.title is not None:
        snapshot.title = payload.title
    if payload.draft_brief is not None:
        snapshot.draft_brief = payload.draft_brief.model_dump()
    if payload.findings is not None:
        snapshot.items.clear()
        await session.flush()
        for item_model in _build_item_models(snapshot.id, payload.findings):
            snapshot.items.append(item_model)
    if payload.questions is not None:
        snapshot.questions.clear()
        await session.flush()
        for q_model in _build_question_models(snapshot.id, payload.questions):
            snapshot.questions.append(q_model)

    max_rev = await session.scalar(
        select(func.coalesce(func.max(BriefRevision.revision_num), 0)).where(
            BriefRevision.brief_id == snapshot.id
        )
    )
    session.add(
        BriefRevision(
            brief_id=snapshot.id,
            revision_num=(max_rev or 0) + 1,
            change_summary=payload.change_summary,
            snapshot_patch={"updated_fields": payload.model_dump(exclude_none=True).keys().__str__()},
        )
    )

    try:
        await session.commit()
        await session.refresh(snapshot)
    except Exception as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not update brief snapshot in database.",
        ) from exc

    return BriefSnapshotResponse(
        id=str(snapshot.id),
        slug=snapshot.slug,
        title=snapshot.title,
        raw_text=snapshot.raw_text,
        findings=[_to_finding_schema(i) for i in snapshot.items],
        draft_brief=DraftBrief.model_validate(snapshot.draft_brief),
        questions=[_to_question_schema(q) for q in snapshot.questions],
        can_edit=True,
        owner_user_id=snapshot.owner_user_id,
        expires_at=snapshot.expires_at,
        created_at=snapshot.created_at,
        updated_at=snapshot.updated_at,
    )


@router.delete("/{slug}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_brief_snapshot(
    slug: str,
    x_edit_token: Optional[str] = Header(default=None),
    user: Optional[AuthenticatedUser] = Depends(get_optional_user),
    db: Optional[AsyncSession] = Depends(get_db),
) -> None:
    """Hard-delete a saved brief snapshot from NeonDB."""
    session = _require_db(db)
    snapshot = await _load_snapshot_or_404(session, slug)
    if not _can_edit_snapshot(snapshot, user, x_edit_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Delete permission required.")

    try:
        await session.delete(snapshot)
        await session.commit()
    except Exception as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not delete brief snapshot.",
        ) from exc
