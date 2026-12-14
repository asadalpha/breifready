"""Deterministic Quote-Span Verifier with character-index backmapping and auto-downgrade."""

import re
import unicodedata
from typing import Optional

from app.schemas.brief import FindingItem, ItemStatus, QuoteSpan, RawExtractedItem

_CHAR_FOLD = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u00a0": " ",
}


def _build_normalized_index(raw_text: str) -> tuple[str, list[int]]:
    """
    Normalize raw_text (fold smart quotes/dashes, collapse whitespace runs to single space)
    while recording the exact raw_text index for every character in the normalized string.
    """
    norm_chars: list[str] = []
    idx_map: list[int] = []
    prev_was_space = False

    for i, ch in enumerate(raw_text):
        mapped = _CHAR_FOLD.get(ch, ch)
        if mapped.isspace():
            if not prev_was_space and norm_chars:
                norm_chars.append(" ")
                idx_map.append(i)
                prev_was_space = True
            continue

        prev_was_space = False
        # NFC normalize single char without changing length where possible
        folded = unicodedata.normalize("NFC", mapped)
        for sub_ch in folded:
            norm_chars.append(sub_ch)
            idx_map.append(i)

    # Strip trailing space if any
    if norm_chars and norm_chars[-1] == " ":
        norm_chars.pop()
        idx_map.pop()

    return "".join(norm_chars), idx_map


def _normalize_query(quote: str) -> str:
    folded = "".join(_CHAR_FOLD.get(ch, ch) for ch in quote)
    return re.sub(r"\s+", " ", folded.strip())


def locate_quote_span(raw_text: str, quote: Optional[str]) -> Optional[QuoteSpan]:
    """
    Verify that `quote` exists verbatim in `raw_text`.
    Pass 1: Exact substring match.
    Pass 2: Normalized whitespace/smart-quote match with exact raw_text index backmapping.
    Returns None if not found (or if the quote uses fabricated '...' elisions).
    """
    if not quote:
        return None
    candidate = quote.strip()
    if len(candidate) < 2:
        return None

    # Reject artificial '...' elisions unless '...' literally appears in raw_text
    if "..." in candidate and "..." not in raw_text:
        return None

    # Pass 1: Exact match
    exact_idx = raw_text.find(candidate)
    if exact_idx != -1:
        return QuoteSpan(
            quote=raw_text[exact_idx : exact_idx + len(candidate)],
            start_char=exact_idx,
            end_char=exact_idx + len(candidate),
            match_type="exact",
        )

    # Pass 2: Normalized match with index backmapping
    norm_raw, idx_map = _build_normalized_index(raw_text)
    norm_query = _normalize_query(candidate)
    if len(norm_query) < 2 or not norm_raw:
        return None

    norm_pos = norm_raw.find(norm_query)
    if norm_pos == -1:
        norm_pos = norm_raw.lower().find(norm_query.lower())

    if norm_pos == -1:
        return None

    norm_end = norm_pos + len(norm_query) - 1
    raw_start = idx_map[norm_pos]
    raw_end = idx_map[norm_end] + 1
    return QuoteSpan(
        quote=raw_text[raw_start:raw_end],
        start_char=raw_start,
        end_char=raw_end,
        match_type="normalized",
    )


def verify_extracted_items(
    raw_text: str,
    raw_items: list[RawExtractedItem],
    source: str = "model",
) -> tuple[list[FindingItem], int, int]:
    """
    Validate all extracted items against raw_text.
    Any Confirmed or Unclear item without a verifiable quote is stripped of its unverified quote
    and auto-downgraded to Missing so 0% fabricated quotes reach the UI.
    Returns (verified_findings, quotes_verified_count, quotes_downgraded_count).
    """
    findings: list[FindingItem] = []
    verified_count = 0
    downgraded_count = 0

    for idx, item in enumerate(raw_items, start=1):
        item_id = f"item_{idx}"

        if item.status == ItemStatus.MISSING:
            findings.append(
                FindingItem(
                    id=item_id,
                    dimension=item.dimension,
                    field_key=item.field_key,
                    label=item.label,
                    value=item.summary,
                    status=ItemStatus.MISSING,
                    reason=item.reason or "Not stated in the client message.",
                    quote_span=None,
                    source=source,  # type: ignore[arg-type]
                )
            )
            continue

        span = locate_quote_span(raw_text, item.verbatim_quote)
        if span is not None:
            verified_count += 1
            findings.append(
                FindingItem(
                    id=item_id,
                    dimension=item.dimension,
                    field_key=item.field_key,
                    label=item.label,
                    value=item.summary,
                    status=item.status,
                    reason=item.reason,
                    quote_span=span,
                    source=source,  # type: ignore[arg-type]
                )
            )
        else:
            # Auto-downgrade unverified Confirmed/Unclear claim -> Missing (zero fabricated quotes)
            downgraded_count += 1
            findings.append(
                FindingItem(
                    id=item_id,
                    dimension=item.dimension,
                    field_key=item.field_key,
                    label=item.label,
                    value=item.summary,
                    status=ItemStatus.MISSING,
                    reason=(
                        "Unverified claim downgraded to Missing: no matching verbatim quote found in source."
                    ),
                    quote_span=None,
                    source=source,  # type: ignore[arg-type]
                    downgraded_from=item.status,
                    downgrade_note=(
                        f"Model marked '{item.status.value}' with unverified quote; downgraded for confirmation."
                    ),
                )
            )

    return findings, verified_count, downgraded_count
