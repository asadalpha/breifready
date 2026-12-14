import type {
  ClientQuestion,
  DeliverableChecklistItem,
  DraftBrief,
  FindingItem,
} from '../types/brief';

/**
 * Recompute DraftBrief strictly from Confirmed findings.
 * Unresolved fields always default to "To be confirmed".
 */
export function recomputeDraftBrief(
  findings: FindingItem[],
  previousBrief?: DraftBrief,
): DraftBrief {
  const confirmed = findings.filter((f) => f.status === 'confirmed');

  const firstConfirmed = (slotKey: string): string => {
    const found = confirmed.find((f) => f.field_key === slotKey);
    return found ? found.value : 'To be confirmed';
  };

  let coreDeliverable = firstConfirmed('core_deliverable');
  if (coreDeliverable === 'To be confirmed') {
    const fallbackDeliv = confirmed.find(
      (f) => f.dimension === 'deliverables' && f.field_key !== 'page_count',
    );
    if (fallbackDeliv) coreDeliverable = fallbackDeliv.value;
  }

  const prevCheckedByFinding = new Map<string, boolean>();
  for (const item of previousBrief?.deliverables_checklist ?? []) {
    prevCheckedByFinding.set(item.finding_id, item.checked);
  }

  const checklist: DeliverableChecklistItem[] = confirmed
    .filter((f) => f.dimension === 'deliverables' || f.dimension === 'features')
    .map((f, idx) => ({
      id: `chk_${idx + 1}`,
      finding_id: f.id,
      title: f.value,
      checked: prevCheckedByFinding.get(f.id) ?? false,
    }));

  const confirmedConstraints = Array.from(
    new Set(confirmed.filter((f) => f.dimension === 'constraints').map((f) => f.value)),
  );
  const confirmedResponsibilities = Array.from(
    new Set(confirmed.filter((f) => f.dimension === 'responsibilities').map((f) => f.value)),
  );

  let summary: string;
  if (coreDeliverable !== 'To be confirmed') {
    summary = `Confirmed scope: ${coreDeliverable}. Unresolved items remain marked 'To be confirmed'.`;
  } else if (confirmed.length > 0) {
    summary = "Partial scope confirmed from client message. Unresolved items remain marked 'To be confirmed'.";
  } else {
    summary =
      'No concrete deliverables confirmed yet. Review unclear terms and confirm open items with the client.';
  }

  const scopedFields = (previousBrief?.scoped_fields ?? []).map((sf) => {
    if (sf.key === 'core_deliverable') {
      return { ...sf, value: coreDeliverable };
    }
    return { ...sf, value: firstConfirmed(sf.key) };
  });

  return {
    scope_type: previousBrief?.scope_type,
    scope_label: previousBrief?.scope_label,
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

/**
 * Mark questions resolved automatically when all linked findings are Confirmed.
 */
export function syncQuestionsWithFindings(
  questions: ClientQuestion[],
  findings: FindingItem[],
): ClientQuestion[] {
  const statusById = new Map(findings.map((f) => [f.id, f.status]));
  return questions.map((q) => {
    if (q.linked_item_ids.length === 0) return q;
    const allConfirmed = q.linked_item_ids.every((id) => statusById.get(id) === 'confirmed');
    return { ...q, resolved: allConfirmed };
  });
}
