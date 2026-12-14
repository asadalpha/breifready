"""Reconciles verified model items + deterministic lexicon/conflicts and builds scope-aware DraftBrief & ClientQuestions."""

from app.schemas.brief import (
    ClientQuestion,
    DeliverableChecklistItem,
    Dimension,
    DraftBrief,
    FindingItem,
    ItemStatus,
    QuestionPriority,
    QuoteSpan,
    RawQuestionItem,
    ScopedBriefField,
    ScopeType,
)
from app.services.scanner import PreScanResult
from app.services.scope_classifier import get_slots_for_scope


def _spans_overlap(a: QuoteSpan, b: QuoteSpan) -> bool:
    return not (a.end_char <= b.start_char or b.end_char <= a.start_char)


def merge_prescan_findings(
    raw_text: str,
    findings: list[FindingItem],
    prescan: PreScanResult,
    scope_type: ScopeType = ScopeType.WEBSITE,
) -> list[FindingItem]:
    """Ensure deterministic vague-term hits, conflicting dates, and scope-specific gaps are never missed."""
    merged = list(findings)
    next_idx = len(merged) + 1

    # 1. Inject vague lexicon hits if not already covered by an overlapping span
    for hit in prescan.vague_hits:
        hit_span = QuoteSpan(
            quote=raw_text[hit.start_char : hit.end_char],
            start_char=hit.start_char,
            end_char=hit.end_char,
            match_type="exact",
        )
        already_covered = any(
            f.quote_span is not None and _spans_overlap(f.quote_span, hit_span)
            for f in merged
        )
        if not already_covered:
            merged.append(
                FindingItem(
                    id=f"lex_{next_idx}",
                    dimension=hit.dimension,
                    field_key=hit.field_key,
                    label=hit.label,
                    value=f'Ambiguous term "{hit.term}"',
                    status=ItemStatus.UNCLEAR,
                    reason=hit.reason,
                    quote_span=hit_span,
                    source="lexicon",
                )
            )
            next_idx += 1

    # 2. Inject conflicting date alert if >= 2 distinct concrete dates appear in message body
    if prescan.has_conflicting_dates:
        non_hdr_dates = [d for d in prescan.date_hits if not d.is_header]
        first_date = non_hdr_dates[0]
        conflict_list = ", ".join(dict.fromkeys(d.matched_text for d in non_hdr_dates))
        merged.append(
            FindingItem(
                id=f"conflict_{next_idx}",
                dimension=Dimension.DATES,
                field_key="timeline",
                label="Conflicting deadlines",
                value=f"Multiple dates mentioned: {conflict_list}",
                status=ItemStatus.UNCLEAR,
                reason="Message contains multiple different target dates; clarify which date is final.",
                quote_span=QuoteSpan(
                    quote=raw_text[first_date.start_char : first_date.end_char],
                    start_char=first_date.start_char,
                    end_char=first_date.end_char,
                    match_type="exact",
                ),
                source="lexicon",
            )
        )
        next_idx += 1

    # 3. Guarantee scope-appropriate mandatory slots appear as Missing if unaddressed
    present_keys = {f.field_key for f in merged if f.field_key}
    for slot in get_slots_for_scope(scope_type):
        if slot.field_key not in present_keys:
            merged.append(
                FindingItem(
                    id=f"gap_{next_idx}",
                    dimension=slot.dimension,
                    field_key=slot.field_key,
                    label=slot.label,
                    value="To be confirmed",
                    status=ItemStatus.MISSING,
                    reason=slot.missing_reason,
                    quote_span=None,
                    source="lexicon",
                )
            )
            next_idx += 1

    return merged


