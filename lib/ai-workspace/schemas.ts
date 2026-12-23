import { z } from "zod";

export const agentKeySchema = z.enum(["operations", "content", "research", "creative", "growth", "events", "pm", "video_editor", "designer", "media_buyer", "strategist", "ops_finance"]);
export const providerSchema = z.enum(["anthropic", "openai", "perplexity", "worker"]);
export const taskStatusSchema = z.enum(["queued", "running", "waiting_for_input", "waiting_for_approval", "completed", "failed", "cancelled"]);
export const runStatusSchema = z.enum(["queued", "running", "completed", "failed", "partial", "refused", "timed_out"]);
export const triggerSourceSchema = z.enum(["portal", "slack", "schedule", "webhook", "system_event"]);
export const riskLevelSchema = z.enum(["low", "medium", "high"]);
export const uuidSchema = z.uuid();

const version = z.literal(1);
const reference = z.object({ type: z.string().min(1).max(60), id: z.string().min(1).max(300), title: z.string().max(300).optional(), url: z.url().optional() });
const source = z.object({ title: z.string().min(1), url: z.url(), accessed_at: z.iso.datetime().optional(), note: z.string().optional() });

export const extractedProjectTaskSchema = z.object({
  schema_version: version, kind: z.literal("project_task"), title: z.string().min(1), description: z.string().min(1),
  owner: z.string().nullable(), due_date: z.iso.date().nullable(), priority: z.enum(["low", "normal", "high", "urgent"]),
  source_references: z.array(reference), scope_risk: z.string().nullable(),
});
export const contentSuggestionSchema = z.object({
  schema_version: version, kind: z.literal("content_suggestion"), title: z.string().min(1), format: z.enum(["reel", "carousel", "image", "other"]),
  purpose: z.string(), hook: z.string(), caption: z.string(), bilingual_variations: z.array(z.object({ language: z.string(), text: z.string() })),
  creative_brief: z.string(), production_due_date: z.iso.date().nullable(), publication_date: z.iso.date().nullable(),
  source_references: z.array(source),
});
export const researchResultSchema = z.object({
  schema_version: version, kind: z.literal("research_result"), question: z.string().min(1), summary: z.string().min(1),
  findings: z.array(z.object({ claim: z.string().min(1), source_urls: z.array(z.url()), confidence: z.enum(["low", "medium", "high"]) })),
  sources: z.array(source), uncertainty: z.string(), opportunities: z.array(z.string()),
});
export const creativeBriefSchema = z.object({
  schema_version: version, kind: z.literal("creative_brief"), concept: z.string().min(1), objective: z.string().min(1),
  audience: z.string(), hierarchy: z.array(z.string()), asset_requirements: z.array(z.string()), accessibility_notes: z.array(z.string()),
  image_prompts: z.array(z.string()), figma_file_url: z.url().nullable(), figma_frame_url: z.url().nullable(),
  delivery_status: z.enum(["concept_only", "manual_link", "worker_pending", "worker_delivered"]),
});
export const analyticsInsightSchema = z.object({
  schema_version: version, kind: z.literal("analytics_insight"), metric_period: z.object({ start: z.iso.date(), end: z.iso.date() }),
  metric_references: z.array(reference), interpretation: z.string().min(1), limitations: z.array(z.string()),
  recommended_actions: z.array(z.object({ title: z.string(), rationale: z.string(), priority: z.enum(["low", "normal", "high", "urgent"]), approval_required: z.boolean() })),
  external_context: z.array(source),
});
export const operationsResultSchema = z.object({
  schema_version: version, kind: z.literal("operations_result"), summary: z.string().min(1),
  recommended_actions: z.array(z.object({
    title: z.string().min(1), rationale: z.string().min(1),
    priority: z.enum(["low", "normal", "high", "urgent"]), approval_required: z.boolean(),
  })),
  risks: z.array(z.object({ description: z.string().min(1), severity: z.enum(["low", "medium", "high"]) })),
  questions: z.array(z.string().min(1)),
});
// Content Agent draft. It is never published, scheduled, or sent; a human must review it.
export const contentResultSchema = z.object({
  schema_version: version, kind: z.literal("content_result"),
  hook: z.string(), caption: z.string(), cta: z.string(), hashtags: z.array(z.string()),
  cover_headline: z.string(), cover_subheadline: z.string().nullable(), visual_direction: z.string(),
  reel_cover_brief: z.object({
    concept: z.string(), subject: z.string().nullable(), composition: z.string(), background: z.string(),
    text_placement: z.string(), asset_requirements: z.array(z.string()),
  }).strict(),
  notes: z.array(z.string()),
  requires_human_review: z.literal(true),
}).strict();
// Creative Agent edit plan for a short video. A person cuts the first draft from it in Claude Desktop and
// finishes it in CapCut; nothing is rendered, uploaded, or published by the workflow.
const videoFootageSchema = z.object({
  source: z.enum(["client_asset", "generated", "to_film", "stock_needed"]),
  asset_id: z.string().nullable(), file_url: z.url().nullable(), file_name: z.string().nullable(), description: z.string().min(1),
}).strict();
export const videoEditSegmentSchema = z.object({
  order: z.number().int().min(1), start_seconds: z.number().min(0), end_seconds: z.number().positive(),
  purpose: z.string().min(1), footage: videoFootageSchema, on_screen_text: z.string().nullable(), voiceover: z.string().nullable(),
  transition: z.string().nullable(), notes: z.string().nullable(),
}).strict().refine((segment) => segment.end_seconds > segment.start_seconds, { message: "end_seconds must be after start_seconds.", path: ["end_seconds"] });
export const videoEditBriefSchema = z.object({
  schema_version: version, kind: z.literal("video_edit_brief"),
  title: z.string().min(1), platform: z.string(), aspect_ratio: z.enum(["9:16", "4:5", "1:1", "16:9"]),
  target_duration_seconds: z.number().int().min(3).max(600), hook: z.string(),
  segments: z.array(videoEditSegmentSchema).min(1).max(40),
  captions: z.object({ burn_in: z.boolean(), style: z.string(), language: z.string() }).strict(),
  audio: z.object({ music_direction: z.string(), voiceover_required: z.boolean(), sound_effects: z.array(z.string()) }).strict(),
  cover: z.object({ headline: z.string(), subheadline: z.string().nullable(), frame_seconds: z.number().min(0).nullable() }).strict(),
  export: z.object({ resolution: z.string().min(1), frame_rate: z.number().int().min(1).max(120) }).strict(),
  footage_gaps: z.array(z.string()), capcut_finishing_notes: z.array(z.string()), notes: z.array(z.string()),
  requires_human_review: z.literal(true),
}).strict();
// Event Planner check-in on one event plan. Counts and dates come from the
// events tool; the model only writes the headline, summary and suggestions.
const eventBriefItemSchema = z.object({
  item_id: uuidSchema.nullable(), title: z.string().min(1).max(300), due_date: z.iso.date().nullable(),
  owner: z.string().max(80).nullable(), note: z.string().max(500).nullable(),
}).strict();
export const eventBriefSchema = z.object({
  schema_version: version, kind: z.literal("event_brief"),
  plan_id: uuidSchema, plan_title: z.string().min(1).max(200), as_of: z.iso.date(), days_to_start: z.number().int(),
  headline: z.string().min(1).max(300), summary: z.string().min(1).max(2000),
  progress: z.object({ done: z.number().int().nonnegative(), total: z.number().int().nonnegative(), percent: z.number().int().min(0).max(100) }).strict(),
  blockers: z.array(eventBriefItemSchema).max(30), overdue: z.array(eventBriefItemSchema).max(30),
  due_soon: z.array(eventBriefItemSchema).max(30), your_todos: z.array(eventBriefItemSchema).max(30),
  suggestions: z.array(z.string().min(1).max(500)).max(10),
  requires_human_review: z.literal(true),
}).strict();
// Project Manager. A plan splits one instruction into role steps; n8n fills in
// each step's status and child task once it has created the step's AI task.
export const PM_ROLES = ["video_editor", "designer", "copywriter", "media_buyer", "strategist", "ops_finance", "human"] as const;
const pmStepIdSchema = z.string().regex(/^s[0-9]{1,2}$/);
export const pmPlanStepSchema = z.object({
  step_id: pmStepIdSchema, title: z.string().min(1).max(200), role: z.enum(PM_ROLES), agent: agentKeySchema.nullable(),
  owner: z.string().max(80).nullable(), due_date: z.iso.date().nullable(), depends_on: z.array(pmStepIdSchema).max(10),
  brief: z.string().min(1).max(2000), status: z.enum(["dispatched", "queued", "manual", "skipped"]), child_task_id: uuidSchema.nullable(),
}).strict();
export const pmPlanSchema = z.object({
  schema_version: version, kind: z.literal("pm_plan"), summary: z.string().min(1).max(2000),
  client_id: uuidSchema.nullable(), deadline: z.iso.date().nullable(),
  steps: z.array(pmPlanStepSchema).min(1).max(20),
  risks: z.array(z.string().min(1).max(500)).max(10), questions: z.array(z.string().min(1).max(500)).max(10),
  requires_human_review: z.literal(true),
}).strict().superRefine((plan, context) => {
  const ids = new Set(plan.steps.map((step) => step.step_id));
  if (ids.size !== plan.steps.length) context.addIssue({ code: "custom", message: "Step ids must be unique." });
  plan.steps.forEach((step, index) => step.depends_on.forEach((dependency) => {
    if (!ids.has(dependency) || dependency === step.step_id) context.addIssue({ code: "custom", path: ["steps", index, "depends_on"], message: "Unknown step dependency." });
  }));
});
// A meeting the Project Manager read from a Slack message and saved.
export const pmMeetingOutputSchema = z.object({
  schema_version: version, kind: z.literal("pm_meeting"), meeting_id: uuidSchema, title: z.string().min(1).max(200),
  starts_at: z.iso.datetime({ offset: true }), attendees: z.array(z.string().min(1).max(80)).max(20), requires_human_review: z.literal(true),
}).strict();
// Project Manager daily brief. Lists and counts come from the pm_board tool;
// the model only writes the headline, summary, chase notes and suggestions.
const pmBriefItemSchema = z.object({
  ref_type: z.enum(["project", "post", "ai_task"]), id: z.string().min(1).max(100), title: z.string().min(1).max(300),
  owners: z.array(z.string().max(80)).max(10), due_date: z.iso.date().nullable(), days_late: z.number().int().nullable(), reason: z.string().max(200),
}).strict();
export const pmBriefSchema = z.object({
  schema_version: version, kind: z.literal("pm_brief"), as_of: z.iso.date(),
  headline: z.string().min(1).max(300), summary: z.string().min(1).max(2000),
  counts: z.object({
    open_projects: z.number().int().nonnegative(), open_posts: z.number().int().nonnegative(), overdue: z.number().int().nonnegative(),
    due_soon: z.number().int().nonnegative(), needs_action: z.number().int().nonnegative(), ai_stuck: z.number().int().nonnegative(),
  }).strict(),
  overdue: z.array(pmBriefItemSchema).max(30), due_soon: z.array(pmBriefItemSchema).max(30),
  needs_action: z.array(pmBriefItemSchema).max(30), ai_stuck: z.array(pmBriefItemSchema).max(30),
  chase: z.array(z.object({ owner: z.string().min(1).max(80), message: z.string().min(1).max(500) }).strict()).max(15),
  suggestions: z.array(z.string().min(1).max(500)).max(10),
  unchanged_since_last: z.boolean(),
  requires_human_review: z.literal(true),
}).strict();
export const slackAgentResponseSchema = z.object({
  schema_version: version, kind: z.literal("slack_response"), task_id: uuidSchema, channel_id: z.string(), thread_ts: z.string().nullable(),
  summary: z.string().min(1).max(1200), portal_deep_link: z.string().startsWith("/team-hub/ai-workspace/tasks/"),
  status: taskStatusSchema,
});
export const approvalRequestSchema = z.object({
  schema_version: version, kind: z.literal("approval_request"), risk_level: riskLevelSchema,
  action_type: z.enum(["other", "client_message", "publish_content", "schedule_content", "promise_deadline", "accept_scope", "change_sow",
    "change_ad_budget", "change_ad_targeting", "change_ad_keyword", "change_ad_creative", "change_ad_campaign", "change_conversion_settings",
    "delete_record", "delete_file", "create_invoice", "create_vendor_bill", "create_payment", "create_refund", "financial_adjustment", "final_client_report"]),
  requested_action: z.string().min(1), downstream_action: z.string().min(1), output_preview: z.string().max(3000),
});

