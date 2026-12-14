"""Stateless paste-to-review analysis endpoint with non-PII telemetry."""

from typing import Optional

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AnalysisRun
from app.db.session import get_db
from app.schemas.brief import AnalysisResult, AnalyzeRequest
from app.services.analyzer import analyze_client_message

router = APIRouter(tags=["analyze"])


@router.post("/analyze", response_model=AnalysisResult)
async def analyze_message(
    payload: AnalyzeRequest,
    request: Request,
    db: Optional[AsyncSession] = Depends(get_db),
) -> AnalysisResult:
    """
    Analyze one raw client message (up to 10,000 chars) into verified findings,
    a 'To be confirmed'-safe DraftBrief, and ranked clarifying questions.
    Zero client text is persisted or logged.
    """
    http_client = getattr(request.app.state, "http_client", None)
    result = await analyze_client_message(payload.text, http_client=http_client)

    # Best-effort non-PII telemetry write to NeonDB (never fails the analysis)
    if db is not None:
        try:
            word_count = len(payload.text.split())
            run = AnalysisRun(
                source_char_count=len(payload.text),
                source_word_count=max(1, word_count),
                model_id=result.meta.model_id,
                used_fallback=result.meta.used_fallback,
                schema_retry_count=result.meta.schema_retry_count,
                analysis_ms=result.meta.analysis_ms,
                confirmed_count=result.meta.confirmed_count,
                unclear_count=result.meta.unclear_count,
                missing_count=result.meta.missing_count,
                quotes_verified_count=result.meta.quotes_verified_count,
                quotes_downgraded_count=result.meta.quotes_downgraded_count,
            )
            db.add(run)
            await db.commit()
        except Exception:
            await db.rollback()

    return result
