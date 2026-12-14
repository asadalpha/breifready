"""Anonymized benchmark & grounding telemetry summary endpoint."""

from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AnalysisRun
from app.db.session import get_db

router = APIRouter(prefix="/metrics", tags=["metrics"])


@router.get("/summary")
async def get_metrics_summary(db: Optional[AsyncSession] = Depends(get_db)) -> dict:
    """Return aggregate non-PII latency and quote-verification metrics from NeonDB."""
    if db is None:
        return {"database": "unconfigured", "total_runs": 0}

    row = (
        await db.execute(
            select(
                func.count(AnalysisRun.id),
                func.avg(AnalysisRun.analysis_ms),
                func.sum(AnalysisRun.quotes_verified_count),
                func.sum(AnalysisRun.quotes_downgraded_count),
            )
        )
    ).one()

    total_runs = int(row[0] or 0)
    avg_ms = round(float(row[1] or 0.0), 1)
    verified = int(row[2] or 0)
    downgraded = int(row[3] or 0)

    return {
        "database": "connected",
        "total_runs": total_runs,
        "avg_analysis_ms": avg_ms,
        "quotes_verified_total": verified,
        "quotes_downgraded_total": downgraded,
    }
