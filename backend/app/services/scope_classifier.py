"""Dynamic scope classification and scope-specific missing-decision checklists."""

import re
from dataclasses import dataclass

from app.schemas.brief import Dimension, QuestionPriority, ScopeType


@dataclass(frozen=True)
class MandatorySlot:
    field_key: str
    dimension: Dimension
    label: str
    missing_reason: str
    priority: QuestionPriority
    question_template: str


_SCOPE_LABELS: dict[ScopeType, str] = {
    ScopeType.WEBSITE: "Website",
    ScopeType.APP_OR_TOOL: "App / Software Tool",
    ScopeType.AUTOMATION: "Automation / Script",
    ScopeType.BRAND_DESIGN: "Brand & Visual Design",
    ScopeType.GENERAL: "General Scope",
}

_WEBSITE_RE = re.compile(
    r"\b(?:website|web\s*site|landing\s+page|homepage|e-?commerce|online\s+store|shopify|webflow|wordpress|clinic\s+redesign|portfolio\s+site)\b",
    re.IGNORECASE,
)
_BRAND_DESIGN_RE = re.compile(
    r"\b(?:logo|icons?|icon\s+set|poster|flyer|banner|branding|brand\s+(?:kit|guidelines|identity)|brochure|packaging|illustration|pitch\s+deck|thumbnail)\b",
    re.IGNORECASE,
)
_AUTOMATION_RE = re.compile(
    r"\b(?:automation|workflow|zapier|n8n|make\.com|scraper|bot|slack\s+bot|discord\s+bot|cron|webhook|script|pipeline|sync\s+script)\b",
    re.IGNORECASE,
)
_APP_TOOL_RE = re.compile(
    r"\b(?:mobile\s+app|ios\s+app|android\s+app|web\s+app(?:lication)?|saas|dashboard|tool|calculator|chrome\s+extension|browser\s+extension|cli|portal|internal\s+app|admin\s+panel)\b",
    re.IGNORECASE,
)


def classify_scope(raw_text: str, llm_scope: ScopeType | None = None) -> tuple[ScopeType, str]:
    """
    Determine project scope type from the primary (earliest-mentioned) deliverable cue
    and LLM classification. Prevents context phrases like "logo for our dashboard"
    or "icon set for our web app" from being misclassified as building the dashboard/app.
    """
    candidates: list[tuple[int, ScopeType]] = []
    for pattern, scope_type in (
        (_BRAND_DESIGN_RE, ScopeType.BRAND_DESIGN),
        (_AUTOMATION_RE, ScopeType.AUTOMATION),
        (_APP_TOOL_RE, ScopeType.APP_OR_TOOL),
        (_WEBSITE_RE, ScopeType.WEBSITE),
    ):
        match = pattern.search(raw_text)
        if match:
            candidates.append((match.start(), scope_type))

    if candidates:
        candidates.sort(key=lambda item: item[0])
        scope = candidates[0][1]
    elif llm_scope is not None and llm_scope != ScopeType.GENERAL:
        scope = llm_scope
    else:
        scope = ScopeType.GENERAL

    return scope, _SCOPE_LABELS[scope]


_COMMON_TAIL_SLOTS: list[MandatorySlot] = [
    MandatorySlot(
        field_key="timeline",
        dimension=Dimension.DATES,
        label="Launch / delivery date",
        missing_reason="No concrete delivery date or milestone specified.",
        priority=QuestionPriority.BLOCKER,
        question_template="What target delivery date or milestone are you aiming for?",
    ),
    MandatorySlot(
        field_key="budget",
        dimension=Dimension.CONSTRAINTS,
        label="Budget",
        missing_reason="No budget range or pricing constraint stated.",
        priority=QuestionPriority.LOGISTICS,
        question_template="Do you have a target budget range in mind for this project?",
    ),
    MandatorySlot(
        field_key="definition_of_done",
        dimension=Dimension.CONSTRAINTS,
        label="Definition of done",
        missing_reason="Acceptance criteria and revision rounds not stated.",
        priority=QuestionPriority.LOGISTICS,
        question_template="How many revision rounds and what final sign-off criteria define completion?",
    ),
]

