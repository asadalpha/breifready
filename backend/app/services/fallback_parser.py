"""Deterministic offline rules-based fallback parser (F8 / Improvement 3)."""

import re

from app.schemas.brief import Dimension, ItemStatus, RawExtractedItem, RawLLMExtraction
from app.services.scanner import PreScanResult
from app.services.scope_classifier import classify_scope

_DELIVERABLE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(?:e-?commerce\s+(?:site|store|website)|online\s+store)\b", re.IGNORECASE), "E-commerce website"),
    (re.compile(r"\blanding\s+page\b", re.IGNORECASE), "Landing page"),
    (re.compile(r"\bmobile\s+app(?:lication)?\b", re.IGNORECASE), "Mobile application"),
    (re.compile(r"\bweb\s+app(?:lication)?\b", re.IGNORECASE), "Web application"),
    (re.compile(r"\b(?:chrome|browser)\s+extension\b", re.IGNORECASE), "Browser extension"),
    (re.compile(r"\b(?:slack|discord)\s+bot\b|\bautomation\b|\bscript\b|\bscraper\b", re.IGNORECASE), "Automation / script"),
    (re.compile(r"\bdashboard\b", re.IGNORECASE), "Dashboard"),
    (re.compile(r"\bwebsite\b", re.IGNORECASE), "Website"),
    (re.compile(r"\bposter\b", re.IGNORECASE), "Poster design"),
    (re.compile(r"\bicon\s+set\b|\bicons?\b", re.IGNORECASE), "Icon set"),
    (re.compile(r"\blogo\b", re.IGNORECASE), "Logo design"),
    (re.compile(r"\bbranding\b|\bbrand\s+(?:kit|guidelines|identity)\b", re.IGNORECASE), "Branding package"),
    (re.compile(r"\bflyer\b|\bbrochure\b|\bpackaging\b", re.IGNORECASE), "Print / visual design"),
    (re.compile(r"\btool\b|\bcli\b|\bcalculator\b", re.IGNORECASE), "Software tool"),
]

_FEATURE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(?:contact|appointment\s+request|demo\s+booking|booking)\s+form\b", re.IGNORECASE), "Form / booking flow"),
    (re.compile(r"\b(?:stripe\s+checkout|payments?|checkout)\b", re.IGNORECASE), "Payment integration"),
    (re.compile(r"\bpricing\s+table\b", re.IGNORECASE), "Pricing table"),
    (re.compile(r"\b(?:login|auth(?:entication)?|sign\s+in)\b", re.IGNORECASE), "User authentication"),
    (re.compile(r"\bblog\b", re.IGNORECASE), "Blog"),
    (re.compile(r"\bcms\b", re.IGNORECASE), "CMS"),
]

_FORMATS_RE = re.compile(
    r"\b(?:SVG|PNG|PDF|Figma|AI|EPS|A[345]|CMYK|1080x1080|4K)\b(?:\s*(?:,|and|\/)\s*(?:SVG|PNG|PDF|Figma|AI|EPS|A[345]|CMYK))*",
    re.IGNORECASE,
)
_PLATFORM_RE = re.compile(r"\b(?:iOS|Android|Windows|macOS|Linux|Chrome|Slack|Discord|CLI|web)\b", re.IGNORECASE)
_PAGE_COUNT_RE = re.compile(r"\b(\d{1,3})\s*-?\s*pages?\b", re.IGNORECASE)
_ASSET_OWNER_RE = re.compile(r"\b(?:we\s+have\s+(?:our\s+)?logo|brand\s+colors\s+ready|we\s+will\s+share\s+copy|share\s+copy)\b", re.IGNORECASE)