def build_draft_brief(
    findings: list[FindingItem],
    scope_type: ScopeType = ScopeType.WEBSITE,
    scope_label: str = "Website",
) -> DraftBrief:
    """
    Build DraftBrief strictly from Confirmed findings, tailored to the detected ScopeType.
    Every unresolved field defaults explicitly to 'To be confirmed'.
    """
    confirmed = [f for f in findings if f.status == ItemStatus.CONFIRMED]

    def first_confirmed(slot_key: str) -> str:
        for item in confirmed:
            if item.field_key == slot_key:
                return item.value
        return "To be confirmed"

    core_deliverable = first_confirmed("core_deliverable")
    if core_deliverable == "To be confirmed":
        for item in confirmed:
            if item.dimension == Dimension.DELIVERABLES and item.field_key != "page_count":
                core_deliverable = item.value
                break

    checklist: list[DeliverableChecklistItem] = []
    for idx, item in enumerate(confirmed, start=1):
        if item.dimension in (Dimension.DELIVERABLES, Dimension.FEATURES):
            checklist.append(
                DeliverableChecklistItem(
                    id=f"chk_{idx}",
                    finding_id=item.id,
                    title=item.value,
                    checked=False,
                )
            )

    confirmed_constraints = list(
        dict.fromkeys(item.value for item in confirmed if item.dimension == Dimension.CONSTRAINTS)
    )
    confirmed_responsibilities = list(
        dict.fromkeys(item.value for item in confirmed if item.dimension == Dimension.RESPONSIBILITIES)
    )

    # Dynamic scoped fields driven by scope_type
    scoped_fields: list[ScopedBriefField] = [
        ScopedBriefField(key="core_deliverable", label="Deliverable", value=core_deliverable)
    ]
    for slot in get_slots_for_scope(scope_type):
        if slot.field_key in ("core_deliverable", "features"):
            continue
        scoped_fields.append(
            ScopedBriefField(
                key=slot.field_key,
                label=slot.label,
                value=first_confirmed(slot.field_key),
            )
        )

    if core_deliverable != "To be confirmed":
        summary = f"Confirmed {scope_label.lower()} scope: {core_deliverable}. Unresolved items remain marked 'To be confirmed'."
    elif confirmed:
        summary = f"Partial {scope_label.lower()} scope confirmed. Unresolved items remain marked 'To be confirmed'."
    else:
        summary = "No concrete deliverables confirmed yet. Review unclear terms and confirm open items with the client."

    return DraftBrief(
        scope_type=scope_type,
        scope_label=scope_label,
        summary=summary,
        core_deliverable=core_deliverable,
        pages=first_confirmed("page_count"),
        timeline=first_confirmed("timeline"),
        budget=first_confirmed("budget"),
        content_owner=first_confirmed("content_owner"),
        hosting_owner=first_confirmed("hosting_domain"),
        definition_of_done=first_confirmed("definition_of_done"),
        scoped_fields=scoped_fields,
        deliverables_checklist=checklist,
        confirmed_constraints=confirmed_constraints,
        confirmed_responsibilities=confirmed_responsibilities,
    )


def _question_for_finding(finding: FindingItem, scope_type: ScopeType) -> tuple[QuestionPriority, str]:
    """Generate a plain-English question for an Unclear or Missing finding."""
    quoted = finding.quote_span.quote if finding.quote_span else None

    if finding.field_key == "timeline":
        if quoted:
            return (
                QuestionPriority.BLOCKER,
                f'What specific delivery date or milestone does "{quoted}" mean?',
            )
        return (QuestionPriority.BLOCKER, "What target delivery date or milestone are you aiming for?")

    if finding.field_key == "visual_style" and quoted:
        if scope_type == ScopeType.BRAND_DESIGN:
            return (
                QuestionPriority.SCOPE,
                f'Can you share 1–2 visual references or moodboards that match what "{quoted}" means to you?',
            )
        return (
            QuestionPriority.SCOPE,
            f'Can you share 1–2 reference examples that match what "{quoted}" means to you?',
        )

    for slot in get_slots_for_scope(scope_type):
        if finding.field_key == slot.field_key:
            return slot.priority, slot.question_template

    if finding.dimension in (Dimension.DELIVERABLES, Dimension.DATES):
        prio = QuestionPriority.BLOCKER
    elif finding.dimension == Dimension.FEATURES:
        prio = QuestionPriority.SCOPE
    else:
        prio = QuestionPriority.LOGISTICS

    if quoted:
        return prio, f'Could you clarify what you need for "{quoted}" ({finding.label.lower()})?'
    return prio, f"Could you confirm the requirements for {finding.label.lower()}?"


def build_ranked_questions(
    findings: list[FindingItem],
    suggested_questions: list[RawQuestionItem],
    scope_type: ScopeType = ScopeType.WEBSITE,
    max_questions: int = 6,
) -> list[ClientQuestion]:
    """Build 3-6 severity-ranked, deduplicated plain-English questions linked to Unclear/Missing items."""
    open_findings = [f for f in findings if f.status in (ItemStatus.UNCLEAR, ItemStatus.MISSING)]
    if not open_findings:
        return []

    priority_order = {
        QuestionPriority.BLOCKER: 0,
        QuestionPriority.SCOPE: 1,
        QuestionPriority.LOGISTICS: 2,
    }

    grouped: dict[str, list[FindingItem]] = {}
    for f in open_findings:
        dedup_key = f.field_key or f.label.strip().lower()
        grouped.setdefault(dedup_key, []).append(f)

    candidates: list[tuple[QuestionPriority, str, list[str]]] = []
    for dedup_key, group_items in grouped.items():
        primary = next((i for i in group_items if i.status == ItemStatus.UNCLEAR), group_items[0])
        prio, q_text = _question_for_finding(primary, scope_type)

        if primary.quote_span is None:
            for sq in suggested_questions:
                if sq.related_label.strip().lower() in (primary.label.strip().lower(), dedup_key):
                    q_text = sq.question
                    prio = sq.priority
                    break

        candidates.append((prio, q_text, [i.id for i in group_items]))

    candidates.sort(key=lambda c: priority_order[c[0]])

    questions: list[ClientQuestion] = []
    for idx, (prio, q_text, linked_ids) in enumerate(candidates[:max_questions], start=1):
        questions.append(
            ClientQuestion(
                id=f"q_{idx}",
                priority=prio,
                rank=idx,
                question=q_text,
                linked_item_ids=linked_ids,
                resolved=False,
            )
        )
    return questions
