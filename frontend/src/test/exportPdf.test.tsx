import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RequestListView } from '../components/RequestListView';
import type { ClientQuestion, DraftBrief } from '../types/brief';
import { exportClientBriefPdf } from '../utils/exportPdf';

describe('exportClientBriefPdf', () => {
  it('generates a sanitized client brief PDF filename without throwing', () => {
    const brief: DraftBrief = {
      scope_type: 'brand_design',
      scope_label: 'Brand & Visual Design',
      summary: 'Confirmed brand & visual design scope: Logo design.',
      core_deliverable: 'Logo design',
      pages: 'To be confirmed',
      timeline: 'To be confirmed',
      budget: 'To be confirmed',
      content_owner: 'To be confirmed',
      hosting_owner: 'To be confirmed',
      definition_of_done: 'To be confirmed',
      scoped_fields: [
        { key: 'core_deliverable', label: 'Deliverable', value: 'Logo design' },
        { key: 'formats_dimensions', label: 'Formats & dimensions', value: 'SVG, PDF' },
        { key: 'timeline', label: 'Launch / delivery date', value: 'To be confirmed' },
      ],
      deliverables_checklist: [
        { id: 'chk_1', finding_id: 'f1', title: 'Logo design', checked: false },
      ],
      confirmed_constraints: [],
      confirmed_responsibilities: [],
    };
    const questions: ClientQuestion[] = [
      {
        id: 'q1',
        priority: 'blocker',
        rank: 1,
        question: 'What target delivery date are you aiming for?',
        linked_item_ids: ['f2'],
        resolved: false,
      },
    ];

    const filename = exportClientBriefPdf(brief, questions);
    expect(filename).toBe('briefready-logo-design.pdf');
  });
});

describe('RequestListView', () => {
  it('renders saved requests list with scope label and counts', () => {
    const onOpen = vi.fn();
    const onDelete = vi.fn();
    render(
      <RequestListView
        loading={false}
        onOpen={onOpen}
        onDelete={onDelete}
        briefs={[
          {
            id: '1',
            slug: 'abc123',
            title: 'Logo design',
            scope_label: 'Brand & Visual Design',
            core_deliverable: 'Logo design',
            confirmed_count: 2,
            unclear_count: 1,
            missing_count: 4,
            created_at: '2026-12-14T00:00:00Z',
            updated_at: '2026-12-14T00:00:00Z',
          },
        ]}
      />,
    );

    expect(screen.getByText('Recent Requests (1)')).toBeInTheDocument();
    expect(screen.getByText('Logo design')).toBeInTheDocument();
    expect(screen.getByText(/Brand & Visual Design/)).toBeInTheDocument();
    expect(screen.getByText('2 confirmed')).toBeInTheDocument();
  });
});