def parse_with_rules_fallback(raw_text: str, prescan: PreScanResult) -> RawLLMExtraction:
    """
    Deterministic fallback parser used when OpenRouter is unavailable, slow, or malformed.
    Every Confirmed/Unclear item carries an exact matched substring from raw_text.
    """
    items: list[RawExtractedItem] = []
    scope_type, _ = classify_scope(raw_text)

    # 1. Core deliverable (allow multiple if client explicitly requested e.g. logo and poster)
    seen_deliverables: set[str] = set()
    for pattern, label in _DELIVERABLE_PATTERNS:
        m = pattern.search(raw_text)
        if m and label not in seen_deliverables:
            seen_deliverables.add(label)
            items.append(
                RawExtractedItem(
                    dimension=Dimension.DELIVERABLES,
                    field_key="core_deliverable" if len(seen_deliverables) == 1 else "deliverable_extra",
                    label="Core deliverable" if len(seen_deliverables) == 1 else "Additional deliverable",
                    summary=label,
                    status=ItemStatus.CONFIRMED,
                    verbatim_quote=m.group(0),
                )
            )
            if len(seen_deliverables) >= 3:
                break

    # 2. Explicit page count
    page_match = _PAGE_COUNT_RE.search(raw_text)
    if page_match:
        items.append(
            RawExtractedItem(
                dimension=Dimension.DELIVERABLES,
                field_key="page_count",
                label="Page count",
                summary=f"{page_match.group(1)} pages",
                status=ItemStatus.CONFIRMED,
                verbatim_quote=page_match.group(0),
            )
        )

    # 3. Design formats / dimensions (for logo/poster/icon)
    fmt_match = _FORMATS_RE.search(raw_text)
    if fmt_match:
        items.append(
            RawExtractedItem(
                dimension=Dimension.DELIVERABLES,
                field_key="formats_dimensions",
                label="Formats & dimensions",
                summary=fmt_match.group(0).strip(),
                status=ItemStatus.CONFIRMED,
                verbatim_quote=fmt_match.group(0),
            )
        )

    # 4. Target platform for tools/apps
    if scope_type.value in ("app_or_tool", "automation"):
        plat_match = _PLATFORM_RE.search(raw_text)
        if plat_match:
            items.append(
                RawExtractedItem(
                    dimension=Dimension.CONSTRAINTS,
                    field_key="platform_deployment",
                    label="Target platform",
                    summary=plat_match.group(0).strip(),
                    status=ItemStatus.CONFIRMED,
                    verbatim_quote=plat_match.group(0),
                )
            )

    # 5. Explicit features
    for pattern, feat_label in _FEATURE_PATTERNS:
        m = pattern.search(raw_text)
        if m:
            matched_phrase = m.group(0).strip()
            clean_summary = matched_phrase[0].upper() + matched_phrase[1:]
            items.append(
                RawExtractedItem(
                    dimension=Dimension.FEATURES,
                    field_key="features",
                    label=feat_label,
                    summary=clean_summary,
                    status=ItemStatus.CONFIRMED,
                    verbatim_quote=m.group(0),
                )
            )

    # 6. Explicit budget
    if prescan.budget_hits:
        b_text, _, _ = prescan.budget_hits[0]
        items.append(
            RawExtractedItem(
                dimension=Dimension.CONSTRAINTS,
                field_key="budget",
                label="Budget",
                summary=b_text,
                status=ItemStatus.CONFIRMED,
                verbatim_quote=b_text,
            )
        )

    # 7. Concrete non-conflicting date
    non_header_dates = [d for d in prescan.date_hits if not d.is_header]
    if len(non_header_dates) == 1 and not any(v.field_key == "timeline" for v in prescan.vague_hits):
        d = non_header_dates[0]
        items.append(
            RawExtractedItem(
                dimension=Dimension.DATES,
                field_key="timeline",
                label="Target date",
                summary=d.matched_text,
                status=ItemStatus.CONFIRMED,
                verbatim_quote=d.matched_text,
            )
        )

    # 8. Asset/copy responsibility hints
    asset_match = _ASSET_OWNER_RE.search(raw_text)
    if asset_match:
        items.append(
            RawExtractedItem(
                dimension=Dimension.RESPONSIBILITIES,
                field_key="content_owner",
                label="Content & brand assets",
                summary="Client supplying logo/brand assets or copy",
                status=ItemStatus.CONFIRMED,
                verbatim_quote=asset_match.group(0),
            )
        )

    return RawLLMExtraction(scope_type=scope_type, items=items, suggested_questions=[])
