import type { FindingItem, QuoteSpan, RawExtractedItem } from './types';

const CHAR_FOLD: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u00a0': ' ',
};

function buildNormalizedIndex(rawText: string): [string, number[]] {
  const normChars: string[] = [];
  const idxMap: number[] = [];
  let prevSpace = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    const mapped = CHAR_FOLD[ch] ?? ch;
    if (/\s/.test(mapped)) {
      if (!prevSpace && normChars.length > 0) {
        normChars.push(' ');
        idxMap.push(i);
        prevSpace = true;
      }
      continue;
    }
    prevSpace = false;
    const folded = mapped.normalize('NFC');
    for (const sub of folded) {
      normChars.push(sub);
      idxMap.push(i);
    }
  }

  if (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
    idxMap.pop();
  }

  return [normChars.join(''), idxMap];
}

function normalizeQuery(quote: string): string {
  return Array.from(quote)
    .map((ch) => CHAR_FOLD[ch] ?? ch)
    .join('')
    .trim()
    .replace(/\s+/g, ' ');
}

export function locateQuoteSpan(
  rawText: string,
  quote?: string | null,
): QuoteSpan | null {
  if (!quote) return null;
  const candidate = quote.trim();
  if (candidate.length < 2) return null;
  if (candidate.includes('...') && !rawText.includes('...')) return null;

  const exactIdx = rawText.indexOf(candidate);
  if (exactIdx !== -1) {
    return {
      quote: rawText.slice(exactIdx, exactIdx + candidate.length),
      start_char: exactIdx,
      end_char: exactIdx + candidate.length,
      match_type: 'exact',
    };
  }

  const [normRaw, idxMap] = buildNormalizedIndex(rawText);
  const normQuery = normalizeQuery(candidate);
  if (normQuery.length < 2 || !normRaw) return null;

  let normPos = normRaw.indexOf(normQuery);
  if (normPos === -1) {
    normPos = normRaw.toLowerCase().indexOf(normQuery.toLowerCase());
  }
  if (normPos === -1) return null;

  const normEnd = normPos + normQuery.length - 1;
  const rawStart = idxMap[normPos];
  const rawEnd = idxMap[normEnd] + 1;
  return {
    quote: rawText.slice(rawStart, rawEnd),
    start_char: rawStart,
    end_char: rawEnd,
    match_type: 'normalized',
  };
}

export function verifyExtractedItems(
  rawText: string,
  rawItems: RawExtractedItem[],
  source: 'model' | 'rule_fallback' = 'model',
): { findings: FindingItem[]; verifiedCount: number; downgradedCount: number } {
  const findings: FindingItem[] = [];
  let verifiedCount = 0;
  let downgradedCount = 0;

  rawItems.forEach((item, index) => {
    const id = `item_${index + 1}`;
    if (item.status === 'missing') {
      findings.push({
        id,
        dimension: item.dimension,
        field_key: item.field_key ?? null,
        label: item.label,
        value: item.summary,
        status: 'missing',
        reason: item.reason ?? 'Not stated in the client message.',
        quote_span: null,
        source,
      });
      return;
    }

    const span = locateQuoteSpan(rawText, item.verbatim_quote);
    if (span) {
      verifiedCount++;
      findings.push({
        id,
        dimension: item.dimension,
        field_key: item.field_key ?? null,
        label: item.label,
        value: item.summary,
        status: item.status,
        reason: item.reason ?? null,
        quote_span: span,
        source,
      });
    } else {
      downgradedCount++;
      findings.push({
        id,
        dimension: item.dimension,
        field_key: item.field_key ?? null,
        label: item.label,
        value: item.summary,
        status: 'missing',
        reason:
          'Unverified claim downgraded to Missing: no matching verbatim quote found in source.',
        quote_span: null,
        source,
        downgraded_from: item.status,
        downgrade_note: `Model marked '${item.status}' with unverified quote; downgraded for confirmation.`,
      });
    }
  });

  return { findings, verifiedCount, downgradedCount };
}
