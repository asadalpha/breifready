import type { PreScanResult } from './scanner';
import { classifyScope } from './scopeClassifier';
import type { RawExtractedItem, RawLLMExtraction } from './types';

const DELIVERABLE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:e-?commerce\s+(?:site|store|website)|online\s+store)\b/i, 'E-commerce website'],
  [/\blanding\s+page\b/i, 'Landing page'],
  [/\bmobile\s+app(?:lication)?\b/i, 'Mobile application'],
  [/\bweb\s+app(?:lication)?\b/i, 'Web application'],
  [/\b(?:chrome|browser)\s+extension\b/i, 'Browser extension'],
  [/\b(?:slack|discord)\s+bot\b|\bautomation\b|\bscript\b|\bscraper\b/i, 'Automation / script'],
  [/\bdashboard\b/i, 'Dashboard'],
  [/\bwebsite\b/i, 'Website'],
  [/\bposter\b/i, 'Poster design'],
  [/\bicon\s+set\b|\bicons?\b/i, 'Icon set'],
  [/\blogo\b/i, 'Logo design'],
  [/\bbranding\b|\bbrand\s+(?:kit|guidelines|identity)\b/i, 'Branding package'],
  [/\bflyer\b|\bbrochure\b|\bpackaging\b/i, 'Print / visual design'],
  [/\btool\b|\bcli\b|\bcalculator\b/i, 'Software tool'],
];

const FEATURE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:contact|appointment\s+request|demo\s+booking|booking)\s+form\b/i, 'Form / booking flow'],
  [/\b(?:stripe\s+checkout|payments?|checkout)\b/i, 'Payment integration'],
  [/\bpricing\s+table\b/i, 'Pricing table'],
  [/\b(?:login|auth(?:entication)?|sign\s+in)\b/i, 'User authentication'],
  [/\bblog\b/i, 'Blog'],
  [/\bcms\b/i, 'CMS'],
];

const FORMATS_RE =
  /\b(?:SVG|PNG|PDF|Figma|AI|EPS|A[345]|CMYK|1080x1080|4K)\b(?:\s*(?:,|and|\/)\s*(?:SVG|PNG|PDF|Figma|AI|EPS|A[345]|CMYK))*/i;
const PLATFORM_RE = /\b(?:iOS|Android|Windows|macOS|Linux|Chrome|Slack|Discord|CLI|web)\b/i;
const PAGE_COUNT_RE = /\b(\d{1,3})\s*-?\s*pages?\b/i;
const ASSET_OWNER_RE =
  /\b(?:we\s+have\s+(?:our\s+)?logo|brand\s+colors\s+ready|we\s+will\s+share\s+copy|share\s+copy)\b/i;

export function parseWithRulesFallback(
  rawText: string,
  prescan: PreScanResult,
): RawLLMExtraction {
  const items: RawExtractedItem[] = [];
  const [scopeType] = classifyScope(rawText);

  const seen = new Set<string>();
  for (const [pattern, label] of DELIVERABLE_PATTERNS) {
    const m = pattern.exec(rawText);
    if (m && !seen.has(label)) {
      seen.add(label);
      items.push({
        dimension: 'deliverables',
        field_key: seen.size === 1 ? 'core_deliverable' : 'deliverable_extra',
        label: seen.size === 1 ? 'Core deliverable' : 'Additional deliverable',
        summary: label,
        status: 'confirmed',
        verbatim_quote: m[0],
      });
      if (seen.size >= 3) break;
    }
  }

  const pageMatch = PAGE_COUNT_RE.exec(rawText);
  if (pageMatch) {
    items.push({
      dimension: 'deliverables',
      field_key: 'page_count',
      label: 'Page count',
      summary: `${pageMatch[1]} pages`,
      status: 'confirmed',
      verbatim_quote: pageMatch[0],
    });
  }

  const fmtMatch = FORMATS_RE.exec(rawText);
  if (fmtMatch) {
    items.push({
      dimension: 'deliverables',
      field_key: 'formats_dimensions',
      label: 'Formats & dimensions',
      summary: fmtMatch[0].trim(),
      status: 'confirmed',
      verbatim_quote: fmtMatch[0],
    });
  }

  if (scopeType === 'app_or_tool' || scopeType === 'automation') {
    const platMatch = PLATFORM_RE.exec(rawText);
    if (platMatch) {
      items.push({
        dimension: 'constraints',
        field_key: 'platform_deployment',
        label: 'Target platform',
        summary: platMatch[0].trim(),
        status: 'confirmed',
        verbatim_quote: platMatch[0],
      });
    }
  }

  for (const [pattern, featLabel] of FEATURE_PATTERNS) {
    const m = pattern.exec(rawText);
    if (m) {
      const phrase = m[0].trim();
      items.push({
        dimension: 'features',
        field_key: 'features',
        label: featLabel,
        summary: phrase[0].toUpperCase() + phrase.slice(1),
        status: 'confirmed',
        verbatim_quote: m[0],
      });
    }
  }

  if (prescan.budget_hits.length > 0) {
    const [bText] = prescan.budget_hits[0];
    items.push({
      dimension: 'constraints',
      field_key: 'budget',
      label: 'Budget',
      summary: bText,
      status: 'confirmed',
      verbatim_quote: bText,
    });
  }

  const nonHeaderDates = prescan.date_hits.filter((d) => !d.is_header);
  if (
    nonHeaderDates.length === 1 &&
    !prescan.vague_hits.some((v) => v.field_key === 'timeline')
  ) {
    items.push({
      dimension: 'dates',
      field_key: 'timeline',
      label: 'Target date',
      summary: nonHeaderDates[0].matched_text,
      status: 'confirmed',
      verbatim_quote: nonHeaderDates[0].matched_text,
    });
  }

  const assetMatch = ASSET_OWNER_RE.exec(rawText);
  if (assetMatch) {
    items.push({
      dimension: 'responsibilities',
      field_key: 'content_owner',
      label: 'Content & brand assets',
      summary: 'Client supplying logo/brand assets or copy',
      status: 'confirmed',
      verbatim_quote: assetMatch[0],
    });
  }

  return { scope_type: scopeType, items, suggested_questions: [] };
}
