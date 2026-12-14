import type { PreScanResult } from './scanner';
import { getSlotsForScope } from './scopeClassifier';
import type {
  ClientQuestion,
  DeliverableChecklistItem,
  DraftBrief,
  FindingItem,
  QuestionPriority,
  QuoteSpan,
  RawQuestionItem,
  ScopedBriefField,
  ScopeType,
} from './types';

function spansOverlap(a: QuoteSpan, b: QuoteSpan): boolean {
  return !(a.end_char <= b.start_char || b.end_char <= a.start_char);
}

export function mergePrescanFindings(
  rawText: string,
  findings: FindingItem[],
  prescan: PreScanResult,
  scopeType: ScopeType,
): FindingItem[] {
  const merged = [...findings];
  let nextIdx = merged.length + 1;

  for (const hit of prescan.vague_hits) {
    const hitSpan: QuoteSpan = {
      quote: rawText.slice(hit.start_char, hit.end_char),
      start_char: hit.start_char,
      end_char: hit.end_char,
      match_type: 'exact',
    };
    const covered = merged.some((f) => f.quote_span && spansOverlap(f.quote_span, hitSpan));
    if (!covered) {
      merged.push({
        id: `lex_${nextIdx++}`,
        dimension: hit.dimension,
        field_key: hit.field_key,
        label: hit.label,
        value: `Ambiguous term "${hit.term}"`,
        status: 'unclear',
        reason: hit.reason,
        quote_span: hitSpan,
        source: 'lexicon',
      });
    }
  }

  if (prescan.has_conflicting_dates) {
    const nonHdr = prescan.date_hits.filter((d) => !d.is_header);
    if (nonHdr.length > 0) {
      const firstDate = nonHdr[0];
      const conflicts = Array.from(new Set(nonHdr.map((d) => d.matched_text))).join(', ');
      merged.push({
        id: `conflict_${nextIdx++}`,
        dimension: 'dates',
        field_key: 'timeline',
        label: 'Conflicting deadlines',
        value: `Multiple dates mentioned: ${conflicts}`,
        status: 'unclear',
        reason:
          'Message contains multiple different target dates; clarify which date is final.',
        quote_span: {
          quote: rawText.slice(firstDate.start_char, firstDate.end_char),
          start_char: firstDate.start_char,
          end_char: firstDate.end_char,
          match_type: 'exact',
        },
        source: 'lexicon',
      });
    }
  }

  const presentKeys = new Set(merged.map((f) => f.field_key).filter(Boolean));
  for (const slot of getSlotsForScope(scopeType)) {
    if (!presentKeys.has(slot.field_key)) {
      merged.push({
        id: `gap_${nextIdx++}`,
        dimension: slot.dimension,
        field_key: slot.field_key,
        label: slot.label,
        value: 'To be confirmed',
        status: 'missing',
        reason: slot.missing_reason,
        quote_span: null,
        source: 'lexicon',
      });
    }
  }

  return merged;
}

export function buildDraftBrief(
  findings: FindingItem[],
  scopeType: ScopeType,
  scopeLabel: string,
): DraftBrief {
  const confirmed = findings.filter((f) => f.status === 'confirmed');
  const firstConfirmed = (key: string): string => {
    const found = confirmed.find((i) => i.field_key === key);
    return found ? found.value : 'To be confirmed';
  };

  let coreDeliverable = firstConfirmed('core_deliverable');
  if (coreDeliverable === 'To be confirmed') {
    const fallbackDeliv = confirmed.find(
      (i) => i.dimension === 'deliverables' && i.field_key !== 'page_count',
    );
    if (fallbackDeliv) coreDeliverable = fallbackDeliv.value;
  }

  const checklist: DeliverableChecklistItem[] = confirmed
    .filter((i) => i.dimension === 'deliverables' || i.dimension === 'features')
    .map((i, idx) => ({
      id: `chk_${idx + 1}`,
      finding_id: i.id,
      title: i.value,
      checked: false,
    }));

  const confirmedConstraints = Array.from(
    new Set(confirmed.filter((i) => i.dimension === 'constraints').map((i) => i.value)),
  );
  const confirmedResponsibilities = Array.from(
    new Set(confirmed.filter((i) => i.dimension === 'responsibilities').map((i) => i.value)),
  );

  const scopedFields: ScopedBriefField[] = [
    { key: 'core_deliverable', label: 'Deliverable', value: coreDeliverable },
  ];
  for (const slot of getSlotsForScope(scopeType)) {
    if (slot.field_key === 'core_deliverable' || slot.field_key === 'features') continue;
    scopedFields.push({
      key: slot.field_key,
      label: slot.label,
      value: firstConfirmed(slot.field_key),
    });
  }

  let summary: string;
  if (coreDeliverable !== 'To be confirmed') {
    summary = `Confirmed ${scopeLabel.toLowerCase()} scope: ${coreDeliverable}. Unresolved items remain marked 'To be confirmed'.`;
  } else if (confirmed.length > 0) {
    summary = `Partial ${scopeLabel.toLowerCase()} scope confirmed. Unresolved items remain marked 'To be confirmed'.`;
  } else {
    summary =
      'No concrete deliverables confirmed yet. Review unclear terms and confirm open items with the client.';
  }

  return {
    scope_type: scopeType,
    scope_label: scopeLabel,
    summary,
    core_deliverable: coreDeliverable,
    pages: firstConfirmed('page_count'),
    timeline: firstConfirmed('timeline'),
    budget: firstConfirmed('budget'),
    content_owner: firstConfirmed('content_owner'),
    hosting_owner: firstConfirmed('hosting_domain'),
    definition_of_done: firstConfirmed('definition_of_done'),
    scoped_fields: scopedFields,
    deliverables_checklist: checklist,
    confirmed_constraints: confirmedConstraints,
    confirmed_responsibilities: confirmedResponsibilities,
  };
}