// Video Editor: a first-cut CapCut draft built on the team Mac by vedit. It is never exported, uploaded or
// published; the draft waits in CapCut for a human to review and finish.
export const videoDraftSchema = z.object({
  schema_version: version, kind: z.literal("video_draft"),
  draft_name: z.string().min(1).max(200), client: z.string().max(200), preset: z.enum(["talking-head", "skit", "testimonial"]),
  stage: z.enum(["plan_ready", "draft_ready"]), length_seconds: z.number().min(0).max(3600), shots: z.number().int().min(0),
  captions: z.number().int().min(0), brand_applied: z.boolean(), edit_plan: z.string().max(20000),
  open_questions: z.array(z.string().min(1)).max(20), requires_human_review: z.literal(true),
}).strict();
// Designer: posts, carousels, stories and deck pages made in Figma by Claude on the team Mac, from the
// client's brand file. Nothing is exported, published or sent to the client; a person reviews the Figma file.
export const designDraftSchema = z.object({
  schema_version: version, kind: z.literal("design_draft"),
  title: z.string().min(1).max(200), client: z.string().max(200), format: z.enum(["post", "carousel", "story", "deck", "other"]),
  figma_url: z.string().url().max(2000).refine((value) => /^https:\/\/(www\.)?figma\.com\//.test(value), "Must be a figma.com link"),
  frames: z.number().int().min(0).max(200), caption: z.string().max(3000).nullable(), brand_applied: z.boolean(),
  notes: z.string().max(5000), open_questions: z.array(z.string().min(1).max(500)).max(20), requires_human_review: z.literal(true),
}).strict();
// Media Buyer: a weekly (or on request) Meta ads report, read-only. Every recommended change is only a
// proposal; nothing is changed in an ad account without an approval from a person.
const adsMoneySchema = z.number().min(0).max(100_000_000);
export const adsReportSchema = z.object({
  schema_version: version, kind: z.literal("ads_report"),
  period: z.object({ start: z.iso.date(), end: z.iso.date() }).strict(),
  headline: z.string().min(1).max(300), summary: z.string().min(1).max(3000),
  accounts: z.array(z.object({
    account_id: z.string().min(1).max(40), name: z.string().min(1).max(200), client: z.string().max(200).nullable(), currency: z.string().length(3),
    spend: adsMoneySchema, previous_spend: adsMoneySchema.nullable(), results: z.string().max(300), cost_per_result: adsMoneySchema.nullable(),
    status: z.enum(["healthy", "watch", "problem", "no_spend"]),
  }).strict()).max(30),
  findings: z.array(z.object({
    account_id: z.string().min(1).max(40), severity: z.enum(["info", "watch", "problem"]), title: z.string().min(1).max(200), detail: z.string().max(1000),
  }).strict()).max(40),
  recommendations: z.array(z.object({
    account_id: z.string().min(1).max(40), entity: z.string().max(300),
    action: z.enum(["change_ad_budget", "change_ad_targeting", "change_ad_creative", "change_ad_campaign", "pause", "resume", "new_test", "other"]),
    change: z.string().min(1).max(500), reason: z.string().min(1).max(1000), risk_level: z.enum(["low", "medium", "high"]),
    requires_approval: z.literal(true),
  }).strict()).max(20),
  open_questions: z.array(z.string().min(1).max(500)).max(20),
  requires_human_review: z.literal(true),
}).strict();
// Strategist: research, planning and strategy (replaces Research and Growth). Sourced findings and
// recommendations for a person to review; it never contacts anyone or changes anything.
export const strategyResultSchema = z.object({
  schema_version: version, kind: z.literal("strategy_result"),
  title: z.string().min(1).max(200), client: z.string().max(200).nullable(),
  type: z.enum(["research", "strategy", "plan", "performance_review", "competitor_review", "other"]),
  summary: z.string().min(1).max(3000), body_markdown: z.string().min(1).max(30000),
  recommendations: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(1500), priority: z.enum(["high", "medium", "low"]) }).strict()).max(20),
  sources: z.array(z.object({ title: z.string().min(1).max(300), url: z.string().url().max(2000).refine((value) => value.startsWith("https://") || value.startsWith("http://"), "Must be a web link") }).strict()).max(40),
  open_questions: z.array(z.string().min(1).max(500)).max(20),
  requires_human_review: z.literal(true),
}).strict();
// Ops & Finance: weekly admin and finance brief (replaces Operations). Read-only: staff hours, staff invoices
// waiting to be paid, bills and invoices found in the finance inbox, and reminders. It never pays, invoices,
// emails or changes a record; anything like that goes to a person.
const financeMoneySchema = z.number().min(0).max(100_000_000);
export const opsFinanceBriefSchema = z.object({
  schema_version: version, kind: z.literal("ops_finance_brief"),
  period: z.object({ start: z.iso.date(), end: z.iso.date() }).strict(),
  headline: z.string().min(1).max(300), summary: z.string().min(1).max(3000),
  staff_hours: z.array(z.object({ name: z.string().min(1).max(120), hours: z.number().min(0).max(1000), entries: z.number().int().min(0) }).strict()).max(50),
  to_pay: z.array(z.object({
    source: z.enum(["staff_invoice", "email"]), reference: z.string().max(200), payee: z.string().min(1).max(200),
    amount: financeMoneySchema.nullable(), currency: z.string().length(3).nullable(), due_date: z.iso.date().nullable(), note: z.string().max(500),
  }).strict()).max(50),
  reminders: z.array(z.string().min(1).max(500)).max(20),
  open_questions: z.array(z.string().min(1).max(500)).max(20),
  requires_human_review: z.literal(true),
}).strict();
export const structuredOutputSchema = z.discriminatedUnion("kind", [
  extractedProjectTaskSchema, contentSuggestionSchema, researchResultSchema, creativeBriefSchema,
  analyticsInsightSchema, operationsResultSchema, contentResultSchema, videoEditBriefSchema, eventBriefSchema, pmPlanSchema, pmBriefSchema, pmMeetingOutputSchema, videoDraftSchema, designDraftSchema, adsReportSchema, strategyResultSchema, opsFinanceBriefSchema, slackAgentResponseSchema, approvalRequestSchema,
]);

