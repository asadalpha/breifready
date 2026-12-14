"""End-to-end analysis orchestrator tying pre-scan, OpenRouter, verifier, fallback, and brief synthesis."""

import time
from typing import Optional

import httpx

from app.config import get_settings
from app.schemas.brief import AnalysisMeta, AnalysisResult
from app.services.brief_builder import (
    build_draft_brief,
    build_ranked_questions,
    merge_prescan_findings,
)
from app.services.fallback_parser import parse_with_rules_fallback
from app.services.llm_extractor import LLMExtractionError, extract_with_openrouter
from app.services.quote_verifier import verify_extracted_items
from app.services.scanner import scan_client_message
from app.services.scope_classifier import classify_scope


async def analyze_client_message(
    raw_text: str,
    http_client: Optional[httpx.AsyncClient] = None,
) -> AnalysisResult:
    """Run the complete BriefReady grounding pipeline on raw_text."""
    started = time.perf_counter()
    settings = get_settings()

    # 1. Deterministic pre-scan
    prescan = scan_client_message(raw_text)

    # 2. Structured LLM extraction with automatic offline fallback
    used_fallback = False
    schema_retry_count = 0
    model_id = settings.llm_model
    source_tag = "model"

    try:
        raw_extraction, schema_retry_count = await extract_with_openrouter(
            raw_text,
            http_client=http_client,
        )
    except LLMExtractionError as exc:
        used_fallback = True
        schema_retry_count = exc.retry_count
        model_id = "offline-rules-fallback"
        source_tag = "rule_fallback"
        raw_extraction = parse_with_rules_fallback(raw_text, prescan)

    # 3. Classify project scope (website vs app/tool vs automation vs brand_design vs general)
    scope_type, scope_label = classify_scope(raw_text, llm_scope=raw_extraction.scope_type)

    # 4. Quote-span verifier with auto-downgrade
    verified_findings, verified_count, downgraded_count = verify_extracted_items(
        raw_text,
        raw_extraction.items,
        source=source_tag,
    )

    # 5. Merge deterministic lexicon hits, conflicting dates & scope-specific gaps
    all_findings = merge_prescan_findings(
        raw_text,
        verified_findings,
        prescan,
        scope_type=scope_type,
    )

    # 6. Build scope-aware DraftBrief ("To be confirmed" defaults) and ranked ClientQuestions
    draft_brief = build_draft_brief(all_findings, scope_type=scope_type, scope_label=scope_label)
    questions = build_ranked_questions(
        all_findings,
        raw_extraction.suggested_questions,
        scope_type=scope_type,
    )

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    confirmed_count = sum(1 for f in all_findings if f.status.value == "confirmed")
    unclear_count = sum(1 for f in all_findings if f.status.value == "unclear")
    missing_count = sum(1 for f in all_findings if f.status.value == "missing")

    meta = AnalysisMeta(
        analysis_ms=elapsed_ms,
        model_id=model_id,
        used_fallback=used_fallback,
        schema_retry_count=schema_retry_count,
        total_findings=len(all_findings),
        confirmed_count=confirmed_count,
        unclear_count=unclear_count,
        missing_count=missing_count,
        quotes_verified_count=verified_count,
        quotes_downgraded_count=downgraded_count,
    )

    return AnalysisResult(
        raw_text=raw_text,
        findings=all_findings,
        draft_brief=draft_brief,
        questions=questions,
        meta=meta,
    )
