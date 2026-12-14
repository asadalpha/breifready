import type { Dimension, QuestionPriority, ScopeType } from './types';

export interface MandatorySlot {
  field_key: string;
  dimension: Dimension;
  label: string;
  missing_reason: string;
  priority: QuestionPriority;
  question_template: string;
}

const SCOPE_LABELS: Record<ScopeType, string> = {
  website: 'Website',
  app_or_tool: 'App / Software Tool',
  automation: 'Automation / Script',
  brand_design: 'Brand & Visual Design',
  general: 'General Scope',
};

const WEBSITE_RE =
  /\b(?:website|web\s*site|landing\s+page|homepage|e-?commerce|online\s+store|shopify|webflow|wordpress|clinic\s+redesign|portfolio\s+site)\b/i;
const BRAND_DESIGN_RE =
  /\b(?:logo|icons?|icon\s+set|poster|flyer|banner|branding|brand\s+(?:kit|guidelines|identity)|brochure|packaging|illustration|pitch\s+deck|thumbnail)\b/i;
const AUTOMATION_RE =
  /\b(?:automation|workflow|zapier|n8n|make\.com|scraper|bot|slack\s+bot|discord\s+bot|cron|webhook|script|pipeline|sync\s+script)\b/i;
const APP_TOOL_RE =
  /\b(?:mobile\s+app|ios\s+app|android\s+app|web\s+app(?:lication)?|saas|dashboard|tool|calculator|chrome\s+extension|browser\s+extension|cli|portal|internal\s+app|admin\s+panel)\b/i;

export function classifyScope(
  rawText: string,
  llmScope?: ScopeType | null,
): [ScopeType, string] {
  const candidates: Array<[number, ScopeType]> = [];
  const patterns: Array<[RegExp, ScopeType]> = [
    [BRAND_DESIGN_RE, 'brand_design'],
    [AUTOMATION_RE, 'automation'],
    [APP_TOOL_RE, 'app_or_tool'],
    [WEBSITE_RE, 'website'],
  ];

  for (const [re, scopeType] of patterns) {
    const m = re.exec(rawText);
    if (m) candidates.push([m.index, scopeType]);
  }

  let scope: ScopeType;
  if (candidates.length > 0) {
    candidates.sort((a, b) => a[0] - b[0]);
    scope = candidates[0][1];
  } else if (llmScope && llmScope !== 'general') {
    scope = llmScope;
  } else {
    scope = 'general';
  }

  return [scope, SCOPE_LABELS[scope]];
}

const COMMON_TAIL: MandatorySlot[] = [
  {
    field_key: 'timeline',
    dimension: 'dates',
    label: 'Launch / delivery date',
    missing_reason: 'No concrete delivery date or milestone specified.',
    priority: 'blocker',
    question_template: 'What target delivery date or milestone are you aiming for?',
  },
  {
    field_key: 'budget',
    dimension: 'constraints',
    label: 'Budget',
    missing_reason: 'No budget range or pricing constraint stated.',
    priority: 'logistics',
    question_template: 'Do you have a target budget range in mind for this project?',
  },
  {
    field_key: 'definition_of_done',
    dimension: 'constraints',
    label: 'Definition of done',
    missing_reason: 'Acceptance criteria and revision rounds not stated.',
    priority: 'logistics',
    question_template:
      'How many revision rounds and what final sign-off criteria define completion?',
  },
];

