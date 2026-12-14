import type { ClientQuestion, DraftBrief } from '../types/brief';

export type CopyFormat = 'markdown' | 'plain';

export function formatBriefText(brief: DraftBrief, format: CopyFormat): string {
  const fields =
    brief.scoped_fields && brief.scoped_fields.length > 0
      ? brief.scoped_fields.map((f) => ({ label: f.label, value: f.value }))
      : [
          { label: 'Deliverable', value: brief.core_deliverable },
          { label: 'Pages', value: brief.pages },
          { label: 'Timeline', value: brief.timeline },
          { label: 'Budget', value: brief.budget },
          { label: 'Content & Assets', value: brief.content_owner },
          { label: 'Hosting & Domain', value: brief.hosting_owner },
          { label: 'Definition of Done', value: brief.definition_of_done },
        ];

  if (format === 'markdown') {
    const lines = [
      `## Project Brief${brief.scope_label ? ` (${brief.scope_label})` : ''}`,
      '',
      brief.summary,
      '',
      ...fields.map((f) => `- **${f.label}:** ${f.value}`),
    ];
    if (brief.confirmed_constraints.length > 0) {
      lines.push('', '### Confirmed Constraints');
      for (const c of brief.confirmed_constraints) lines.push(`- ${c}`);
    }
    if (brief.confirmed_responsibilities.length > 0) {
      lines.push('', '### Confirmed Responsibilities');
      for (const r of brief.confirmed_responsibilities) lines.push(`- ${r}`);
    }
    return lines.join('\n');
  }

  const lines = [
    `PROJECT BRIEF${brief.scope_label ? ` (${brief.scope_label.toUpperCase()})` : ''}`,
    brief.summary,
    '',
    ...fields.map((f) => `${f.label}: ${f.value}`),
  ];
  if (brief.confirmed_constraints.length > 0) {
    lines.push('', 'Confirmed Constraints:', ...brief.confirmed_constraints.map((c) => `- ${c}`));
  }
  if (brief.confirmed_responsibilities.length > 0) {
    lines.push(
      '',
      'Confirmed Responsibilities:',
      ...brief.confirmed_responsibilities.map((r) => `- ${r}`),
    );
  }
  return lines.join('\n');
}

export function formatChecklistText(brief: DraftBrief, format: CopyFormat): string {
  if (brief.deliverables_checklist.length === 0) {
    return format === 'markdown'
      ? '## Deliverables Checklist\n\n- [ ] To be confirmed'
      : 'DELIVERABLES CHECKLIST\n[ ] To be confirmed';
  }

  if (format === 'markdown') {
    return [
      '## Deliverables Checklist',
      '',
      ...brief.deliverables_checklist.map((item) => `- [${item.checked ? 'x' : ' '}] ${item.title}`),
    ].join('\n');
  }

  return [
    'DELIVERABLES CHECKLIST',
    ...brief.deliverables_checklist.map((item) => `[${item.checked ? 'x' : ' '}] ${item.title}`),
  ].join('\n');
}

export function formatClientMessage(questions: ClientQuestion[], format: CopyFormat): string {
  const active = questions.filter((q) => !q.resolved);
  if (active.length === 0) {
    return 'Thanks for sharing the details! Everything looks clear to get started.';
  }

  if (format === 'markdown') {
    return [
      'Thanks for sending this over! Before I put together the final plan and timeline, could you confirm a few quick details?',
      '',
      ...active.map((q, idx) => `${idx + 1}. ${q.question}`),
    ].join('\n');
  }

  return [
    'Thanks for sending this over! Before I put together the final plan and timeline, could you confirm a few quick details?',
    '',
    ...active.map((q, idx) => `${idx + 1}. ${q.question}`),
  ].join('\n');
}