_SCOPE_SLOTS: dict[ScopeType, list[MandatorySlot]] = {
    ScopeType.WEBSITE: [
        MandatorySlot(
            field_key="page_count",
            dimension=Dimension.DELIVERABLES,
            label="Page count",
            missing_reason="Number of pages or page list not specified.",
            priority=QuestionPriority.BLOCKER,
            question_template="Which pages need to be included in the initial scope?",
        ),
        MandatorySlot(
            field_key="features",
            dimension=Dimension.FEATURES,
            label="Required features",
            missing_reason="Specific interactive features (forms, booking, payments, CMS) not stated.",
            priority=QuestionPriority.SCOPE,
            question_template="Which specific features are required (for example, contact form, booking, or payments)?",
        ),
        MandatorySlot(
            field_key="content_owner",
            dimension=Dimension.RESPONSIBILITIES,
            label="Content and asset ownership",
            missing_reason="Not stated who will supply text copy, logo, and images.",
            priority=QuestionPriority.SCOPE,
            question_template="Will you supply the written copy, logo, and images, or should those be included?",
        ),
        MandatorySlot(
            field_key="hosting_domain",
            dimension=Dimension.RESPONSIBILITIES,
            label="Hosting and domain",
            missing_reason="Hosting provider, domain registrar, and deployment access not stated.",
            priority=QuestionPriority.LOGISTICS,
            question_template="Do you already have a domain and hosting account, or should we recommend and set that up?",
        ),
        *_COMMON_TAIL_SLOTS,
    ],
    ScopeType.APP_OR_TOOL: [
        MandatorySlot(
            field_key="workflows_screens",
            dimension=Dimension.DELIVERABLES,
            label="Core screens / workflows",
            missing_reason="Primary user screens, inputs, or core workflows not defined.",
            priority=QuestionPriority.BLOCKER,
            question_template="What are the core screens or user workflows this tool/app needs at launch?",
        ),
        MandatorySlot(
            field_key="features",
            dimension=Dimension.FEATURES,
            label="Functionality & integrations",
            missing_reason="Authentication, data storage, APIs, or core tool logic not stated.",
            priority=QuestionPriority.SCOPE,
            question_template="Does this require user accounts, data persistence, or integrations with external tools?",
        ),
        MandatorySlot(
            field_key="platform_deployment",
            dimension=Dimension.CONSTRAINTS,
            label="Target platform & deployment",
            missing_reason="Target environment (web browser, iOS/Android, desktop, CLI) and hosting not specified.",
            priority=QuestionPriority.BLOCKER,
            question_template="Where should this run (web, iOS/Android, desktop, or CLI), and where will it be hosted or distributed?",
        ),
        *_COMMON_TAIL_SLOTS,
    ],
    ScopeType.AUTOMATION: [
        MandatorySlot(
            field_key="triggers_inputs",
            dimension=Dimension.DELIVERABLES,
            label="Triggers & input sources",
            missing_reason="What initiates the automation and what input format it reads are not stated.",
            priority=QuestionPriority.BLOCKER,
            question_template="What triggers this automation (schedule, webhook, manual run) and what inputs does it receive?",
        ),
        MandatorySlot(
            field_key="outputs_integrations",
            dimension=Dimension.FEATURES,
            label="Target tools & outputs",
            missing_reason="Destination apps, APIs, or expected output format not stated.",
            priority=QuestionPriority.SCOPE,
            question_template="Which tools or APIs should it update, and what final output do you expect?",
        ),
        MandatorySlot(
            field_key="platform_deployment",
            dimension=Dimension.RESPONSIBILITIES,
            label="Runtime & credentials",
            missing_reason="Where the script/workflow runs and who supplies API keys/access are not stated.",
            priority=QuestionPriority.LOGISTICS,
            question_template="Where will this run and will you provide the required API keys or workspace access?",
        ),
        *_COMMON_TAIL_SLOTS,
    ],
    ScopeType.BRAND_DESIGN: [
        MandatorySlot(
            field_key="formats_dimensions",
            dimension=Dimension.DELIVERABLES,
            label="Formats & dimensions",
            missing_reason="Required file formats (SVG, PNG, PDF, Figma) and sizes/print specs not stated.",
            priority=QuestionPriority.BLOCKER,
            question_template="Which file formats and dimensions do you need (for example SVG/PNG, print PDF size, or social sizes)?",
        ),
        MandatorySlot(
            field_key="concepts_revisions",
            dimension=Dimension.DELIVERABLES,
            label="Concepts & variations",
            missing_reason="Number of initial design concepts or icon/size variations not stated.",
            priority=QuestionPriority.SCOPE,
            question_template="How many initial concepts or deliverable variations are expected?",
        ),
        MandatorySlot(
            field_key="content_owner",
            dimension=Dimension.RESPONSIBILITIES,
            label="Copy, brand assets & references",
            missing_reason="Text content, existing brand colors/fonts, or visual references not provided.",
            priority=QuestionPriority.SCOPE,
            question_template="Will you share the final text/copy, any existing brand colors, and 1–2 visual references?",
        ),
        *_COMMON_TAIL_SLOTS,
    ],
    ScopeType.GENERAL: [
        MandatorySlot(
            field_key="core_deliverable",
            dimension=Dimension.DELIVERABLES,
            label="Artifact type",
            missing_reason="Not stated what exact deliverable is being built (website, tool, app, or design asset).",
            priority=QuestionPriority.BLOCKER,
            question_template="What exact deliverable are you looking to build (website, app/tool, automation, or design asset)?",
        ),
        MandatorySlot(
            field_key="features",
            dimension=Dimension.FEATURES,
            label="Key requirements",
            missing_reason="Specific features or deliverable details not stated.",
            priority=QuestionPriority.SCOPE,
            question_template="What are the must-have features or deliverables for the first version?",
        ),
        *_COMMON_TAIL_SLOTS,
    ],
}


def get_slots_for_scope(scope_type: ScopeType) -> list[MandatorySlot]:
    return list(_SCOPE_SLOTS.get(scope_type, _SCOPE_SLOTS[ScopeType.GENERAL]))
