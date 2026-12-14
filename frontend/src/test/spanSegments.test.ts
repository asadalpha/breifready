import { describe, expect, it } from 'vitest';
import type { FindingItem } from '../types/brief';
import { buildTextSegments } from '../utils/spanSegments';

describe('buildTextSegments', () => {
  it('slices overlapping confirmed and unclear spans cleanly without dropping text', () => {
    const raw = 'Build a modern website quickly.';
    const findings: FindingItem[] = [
      {
        id: 'f1',
        dimension: 'deliverables',
        label: 'Deliverable',
        value: 'Website',
        status: 'confirmed',
        source: 'model',
        quote_span: { quote: 'website', start_char: 15, end_char: 22, match_type: 'exact' },
      },
      {
        id: 'f2',
        dimension: 'constraints',
        label: 'Style',
        value: 'modern',
        status: 'unclear',
        source: 'lexicon',
        quote_span: { quote: 'modern website', start_char: 8, end_char: 22, match_type: 'exact' },
      },
    ];

    const segments = buildTextSegments(raw, findings);
    expect(segments.map((s) => s.text).join('')).toBe(raw);
    const websiteSeg = segments.find((s) => s.text === 'website');
    expect(websiteSeg?.findingIds).toEqual(['f1', 'f2']);
    expect(websiteSeg?.primaryStatus).toBe('unclear');
  });
});
