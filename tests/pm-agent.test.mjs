import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { authorizePmBoardRequest, isOpenPost, summarizePmBoard } from "../lib/ai-workspace/pm-board.ts";
import { agentKeySchema, pmBoardToolRequestSchema, pmBriefSchema, pmPlanSchema, structuredOutputSchema, taskEventSchema } from "../lib/ai-workspace/schemas.ts";
import { pmBriefSlackMessage, pmPlanSlackMessage } from "../lib/ai-workspace/slack-message.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const project = (n, extra = {}) => ({ id: id(n), client_id: id(900), division: "social-media", title: `Project ${n}`, status: "production",
  assignee_usernames: ["karen"], start_date: null, due_date: "2026-12-10", ...extra });
const post = (n, extra = {}) => ({ id: id(200 + n), client_id: id(900), division_task_id: null, title: `Post ${n}`, status: "in_progress",
  production_status: "in_progress", publishing_status: "unscheduled", assignee_usernames: ["adrian"], due_date: "2026-12-09", scheduled_at: null, ...extra });
const today = "2026-12-08";

test("pm board lists overdue, due soon, needs action and stuck AI tasks deterministically", () => {
  const now = Date.parse("2026-12-08T15:00:00Z");
  const board = summarizePmBoard({
    today, now,
    projects: [
      project(1, { due_date: "2026-12-05" }),
      project(2, { due_date: "2026-12-11" }),
      project(3, { due_date: "2026-12-12" }),
      project(4, { status: "approved", due_date: "2026-12-01" }),
      project(5, { assignee_usernames: [], due_date: null }),
    ],
    posts: [
      post(1, { due_date: "2026-12-07" }),
      post(2, { production_status: "complete", due_date: "2026-12-07" }),
      post(3, { status: "changes_requested", due_date: null }),
      post(4, { status: "posted", due_date: "2026-12-01" }),
      post(5, { due_date: null, scheduled_at: "2026-12-06T17:00:00Z" }),
    ],
    aiTasks: [
      { id: id(301), client_id: null, project_id: null, assigned_agent: "creative", title: "Failed", status: "failed", current_stage: null, portal_deep_link: "/x", requested_at: null, updated_at: "2026-12-08T14:59:00Z" },
      { id: id(302), client_id: null, project_id: null, assigned_agent: "content", title: "Old run", status: "running", current_stage: null, portal_deep_link: "/x", requested_at: null, updated_at: "2026-12-08T14:00:00Z" },
      { id: id(303), client_id: null, project_id: null, assigned_agent: "content", title: "Fresh run", status: "running", current_stage: null, portal_deep_link: "/x", requested_at: null, updated_at: "2026-12-08T14:50:00Z" },
    ],
  });
  assert.deepEqual(board.overdue.map((item) => item.title), ["Project 1", "Post 1"]);
  assert.deepEqual(board.overdue.map((item) => item.days_late), [3, 1]);
  assert.deepEqual(board.due_soon.map((item) => item.title), ["Project 2"], "today through today + 3 days; Dec 12 is out");
  assert.deepEqual(board.needs_action.map((item) => item.reason).sort(), ["Changes requested", "Planned publish date has passed and the post is not scheduled", "Project has no assignee"].sort());
  assert.deepEqual(board.ai_stuck.map((item) => item.title), ["Failed", "Old run"]);
  assert.equal(board.counts.open_projects, 4);
  assert.equal(board.counts.open_posts, 4);
  assert.deepEqual(board.by_owner, [
    { owner: "adrian", overdue: 1, due_soon: 0, needs_action: 2 },
    { owner: "karen", overdue: 1, due_soon: 1, needs_action: 0 },
    { owner: "(unassigned)", overdue: 0, due_soon: 0, needs_action: 1 },
  ]);
  assert.match(board.fingerprint, /^[0-9a-f]{16}$/);
  const again = summarizePmBoard({ today, now, projects: [project(1, { due_date: "2026-12-05" })], posts: [], aiTasks: [] });
  assert.equal(again.fingerprint, summarizePmBoard({ today, now, projects: [project(1, { due_date: "2026-12-05" })], posts: [], aiTasks: [] }).fingerprint);
  assert.notEqual(again.fingerprint, board.fingerprint);
});

test("open post rule", () => {
  assert.equal(isOpenPost({ status: "posted", production_status: "complete", publishing_status: "posted" }), false);
  assert.equal(isOpenPost({ status: "scheduled", production_status: "complete", publishing_status: "scheduled" }), false);
  assert.equal(isOpenPost({ status: "scheduled", production_status: "in_progress", publishing_status: "scheduled" }), true);
  assert.equal(isOpenPost({ status: "for_review", production_status: "ready_for_review", publishing_status: "unscheduled" }), true);
});