export const createAiTaskSchema = z.object({
  agent: agentKeySchema, title: z.string().trim().min(1).max(200), objective: z.string().trim().min(1).max(10000),
  client_id: uuidSchema.nullable().optional(), project_id: uuidSchema.nullable().optional(), content_item_id: uuidSchema.nullable().optional(),
  assigned_profile_id: uuidSchema.nullable().optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  input_payload: z.record(z.string(), z.unknown()).default({}), context_references: z.array(reference).default([]),
  idempotency_key: z.string().min(16).max(200),
});

// Mirrors SOCIAL_POST_STATUSES, SOCIAL_PRODUCTION_STATUSES, and SOCIAL_PUBLISHING_STATUSES in
// lib/social-content.ts (and the public.tasks CHECK constraints); tests assert they stay in sync.
export const tasksToolTaskStatusSchema = z.enum(["not_started", "in_progress", "for_review", "internal_approved", "external_approved", "scheduled", "changes_requested", "posted"]);
export const tasksToolProductionStatusSchema = z.enum(["not_started", "in_progress", "ready_for_review", "changes_required", "complete"]);
export const tasksToolPublishingStatusSchema = z.enum(["unscheduled", "scheduled", "posted"]);
const statusFilter = <T extends z.ZodEnum>(values: T) => z.array(values).min(1).max(20).optional();

