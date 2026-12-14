import { describe, expect, it } from 'vitest';
import type { ClientQuestion, FindingItem } from '../types/brief';
import { recomputeDraftBrief, syncQuestionsWithFindings } from '../utils/briefSync';

describe('briefSync', () => {
  it('keeps unresolved fields as To be confirmed and updates when reclassified to Confirmed', () => {
    const findings: FindingItem[] = [
      {
        id: 'f1',
        dimension: 'deliverables',
        field_key: 'core_deliverable',
        label: 'Core deliverable',
        value: 'Website',
        status: 'confirmed',
        source: 'model',
        quote_span: { quote: 'website', start_char: 0, end_char: 7, match_type: 'exact' },
      },
      {
        id: 'f2',
        dimension: 'dates',
        field_key: 'timeline',
        label: 'Timeline',
        value: 'May 15',
        status: 'unclear',
        source: 'lexicon',
      },
    ];

    const initialBrief = recomputeDraftBrief(findings);
    expect(initialBrief.core_deliverable).toBe('Website');
    expect(initialBrief.timeline).toBe('To be confirmed');
    expect(initialBrief.pages).toBe('To be confirmed');

    const questions: ClientQuestion[] = [
      {
        id: 'q1',
        priority: 'blocker',
        rank: 1,
        question: 'What is the target date?',
        linked_item_ids: ['f2'],
        resolved: false,
      },
    ];

    const confirmedFindings = findings.map((f) =>
      f.id === 'f2' ? { ...f, status: 'confirmed' as const } : f,
    );
    const updatedBrief = recomputeDraftBrief(confirmedFindings, initialBrief);
    const updatedQuestions = syncQuestionsWithFindings(questions, confirmedFindings);

    expect(updatedBrief.timeline).toBe('May 15');
    expect(updatedQuestions[0].resolved).toBe(true);
  });
});
