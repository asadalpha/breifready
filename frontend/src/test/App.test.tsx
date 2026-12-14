import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { AnalysisResult } from '../types/brief';

const MOCK_RESULT: AnalysisResult = {
  schema_version: '1.0',
  raw_text: 'Build a modern website quickly.',
  findings: [
    {
      id: 'item_1',
      dimension: 'deliverables',
      field_key: 'core_deliverable',
      label: 'Core deliverable',
      value: 'Website',
      status: 'confirmed',
      source: 'model',
      quote_span: { quote: 'website', start_char: 15, end_char: 22, match_type: 'exact' },
    },
    {
      id: 'lex_2',
      dimension: 'dates',
      field_key: 'timeline',
      label: 'Timeline / urgency',
      value: 'Ambiguous term "quickly"',
      status: 'unclear',
      reason: '"quickly": Vague urgency term.',
      source: 'lexicon',
      quote_span: { quote: 'quickly', start_char: 23, end_char: 30, match_type: 'exact' },
    },
  ],
  draft_brief: {
    summary: "Confirmed scope: Website. Unresolved items remain marked 'To be confirmed'.",
    core_deliverable: 'Website',
    pages: 'To be confirmed',
    timeline: 'To be confirmed',
    budget: 'To be confirmed',
    content_owner: 'To be confirmed',
    hosting_owner: 'To be confirmed',
    definition_of_done: 'To be confirmed',
    deliverables_checklist: [
      { id: 'chk_1', finding_id: 'item_1', title: 'Website', checked: false },
    ],
    confirmed_constraints: [],
    confirmed_responsibilities: [],
  },
  questions: [
    {
      id: 'q_1',
      priority: 'blocker',
      rank: 1,
      question: 'What specific launch date or milestone does "quickly" mean?',
      linked_item_ids: ['lex_2'],
      resolved: false,
    },
  ],
  meta: {
    analysis_ms: 42,
    model_id: 'qwen/qwen-2.5-7b-instruct',
    used_fallback: false,
    schema_retry_count: 0,
    total_findings: 2,
    confirmed_count: 1,
    unclear_count: 1,
    missing_count: 0,
    quotes_verified_count: 2,
    quotes_downgraded_count: 0,
  },
};

describe('App split review', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders analyzed findings, two-way highlight, and live brief sync', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/samples')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/analyze')) {
        return new Response(JSON.stringify(MOCK_RESULT), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    render(<App />);
    const textarea = screen.getByLabelText('Paste client message');
    fireEvent.change(textarea, { target: { value: 'Build a modern website quickly.' } });
    fireEvent.click(screen.getByRole('button', { name: /analyze request/i }));

    await waitFor(() => {
      expect(screen.getByText('Original Message')).toBeInTheDocument();
    });

    // Clicking highlighted span in Source Viewer activates corresponding finding
    const highlightedQuickly = screen.getByRole('button', { name: 'quickly' });
    fireEvent.click(highlightedQuickly);
    expect(highlightedQuickly).toHaveAttribute('aria-pressed', 'true');

    // Reclassifying timeline finding to Confirmed resolves linked question
    const statusSelect = screen.getByLabelText('Change status for Timeline / urgency');
    fireEvent.change(statusSelect, { target: { value: 'confirmed' } });

    expect(screen.getByRole('button', { name: /Questions \(0\)/i })).toBeInTheDocument();
  });
});