export const tasksToolRequestSchema = z.object({
  schema_version: version,
  task_id: uuidSchema,
  run_id: uuidSchema,
  filters: z.object({
    client_id: uuidSchema.nullable().optional(),
    project_id: uuidSchema.nullable().optional(),
    due_after: z.iso.date().nullable().optional(),
    due_before: z.iso.date().nullable().optional(),
    status: statusFilter(tasksToolTaskStatusSchema),
    production_status: statusFilter(tasksToolProductionStatusSchema),
    publishing_status: statusFilter(tasksToolPublishingStatusSchema),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict().refine(
    (filters) => !filters.due_after || !filters.due_before || filters.due_after <= filters.due_before,
    { message: "due_after must not be later than due_before.", path: ["due_after"] },
  ),
}).strict();

// Mirrors DIVISIONS and DIVISION_TASK_STATUSES in lib/division-tasks.ts; tests assert they stay in sync.
export const projectsToolDivisionSchema = z.enum(["social-media", "website", "ads", "branding", "event", "strategy"]);
export const projectsToolStatusSchema = z.enum(["planning", "production", "review", "approved"]);

export const projectsToolRequestSchema = z.object({
  schema_version: version,
  task_id: uuidSchema,
  run_id: uuidSchema,
  filters: z.object({
    client_id: uuidSchema.nullable().optional(),
    project_id: uuidSchema.nullable().optional(),
    division: statusFilter(projectsToolDivisionSchema),
    status: statusFilter(projectsToolStatusSchema),
    due_after: z.iso.date().nullable().optional(),
    due_before: z.iso.date().nullable().optional(),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict().refine(
    (filters) => !filters.due_after || !filters.due_before || filters.due_after <= filters.due_before,
    { message: "due_after must not be later than due_before.", path: ["due_after"] },
  ),
}).strict();

// client_assets.file_type stores the uploaded file's MIME type (for example "image/png"); matching is exact.
export const assetsToolRequestSchema = z.object({
  schema_version: version,
  task_id: uuidSchema,
  run_id: uuidSchema,
  filters: z.object({
    client_id: uuidSchema.nullable().optional(),
    file_type: z.array(z.string().trim().min(1).max(100)).min(1).max(20).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict(),
}).strict();

// Event Planner read-only tool. With no plan_id it uses the task's
// input_payload.plan_id, then every planning or live plan in scope.
export const eventsToolRequestSchema = z.object({
  schema_version: version,
  task_id: uuidSchema,
  run_id: uuidSchema,
  filters: z.object({
    plan_id: uuidSchema.nullable().optional(),
    include_done: z.boolean().default(false),
  }).strict().default({ include_done: false }),
}).strict();

// Project Manager read-only tool: open Projects, posts and AI tasks with the
// deterministic overdue / due-soon / needs-action lists (see pm-board.ts).
export const pmBoardToolRequestSchema = z.object({
  schema_version: version,
  task_id: uuidSchema,
  run_id: uuidSchema,
  filters: z.object({
    client_id: uuidSchema.nullable().optional(),
    include_ai_tasks: z.boolean().default(true),
  }).strict().default({ include_ai_tasks: true }),
}).strict();

// Project Manager meetings. Written by the Slack router (via the PM), the
// portal, or a calendar sync; read by the 15-minute PM tick for reminders.
export const pmMeetingInputSchema = z.object({
  source: z.enum(["portal", "slack", "google"]),
  external_id: z.string().trim().min(1).max(300).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }).nullable().optional(),
  client_id: uuidSchema.nullable().optional(),
  // Resolved to client_id by name when no client_id is given (Slack input names the client in words).
  client_name: z.string().trim().max(120).nullable().optional(),
  project_id: uuidSchema.nullable().optional(),
  attendees: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  agenda: z.string().trim().max(4000).nullable().optional(),
  location: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["scheduled", "cancelled", "done"]).default("scheduled"),
}).strict();
export const pmMeetingsToolRequestSchema = z.object({
  schema_version: version,
  meetings: z.array(pmMeetingInputSchema).min(1).max(100),
}).strict();
// The 15-minute PM tick: no model, no task. dry_run returns what would be sent without claiming it.
export const pmTickRequestSchema = z.object({
  schema_version: version,
  dry_run: z.boolean().default(false),
}).strict();

const eventItemStatusSchema = z.enum(["todo", "in_progress", "waiting", "blocked", "done", "skipped"]);
const eventItemKindSchema = z.enum(["task", "decision", "reminder", "milestone"]);
// Blank text clears the field; a missing key leaves it unchanged.
const optionalText = (max: number) => z.union([z.string().trim().max(max).transform((value) => value || null), z.null()]).optional();
export const eventItemCreateSchema = z.object({
  plan_id: uuidSchema, title: z.string().trim().min(1).max(300), phase: z.string().trim().min(1).max(80).default("General"),
  kind: eventItemKindSchema.default("task"), owner: optionalText(80), due_date: z.iso.date().nullable().optional(),
  status: eventItemStatusSchema.default("todo"), blocker: optionalText(500), waiting_on: optionalText(200), notes: optionalText(2000),
}).strict();
export const eventItemUpdateSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(), phase: z.string().trim().min(1).max(80).optional(),
  kind: eventItemKindSchema.optional(), owner: optionalText(80), due_date: z.iso.date().nullable().optional(),
  status: eventItemStatusSchema.optional(), blocker: optionalText(500), waiting_on: optionalText(200), notes: optionalText(2000),
}).strict().refine((value) => Object.keys(value).length > 0, { message: "No changes supplied." });

export const taskEventSchema = z.object({
  schema_version: version, event_id: uuidSchema, task_id: uuidSchema, run_id: uuidSchema, correlation_id: uuidSchema,
  idempotency_key: z.string().min(16), workflow_execution_id: z.string().max(300).optional(),
  trigger_source: triggerSourceSchema, status: runStatusSchema, stage: z.string().max(100).optional(),
  summary: z.string().max(1200), error_message: z.string().max(2000).optional(),
  decision_summary: z.string().max(2000).optional(), tool_actions: z.array(z.object({ name: z.string(), summary: z.string(), result: z.enum(["success", "failed", "skipped"]) })).default([]),
  input_references: z.array(reference).optional(),
  provider: providerSchema.optional(), model: z.string().max(150).optional(),
  usage: z.object({ input_tokens: z.number().int().nonnegative().nullable(), output_tokens: z.number().int().nonnegative().nullable(), credits: z.number().nonnegative().nullable(), cost_usd: z.number().nonnegative().nullable() }).optional(),
  output: structuredOutputSchema.optional(), approval: approvalRequestSchema.optional(),
  slack: z.object({ channel_id: z.string(), thread_ts: z.string().optional(), message_ts: z.string().optional(), user_id: z.string().optional(), permalink: z.url().optional() }).optional(),
  latency_ms: z.number().int().nonnegative().optional(),
});

export const approvalDecisionSchema = z.object({ decision: z.enum(["approved", "changes_requested", "rejected"]), comment: z.string().trim().max(3000).default(""), idempotency_key: z.string().min(16).max(200) });

export type AiAgentKey = z.infer<typeof agentKeySchema>;
export type AiTaskStatus = z.infer<typeof taskStatusSchema>;
export type ContentResult = z.infer<typeof contentResultSchema>;
export type VideoEditBrief = z.infer<typeof videoEditBriefSchema>;
export type TasksToolRequest = z.infer<typeof tasksToolRequestSchema>;
export type ProjectsToolRequest = z.infer<typeof projectsToolRequestSchema>;
export type AssetsToolRequest = z.infer<typeof assetsToolRequestSchema>;
export type EventsToolRequest = z.infer<typeof eventsToolRequestSchema>;
export type EventBrief = z.infer<typeof eventBriefSchema>;
export type PmPlan = z.infer<typeof pmPlanSchema>;
export type PmBrief = z.infer<typeof pmBriefSchema>;
export type PmBoardToolRequest = z.infer<typeof pmBoardToolRequestSchema>;
export type PmMeetingInput = z.infer<typeof pmMeetingInputSchema>;
export type PmMeetingOutput = z.infer<typeof pmMeetingOutputSchema>;
