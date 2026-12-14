"""Deterministic vague-term lexicon and pattern pre-scanner (F4)."""

import re
from dataclasses import dataclass
from typing import Literal

from app.schemas.brief import Dimension


@dataclass(frozen=True)
class LexiconHit:
    term: str
    category: Literal["visual_style", "timeline", "scope_complexity"]
    dimension: Dimension
    field_key: str
    label: str
    reason: str
    start_char: int
    end_char: int


@dataclass(frozen=True)
class DatePatternHit:
    matched_text: str
    start_char: int
    end_char: int
    is_header: bool


@dataclass(frozen=True)
class PreScanResult:
    vague_hits: list[LexiconHit]
    date_hits: list[DatePatternHit]
    has_conflicting_dates: bool
    budget_hits: list[tuple[str, int, int]]


_VAGUE_LEXICON: list[tuple[re.Pattern[str], str, Dimension, str, str, str]] = [
    # Visual / Style
    (
        re.compile(
            r"\b(modern|clean|minimal|minimalist|sleek|professional|premium|fresh|nice|attractive|stunning|trustworthy)\b",
            re.IGNORECASE,
        ),
        "visual_style",
        Dimension.CONSTRAINTS,
        "visual_style",
        "Visual style",
        "Subjective visual term with no brand guidelines, layout direction, or reference sites.",
    ),
    # Timeline / Urgency
    (
        re.compile(
            r"\b(quickly|fast|asap|urgent|urgently|soon|right away|rush|immediately)\b",
            re.IGNORECASE,
        ),
        "timeline",
        Dimension.DATES,
        "timeline",
        "Timeline / urgency",
        "Vague urgency term with no concrete launch date, milestone, or deadline.",
    ),
    # Scope / Complexity
    (
        re.compile(
            r"\b(simple|basic|standard|straightforward|normal|few pages|some features|etc\.?|and more|things like that)\b",
            re.IGNORECASE,
        ),
        "scope_complexity",
        Dimension.FEATURES,
        "features",
        "Scope complexity",
        "Open-ended scope phrasing without an explicit page or feature list.",
    ),
]

_EMAIL_HEADER_LINE_RE = re.compile(r"^(From|Sent|Date|To|Cc|Subject|On .+ wrote):\s*.*$", re.IGNORECASE | re.MULTILINE)

_CONCRETE_DATE_RE = re.compile(
    r"\b("
    r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|"
    r"Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?"
    r"|\d{4}-\d{2}-\d{2}"
    r"|\d{1,2}/\d{1,2}/\d{2,4}"
    r"|Q[1-4]\s*(?:\d{4})?"
    r")\b",
    re.IGNORECASE,
)

_DATE_PATTERN_RE = re.compile(
    r"\b("
    r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|"
    r"Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?"
    r"|\d{4}-\d{2}-\d{2}"
    r"|\d{1,2}/\d{1,2}/\d{2,4}"
    r"|Q[1-4]\s*(?:\d{4})?"
    r"|(?:next|this)\s+(?:week|month|quarter|Monday|Tuesday|Wednesday|Thursday|Friday)"
    r")\b",
    re.IGNORECASE,
)

_BUDGET_PATTERN_RE = re.compile(
    r"(?:[$€£₹]\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?[kKmM])?(?:/mo|/month|/yr)?|\b\d[\d,]*\s?(?:USD|EUR|GBP|INR)\b)",
    re.IGNORECASE,
)


def _header_ranges(raw_text: str) -> list[tuple[int, int]]:
    return [(m.start(), m.end()) for m in _EMAIL_HEADER_LINE_RE.finditer(raw_text)]


def _in_ranges(pos: int, ranges: list[tuple[int, int]]) -> bool:
    return any(start <= pos < end for start, end in ranges)


def scan_client_message(raw_text: str) -> PreScanResult:
    """Scan raw_text for vague terms, date expressions, date conflicts, and budget patterns."""
    header_spans = _header_ranges(raw_text)

    vague_hits: list[LexiconHit] = []
    for pattern, category, dimension, field_key, label, reason in _VAGUE_LEXICON:
        for match in pattern.finditer(raw_text):
            if _in_ranges(match.start(), header_spans):
                continue
            vague_hits.append(
                LexiconHit(
                    term=match.group(0),
                    category=category,  # type: ignore[arg-type]
                    dimension=dimension,
                    field_key=field_key,
                    label=label,
                    reason=f'"{match.group(0)}": {reason}',
                    start_char=match.start(),
                    end_char=match.end(),
                )
            )

    date_hits: list[DatePatternHit] = []
    concrete_date_tokens: set[str] = set()
    for match in _DATE_PATTERN_RE.finditer(raw_text):
        is_hdr = _in_ranges(match.start(), header_spans)
        token = match.group(0)
        date_hits.append(
            DatePatternHit(
                matched_text=token,
                start_char=match.start(),
                end_char=match.end(),
                is_header=is_hdr,
            )
        )
        if not is_hdr and _CONCRETE_DATE_RE.fullmatch(token.strip()):
            concrete_date_tokens.add(re.sub(r"\s+", " ", token.strip().lower()))

    has_conflicting_dates = len(concrete_date_tokens) >= 2

    budget_hits: list[tuple[str, int, int]] = []
    for match in _BUDGET_PATTERN_RE.finditer(raw_text):
        if not _in_ranges(match.start(), header_spans):
            budget_hits.append((match.group(0), match.start(), match.end()))

    return PreScanResult(
        vague_hits=vague_hits,
        date_hits=date_hits,
        has_conflicting_dates=has_conflicting_dates,
        budget_hits=budget_hits,
    )