function questionForFinding(
  finding: FindingItem,
  scopeType: ScopeType,
): [QuestionPriority, string] {
  const quoted = finding.quote_span?.quote;

  if (finding.field_key === 'timeline') {
    if (quoted) {
      return ['blocker', `What specific delivery date or milestone does "${quoted}" mean?`];
    }
    return ['blocker', 'What target delivery date or milestone are you aiming for?'];
  }

  if (finding.field_key === 'visual_style' && quoted) {
    if (scopeType === 'brand_design') {
      return [
        'scope',
        `Can you share 1–2 visual references or moodboards that match what "${quoted}" means to you?`,
      ];
    }
    return [
      'scope',
      `Can you share 1–2 reference examples that match what "${quoted}" means to you?`,
    ];
  }

  for (const slot of getSlotsForScope(scopeType)) {
    if (finding.field_key === slot.field_key) {
      return [slot.priority, slot.question_template];
    }
  }

  const prio: QuestionPriority =
    finding.dimension === 'deliverables' || finding.dimension === 'dates'
      ? 'blocker'
      : finding.dimension === 'features'
        ? 'scope'
        : 'logistics';

  if (quoted) {
    return [prio, `Could you clarify what you need for "${quoted}" (${finding.label.toLowerCase()})?`];
  }
  return [prio, `Could you confirm the requirements for ${finding.label.toLowerCase()}?`];
}

export function buildRankedQuestions(
  findings: FindingItem[],
  suggestedQuestions: RawQuestionItem[],
  scopeType: ScopeType,
  maxQuestions = 6,
): ClientQuestion[] {
  const open = findings.filter((f) => f.status === 'unclear' || f.status === 'missing');
  if (open.length === 0) return [];

  const order: Record<QuestionPriority, number> = { blocker: 0, scope: 1, logistics: 2 };
  const grouped = new Map<string, FindingItem[]>();
  for (const f of open) {
    const key = f.field_key || f.label.trim().toLowerCase();
    const list = grouped.get(key) ?? [];
    list.push(f);
    grouped.set(key, list);
  }

  const candidates: Array<[QuestionPriority, string, string[]]> = [];
  for (const [dedupKey, items] of grouped.entries()) {
    const primary = items.find((i) => i.status === 'unclear') ?? items[0];
    let [prio, qText] = questionForFinding(primary, scopeType);

    if (!primary.quote_span) {
      const match = suggestedQuestions.find((sq) => {
        const rel = sq.related_label.trim().toLowerCase();
        return rel === primary.label.trim().toLowerCase() || rel === dedupKey;
      });
      if (match) {
        qText = match.question;
        prio = match.priority;
      }
    }
    candidates.push([prio, qText, items.map((i) => i.id)]);
  }

  candidates.sort((a, b) => order[a[0]] - order[b[0]]);

  return candidates.slice(0, maxQuestions).map(([prio, qText, linkedIds], idx) => ({
    id: `q_${idx + 1}`,
    priority: prio,
    rank: idx + 1,
    question: qText,
    linked_item_ids: linkedIds,
    resolved: false,
  }));
}