const SCOPE_SLOTS: Record<ScopeType, MandatorySlot[]> = {
  website: [
    {
      field_key: 'page_count',
      dimension: 'deliverables',
      label: 'Page count',
      missing_reason: 'Number of pages or page list not specified.',
      priority: 'blocker',
      question_template: 'Which pages need to be included in the initial scope?',
    },
    {
      field_key: 'features',
      dimension: 'features',
      label: 'Required features',
      missing_reason: 'Specific interactive features (forms, booking, payments, CMS) not stated.',
      priority: 'scope',
      question_template:
        'Which specific features are required (for example, contact form, booking, or payments)?',
    },
    {
      field_key: 'content_owner',
      dimension: 'responsibilities',
      label: 'Content and asset ownership',
      missing_reason: 'Not stated who will supply text copy, logo, and images.',
      priority: 'scope',
      question_template:
        'Will you supply the written copy, logo, and images, or should those be included?',
    },
    {
      field_key: 'hosting_domain',
      dimension: 'responsibilities',
      label: 'Hosting and domain',
      missing_reason: 'Hosting provider, domain registrar, and deployment access not stated.',
      priority: 'logistics',
      question_template:
        'Do you already have a domain and hosting account, or should we recommend and set that up?',
    },
    ...COMMON_TAIL,
  ],
  app_or_tool: [
    {
      field_key: 'workflows_screens',
      dimension: 'deliverables',
      label: 'Core screens / workflows',
      missing_reason: 'Primary user screens, inputs, or core workflows not defined.',
      priority: 'blocker',
      question_template:
        'What are the core screens or user workflows this tool/app needs at launch?',
    },
    {
      field_key: 'features',
      dimension: 'features',
      label: 'Functionality & integrations',
      missing_reason: 'Authentication, data storage, APIs, or core tool logic not stated.',
      priority: 'scope',
      question_template:
        'Does this require user accounts, data persistence, or integrations with external tools?',
    },
    {
      field_key: 'platform_deployment',
      dimension: 'constraints',
      label: 'Target platform & deployment',
      missing_reason:
        'Target environment (web browser, iOS/Android, desktop, CLI) and hosting not specified.',
      priority: 'blocker',
      question_template:
        'Where should this run (web, iOS/Android, desktop, or CLI), and where will it be hosted or distributed?',
    },
    ...COMMON_TAIL,
  ],
  automation: [
    {
      field_key: 'triggers_inputs',
      dimension: 'deliverables',
      label: 'Triggers & input sources',
      missing_reason:
        'What initiates the automation and what input format it reads are not stated.',
      priority: 'blocker',
      question_template:
        'What triggers this automation (schedule, webhook, manual run) and what inputs does it receive?',
    },
    {
      field_key: 'outputs_integrations',
      dimension: 'features',
      label: 'Target tools & outputs',
      missing_reason: 'Destination apps, APIs, or expected output format not stated.',
      priority: 'scope',
      question_template:
        'Which tools or APIs should it update, and what final output do you expect?',
    },
    {
      field_key: 'platform_deployment',
      dimension: 'responsibilities',
      label: 'Runtime & credentials',
      missing_reason:
        'Where the script/workflow runs and who supplies API keys/access are not stated.',
      priority: 'logistics',
      question_template:
        'Where will this run and will you provide the required API keys or workspace access?',
    },
    ...COMMON_TAIL,
  ],
  brand_design: [
    {
      field_key: 'formats_dimensions',
      dimension: 'deliverables',
      label: 'Formats & dimensions',
      missing_reason:
        'Required file formats (SVG, PNG, PDF, Figma) and sizes/print specs not stated.',
      priority: 'blocker',
      question_template:
        'Which file formats and dimensions do you need (for example SVG/PNG, print PDF size, or social sizes)?',
    },
    {
      field_key: 'concepts_revisions',
      dimension: 'deliverables',
      label: 'Concepts & variations',
      missing_reason: 'Number of initial design concepts or icon/size variations not stated.',
      priority: 'scope',
      question_template: 'How many initial concepts or deliverable variations are expected?',
    },
    {
      field_key: 'content_owner',
      dimension: 'responsibilities',
      label: 'Copy, brand assets & references',
      missing_reason:
        'Text content, existing brand colors/fonts, or visual references not provided.',
      priority: 'scope',
      question_template:
        'Will you share the final text/copy, any existing brand colors, and 1–2 visual references?',
    },
    ...COMMON_TAIL,
  ],
  general: [
    {
      field_key: 'core_deliverable',
      dimension: 'deliverables',
      label: 'Artifact type',
      missing_reason:
        'Not stated what exact deliverable is being built (website, tool, app, or design asset).',
      priority: 'blocker',
      question_template:
        'What exact deliverable are you looking to build (website, app/tool, automation, or design asset)?',
    },
    {
      field_key: 'features',
      dimension: 'features',
      label: 'Key requirements',
      missing_reason: 'Specific features or deliverable details not stated.',
      priority: 'scope',
      question_template: 'What are the must-have features or deliverables for the first version?',
    },
    ...COMMON_TAIL,
  ],
};

export function getSlotsForScope(scopeType: ScopeType): MandatorySlot[] {
  return [...(SCOPE_SLOTS[scopeType] ?? SCOPE_SLOTS.general)];
}
