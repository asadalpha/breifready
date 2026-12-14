"""Tests for vague-term lexicon, conflicting deadlines, and offline rules fallback."""

import pytest

from app.schemas.brief import ItemStatus
from app.services.analyzer import analyze_client_message
from app.services.scanner import scan_client_message


def test_scanner_flags_vague_terms_and_conflicting_dates_ignoring_headers():
    raw = (
        "Date: 2026-01-10\n"
        "From: client@example.com\n\n"
        "We need a modern website by June 1, or actually May 20 if possible."
    )
    prescan = scan_client_message(raw)
    vague_terms = {h.term.lower() for h in prescan.vague_hits}
    assert "modern" in vague_terms
    # Email header date 2026-01-10 is ignored; June 1 vs May 20 triggers conflict
    assert prescan.has_conflicting_dates is True


@pytest.mark.asyncio
async def test_worked_example_offline_fallback_keeps_unstated_to_be_confirmed():
    raw = "Build a modern website quickly."
    result = await analyze_client_message(raw)

    assert result.meta.used_fallback is True
    assert result.draft_brief.core_deliverable == "Website"
    assert result.draft_brief.pages == "To be confirmed"
    assert result.draft_brief.timeline == "To be confirmed"
    assert result.draft_brief.budget == "To be confirmed"
    assert result.draft_brief.content_owner == "To be confirmed"
    assert result.draft_brief.hosting_owner == "To be confirmed"
    assert result.draft_brief.definition_of_done == "To be confirmed"

    # 100% of displayed Confirmed/Unclear findings must have verbatim spans
    for finding in result.findings:
        if finding.status in (ItemStatus.CONFIRMED, ItemStatus.UNCLEAR):
            assert finding.quote_span is not None
            assert (
                raw[finding.quote_span.start_char : finding.quote_span.end_char]
                == finding.quote_span.quote
            )

    assert 3 <= len(result.questions) <= 6
