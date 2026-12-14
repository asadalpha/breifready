export type Dimension =
  | 'deliverables'
  | 'features'
  | 'constraints'
  | 'dates'
  | 'responsibilities';

export type ItemStatus = 'confirmed' | 'unclear' | 'missing';
export type QuestionPriority = 'blocker' | 'scope' | 'logistics';
export type ScopeType = 'website' | 'app_or_tool' | 'automation' | 'brand_design' | 'general';

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  DATABASE_URL?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_TIMEOUT_SECONDS?: string;
  LLM_RETRY_TIMEOUT_SECONDS?: string;
  OPENROUTER_SITE_URL?: string;
  OPENROUTER_APP_NAME?: string;
  NEON_AUTH_BASE_URL?: string;
  NEON_AUTH_JWKS_URL?: string;
  NEON_AUTH_ISSUER?: string;
  NEON_AUTH_AUDIENCE?: string;
}

export interface RawExtractedItem {
  dimension: Dimension;
  field_key?: string | null;
  label: string;
  summary: string;
  status: ItemStatus;
  verbatim_quote?: string | null;
  reason?: string | null;
}

export interface RawQuestionItem {
  priority: QuestionPriority;
  question: string;
  related_label: string;
}

export interface RawLLMExtraction {
  scope_type: ScopeType;
  items: RawExtractedItem[];
  suggested_questions: RawQuestionItem[];
}

export interface QuoteSpan {
  quote: string;
  start_char: number;
  end_char: number;
  match_type: 'exact' | 'normalized';
}

export interface FindingItem {
  id: string;
  dimension: Dimension;
  field_key?: string | null;
  label: string;
  value: string;
  status: ItemStatus;
  reason?: string | null;
  quote_span?: QuoteSpan | null;
  source: 'model' | 'lexicon' | 'rule_fallback' | 'user';
  downgraded_from?: ItemStatus | null;
  downgrade_note?: string | null;
  user_note?: string | null;
}

export interface ScopedBriefField {
  key: string;
  label: string;
  value: string;
}

export interface DeliverableChecklistItem {
  id: string;
  finding_id: string;
  title: string;
  checked: boolean;
}

export interface DraftBrief {
  scope_type: ScopeType;
  scope_label: string;
  summary: string;
  core_deliverable: string;
  pages: string;
  timeline: string;
  budget: string;
  content_owner: string;
  hosting_owner: string;
  definition_of_done: string;
  scoped_fields: ScopedBriefField[];
  deliverables_checklist: DeliverableChecklistItem[];
  confirmed_constraints: string[];
  confirmed_responsibilities: string[];
}

export interface ClientQuestion {
  id: string;
  priority: QuestionPriority;
  rank: number;
  question: string;
  linked_item_ids: string[];
  resolved: boolean;
}

export interface AnalysisMeta {
  analysis_ms: number;
  model_id: string;
  used_fallback: boolean;
  schema_retry_count: number;
  total_findings: number;
  confirmed_count: number;
  unclear_count: number;
  missing_count: number;
  quotes_verified_count: number;
  quotes_downgraded_count: number;
}

export interface AnalysisResult {
  schema_version: '1.0';
  raw_text: string;
  findings: FindingItem[];
  draft_brief: DraftBrief;
  questions: ClientQuestion[];
  meta: AnalysisMeta;
}
