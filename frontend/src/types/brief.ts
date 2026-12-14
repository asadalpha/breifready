export type Dimension =
  | 'deliverables'
  | 'features'
  | 'constraints'
  | 'dates'
  | 'responsibilities';

export type ItemStatus = 'confirmed' | 'unclear' | 'missing';

export type QuestionPriority = 'blocker' | 'scope' | 'logistics';

export type ScopeType =
  | 'website'
  | 'app_or_tool'
  | 'automation'
  | 'brand_design'
  | 'general';

export interface ScopedBriefField {
  key: string;
  label: string;
  value: string;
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

export interface DeliverableChecklistItem {
  id: string;
  finding_id: string;
  title: string;
  checked: boolean;
}

export interface DraftBrief {
  scope_type?: ScopeType;
  scope_label?: string;
  summary: string;
  core_deliverable: string;
  pages: string;
  timeline: string;
  budget: string;
  content_owner: string;
  hosting_owner: string;
  definition_of_done: string;
  scoped_fields?: ScopedBriefField[];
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

export interface SampleRequest {
  id: string;
  title: string;
  channel: string;
  text: string;
  description: string;
}

export interface SaveBriefResponse {
  id: string;
  slug: string;
  share_url: string;
  edit_token: string;
  expires_at?: string | null;
}

export interface BriefListItem {
  id: string;
  slug: string;
  title: string;
  scope_label?: string;
  core_deliverable: string;
  confirmed_count: number;
  unclear_count: number;
  missing_count: number;
  created_at: string;
  updated_at: string;
}

export interface BriefSnapshotResponse {
  id: string;
  slug: string;
  title: string;
  raw_text: string;
  findings: FindingItem[];
  draft_brief: DraftBrief;
  questions: ClientQuestion[];
  can_edit: boolean;
  owner_user_id?: string | null;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
}
