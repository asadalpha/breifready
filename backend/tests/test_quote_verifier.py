"""Tests for Quote-Span Verifier, index backmapping, and auto-downgrade."""

from app.schemas.brief import Dimension, ItemStatus, RawExtractedItem
from app.services.quote_verifier import locate_quote_span, verify_extracted_items


def test_exact_quote_match_returns_exact_offsets():
    raw = "Build a modern website quickly."
    span = locate_quote_span(raw, "modern")
    assert span is not None
    assert span.match_type == "exact"
    assert raw[span.start_char : span.end_char] == "modern"


def test_normalized_smart_quotes_and_newlines_backmap_to_raw_indices():
    raw = "We want\n  a \u201cmodern\u201d   website\u2014fast."
    span = locate_quote_span(raw, 'a "modern" website-fast')
    assert span is not None
    assert span.match_type == "normalized"
    assert raw[span.start_char : span.end_char] == "a \u201cmodern\u201d   website\u2014fast"


def test_fabricated_ellipsis_quote_is_rejected():
    raw = "Build a modern website quickly."
    assert locate_quote_span(raw, "Build a ... website") is None


def test_unverified_confirmed_item_auto_downgrades_with_no_quote():
    raw = "Build a modern website quickly."
    items = [
        RawExtractedItem(
            dimension=Dimension.DELIVERABLES,
            field_key="page_count",
            label="Page count",
            summary="5 pages",
            status=ItemStatus.CONFIRMED,
            verbatim_quote="5-page website",  # Fabricated by model
        ),
        RawExtractedItem(
            dimension=Dimension.DELIVERABLES,
            field_key="core_deliverable",
            label="Core deliverable",
            summary="Website build",
            status=ItemStatus.CONFIRMED,
            verbatim_quote="website",
        ),
    ]

    findings, verified, downgraded = verify_extracted_items(raw, items)
    assert verified == 1
    assert downgraded == 1

    # Fabricated item must be downgraded to Missing with quote_span=None
    assert findings[0].status == ItemStatus.MISSING
    assert findings[0].downgraded_from == ItemStatus.CONFIRMED
    assert findings[0].quote_span is None

    # Grounded item stays Confirmed with verbatim span
    assert findings[1].status == ItemStatus.CONFIRMED
    assert findings[1].quote_span is not None
    assert raw[findings[1].quote_span.start_char : findings[1].quote_span.end_char] == "website"
