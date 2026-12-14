import type { FindingItem, ItemStatus } from '../types/brief';

export interface TextSegment {
  text: string;
  start: number;
  end: number;
  findingIds: string[];
  primaryStatus: ItemStatus | null;
}

/**
 * Split rawText into non-overlapping segments covering every verified QuoteSpan.
 * Handles overlapping spans cleanly while preserving exact character order.
 */
export function buildTextSegments(rawText: string, findings: FindingItem[]): TextSegment[] {
  if (!rawText) return [];

  const spans = findings
    .filter((f) => f.quote_span != null && (f.status === 'confirmed' || f.status === 'unclear'))
    .map((f) => ({
      id: f.id,
      status: f.status,
      start: Math.max(0, Math.min(rawText.length, f.quote_span!.start_char)),
      end: Math.max(0, Math.min(rawText.length, f.quote_span!.end_char)),
    }))
    .filter((s) => s.end > s.start);

  if (spans.length === 0) {
    return [
      {
        text: rawText,
        start: 0,
        end: rawText.length,
        findingIds: [],
        primaryStatus: null,
      },
    ];
  }

  const boundaries = new Set<number>([0, rawText.length]);
  for (const s of spans) {
    boundaries.add(s.start);
    boundaries.add(s.end);
  }
  const sorted = Array.from(boundaries).sort((a, b) => a - b);

  const segments: TextSegment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end <= start) continue;

    const covering = spans.filter((s) => s.start <= start && s.end >= end);
    let primaryStatus: ItemStatus | null = null;
    if (covering.some((s) => s.status === 'unclear')) {
      primaryStatus = 'unclear';
    } else if (covering.some((s) => s.status === 'confirmed')) {
      primaryStatus = 'confirmed';
    }

    segments.push({
      text: rawText.slice(start, end),
      start,
      end,
      findingIds: covering.map((s) => s.id),
      primaryStatus,
    });
  }

  return segments;
}