test("pm board tool authorization", () => {
  const request = { task_id: id(1), filters: {} };
  const ok = { run: { task_id: id(1) }, task: { id: id(1), client_id: null }, config: { allowed_tools: ["pm_board"], permitted_client_ids: [] } };
  assert.deepEqual(authorizePmBoardRequest({ request, ...ok }), { ok: true, clientIds: null, eventsAllowed: false });
  assert.deepEqual(authorizePmBoardRequest({ request, ...ok, config: { allowed_tools: ["projects"], permitted_client_ids: [] } }), { ok: false, reason: "tool_not_allowed" });
  assert.deepEqual(authorizePmBoardRequest({ request, ...ok, run: { task_id: id(2) } }), { ok: false, reason: "task_or_run_not_found" });
  assert.deepEqual(authorizePmBoardRequest({ request, ...ok, config: { allowed_tools: ["pm_board"], permitted_client_ids: [id(7)] } }), { ok: true, clientIds: [id(7)], eventsAllowed: false });
  assert.deepEqual(authorizePmBoardRequest({ request: { task_id: id(1), filters: { client_id: id(8) } }, ...ok, task: { id: id(1), client_id: id(7) } }), { ok: false, reason: "client_scope_conflict" });
  assert.equal(pmBoardToolRequestSchema.safeParse({ schema_version: 1, task_id: id(1), run_id: id(2), filters: { other: 1 } }).success, false);
  assert.deepEqual(pmBoardToolRequestSchema.parse({ schema_version: 1, task_id: id(1), run_id: id(2) }).filters, { include_ai_tasks: true });
});

const plan = {
  schema_version: 1, kind: "pm_plan", summary: "Edit the Boardwalk reel and make a cover.", client_id: id(900), deadline: "2026-12-12",
  steps: [
    { step_id: "s1", title: "Edit plan for the reel", role: "video_editor", agent: "creative", owner: null, due_date: "2026-12-09", depends_on: [], brief: "Cut a 30s reel.", status: "dispatched", child_task_id: id(5) },
    { step_id: "s2", title: "Caption", role: "copywriter", agent: "content", owner: null, due_date: "2026-12-10", depends_on: ["s1"], brief: "Caption for the reel.", status: "queued", child_task_id: null },
    { step_id: "s3", title: "Approve with client", role: "human", agent: null, owner: "Karen", due_date: "2026-12-11", depends_on: ["s2"], brief: "Send for approval.", status: "manual", child_task_id: null },
  ],
  risks: [], questions: ["Which footage folder?"], requires_human_review: true,
};

test("pm plan and brief schemas are strict and part of the output contract", () => {
  assert.equal(agentKeySchema.safeParse("pm").success, true);
  assert.equal(pmPlanSchema.safeParse(plan).success, true);
  assert.equal(structuredOutputSchema.safeParse(plan).success, true);
  assert.equal(pmPlanSchema.safeParse({ ...plan, steps: [{ ...plan.steps[0], depends_on: ["s9"] }] }).success, false, "unknown dependency");
  assert.equal(pmPlanSchema.safeParse({ ...plan, steps: [plan.steps[0], plan.steps[0]] }).success, false, "duplicate step ids");
  assert.equal(pmPlanSchema.safeParse({ ...plan, requires_human_review: false }).success, false);
  const brief = {
    schema_version: 1, kind: "pm_brief", as_of: today, headline: "2 items late", summary: "Two items are late.",
    counts: { open_projects: 4, open_posts: 4, overdue: 2, due_soon: 1, needs_action: 3, ai_stuck: 2 },
    overdue: [{ ref_type: "project", id: id(1), title: "Project 1", owners: ["karen"], due_date: "2026-12-05", days_late: 3, reason: "Project past its due date" }],
    due_soon: [], needs_action: [], ai_stuck: [], chase: [{ owner: "karen", message: "Project 1 is 3 days late." }], suggestions: [],
    unchanged_since_last: false, requires_human_review: true,
  };
  assert.equal(structuredOutputSchema.safeParse(brief).success, true);
  assert.equal(pmBriefSchema.safeParse({ ...brief, extra: 1 }).success, false);
  const event = { schema_version: 1, event_id: id(10), task_id: id(11), run_id: id(12), correlation_id: id(13), idempotency_key: "run:pm:completed:abcdef",
    trigger_source: "schedule", status: "completed", summary: "Brief", output: brief };
  assert.equal(taskEventSchema.safeParse(event).success, true);

  const text = pmBriefSlackMessage({ ...brief, url: "https://portal.example/t" });
  assert.match(text, /PM 每日 brief · 2026-12-08/);
  assert.match(text, /遲咗 3 日/);
  assert.doesNotMatch(text, /3 日內到期/, "empty sections are left out");
  const planText = pmPlanSlackMessage({ ...plan, title: "Boardwalk reel", url: "https://portal.example/t" });
  assert.match(planText, /s2 Caption · Copywriter · 12\/10 · 等 s1/);
  assert.match(planText, /Which footage folder\?/);
});

test("pm migration adds the agent, its config and keeps the key constraint in sync", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261208000000_add_project_manager_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  // "video_editor" and "designer" come from later migrations.
  assert.deepEqual(keys, agentKeySchema.options.filter((key) => !["video_editor", "designer", "media_buyer", "strategist", "ops_finance"].includes(key)));
  assert.match(sql, /'pm', 'Project Manager'/);
  assert.match(sql, /array\['pm_board', 'projects', 'tasks'\]/);
  assert.match(sql, /claude-sonnet-5-5/);
});
