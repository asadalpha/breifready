"""Health check and built-in sample requests endpoints."""

from fastapi import APIRouter

from app.config import get_settings
from app.db.session import check_db_health
from app.schemas.brief import SampleRequest
from app.services.samples import get_builtin_samples

router = APIRouter(tags=["health-and-samples"])


@router.get("/health")
async def health_check() -> dict:
    """Report API liveness, LLM configuration, Neon Auth, and NeonDB status."""
    settings = get_settings()
    db_status = await check_db_health()
    return {
        "status": "ok",
        "llm_mode": "openrouter" if settings.llm_api_key else "fallback_only",
        "llm_model": settings.llm_model,
        "database": db_status,
        "neon_auth": "configured" if settings.effective_jwks_url else "unconfigured",
    }


@router.get("/samples", response_model=list[SampleRequest])
async def list_samples() -> list[SampleRequest]:
    """Return the 3 built-in sample client requests."""
    return get_builtin_samples()
