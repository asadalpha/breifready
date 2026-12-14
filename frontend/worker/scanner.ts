import type { Dimension } from './types';

export interface LexiconHit {
  term: string;
  category: 'visual_style' | 'timeline' | 'scope_complexity';
  dimension: Dimension;
  field_key: string;
  label: string;
  reason: string;
  start_char: number;
  end_char: number;
}

export interface DatePatternHit {
  matched_text: string;
  start_char: number;
  end_char: number;
  is_header: boolean;
}

export interface PreScanResult {
  vague_hits: LexiconHit[];
  date_hits: DatePatternHit[];
  has_conflicting_dates: boolean;
  budget_hits: Array<[string, number, number]>;
}

const VAGUE_LEXICON: Array<{
  pattern: RegExp;
  category: 'visual_style' | 'timeline' | 'scope_complexity';
  dimension: Dimension;
  field_key: string;
  label: string;
  reason: string;
}> = [
  {
    pattern:
      /\b(modern|clean|minimal|minimalist|sleek|professional|premium|fresh|nice|attractive|stunning|trustworthy)\b/gi,
    category: 'visual_style',
    dimension: 'constraints',
    field_key: 'visual_style',
    label: 'Visual style',
    reason: 'Subjective visual term with no brand guidelines, layout direction, or reference sites.',
  },
  {
    pattern: /\b(quickly|fast|asap|urgent|urgently|soon|right away|rush|immediately)\b/gi,
    category: 'timeline',
    dimension: 'dates',
    field_key: 'timeline',
    label: 'Timeline / urgency',
    reason: 'Vague urgency term with no concrete launch date, milestone, or deadline.',
  },
  {
    pattern:
      /\b(simple|basic|standard|straightforward|normal|few pages|some features|etc\.?|and more|things like that)\b/gi,
    category: 'scope_complexity',
    dimension: 'features',
    field_key: 'features',
    label: 'Scope complexity',
    reason: 'Open-ended scope phrasing without an explicit page or feature list.',
  },
];

const EMAIL_HEADER_LINE_RE = /^(From|Sent|Date|To|Cc|Subject|On .+ wrote):\s*.*$/gim;

const CONCRETE_DATE_RE =
  /^(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|Q[1-4]\s*(?:\d{4})?)$/i;

const DATE_PATTERN_RE =
  /\b((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|Q[1-4]\s*(?:\d{4})?|(?:next|this)\s+(?:week|month|quarter|Monday|Tuesday|Wednesday|Thursday|Friday))\b/gi;

const BUDGET_PATTERN_RE =
  /(?:[$€£₹]\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?[kKmM])?(?:\/mo|\/month|\/yr)?|\b\d[\d,]*\s?(?:USD|EUR|GBP|INR)\b)/gi;

function inRanges(pos: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([start, end]) => pos >= start && pos < end);
}

export function scanClientMessage(rawText: string): PreScanResult {
  const headerSpans: Array<[number, number]> = [];
  for (const m of rawText.matchAll(EMAIL_HEADER_LINE_RE)) {
    if (m.index !== undefined) headerSpans.push([m.index, m.index + m[0].length]);
  }

  const vagueHits: LexiconHit[] = [];
  for (const entry of VAGUE_LEXICON) {
    for (const m of rawText.matchAll(entry.pattern)) {
      if (m.index === undefined || inRanges(m.index, headerSpans)) continue;
      vagueHits.push({
        term: m[0],
        category: entry.category,
        dimension: entry.dimension,
        field_key: entry.field_key,
        label: entry.label,
        reason: `"${m[0]}": ${entry.reason}`,
        start_char: m.index,
        end_char: m.index + m[0].length,
      });
    }
  }

  const dateHits: DatePatternHit[] = [];
  const concreteTokens = new Set<string>();
  for (const m of rawText.matchAll(DATE_PATTERN_RE)) {
    if (m.index === undefined) continue;
    const isHeader = inRanges(m.index, headerSpans);
    const token = m[0];
    dateHits.push({
      matched_text: token,
      start_char: m.index,
      end_char: m.index + token.length,
      is_header: isHeader,
    });
    if (!isHeader && CONCRETE_DATE_RE.test(token.trim())) {
      concreteTokens.add(token.trim().toLowerCase().replace(/\s+/g, ' '));
    }
  }

  const budgetHits: Array<[string, number, number]> = [];
  for (const m of rawText.matchAll(BUDGET_PATTERN_RE)) {
    if (m.index === undefined || inRanges(m.index, headerSpans)) continue;
    budgetHits.push([m[0], m.index, m.index + m[0].length]);
  }

  return {
    vague_hits: vagueHits,
    date_hits: dateHits,
    has_conflicting_dates: concreteTokens.size >= 2,
    budget_hits: budgetHits,
  };
}
