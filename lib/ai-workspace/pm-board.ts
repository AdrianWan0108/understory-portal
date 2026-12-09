// Deterministic Project Manager board. The PM tool returns this so the model
// only words a brief about lists it is given; it never computes dates, counts
// or who is late. Inputs are Team Hub Projects (division_tasks), social posts
// (tasks) and AI Workspace tasks.

import { createHash } from "node:crypto";

// Kept local (not imported from event-board / stale) so the module loads in
// node's test runner without relative runtime imports.
const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
// Same rule as STALE_AFTER_MS in stale.ts: queued or running with no update for 30 minutes.
const PM_STALE_AFTER_MS = 30 * 60 * 1000;
const isStaleTask = (task: { status: string; updated_at?: string | null; requested_at?: string | null }, now: number) => {
  if (task.status !== "queued" && task.status !== "running") return false;
  const last = Date.parse(task.updated_at ?? task.requested_at ?? "");
  return Number.isFinite(last) && now - last > PM_STALE_AFTER_MS;
};

export const PM_SOON_DAYS = 3;
export const PM_LIST_LIMIT = 30;

export const PM_PROJECT_SELECT = "id, client_id, division, title, status, assignee_usernames, start_date, due_date, created_at";
export const PM_POST_SELECT = "id, client_id, division_task_id, title, status, production_status, publishing_status, assignee_usernames, due_date, scheduled_at, status_updated_at";
export const PM_AI_TASK_SELECT = "id, client_id, project_id, assigned_agent, title, status, current_stage, portal_deep_link, requested_at, updated_at";

export type PmProjectRecord = {
  id: string; client_id: string | null; division: string; title: string; status: string;
  assignee_usernames: string[] | null; start_date: string | null; due_date: string | null; created_at?: string | null;
};
export type PmPostRecord = {
  id: string; client_id: string | null; division_task_id: string | null; title: string; status: string;
  production_status: string | null; publishing_status: string | null; assignee_usernames: string[] | null;
  due_date: string | null; scheduled_at: string | null; status_updated_at?: string | null;
};
export type PmAiTaskRecord = {
  id: string; client_id: string | null; project_id: string | null; assigned_agent: string; title: string; status: string;
  current_stage: string | null; portal_deep_link: string; requested_at: string | null; updated_at: string | null;
};

export type PmBoardItem = {
  ref_type: "project" | "post" | "ai_task";
  id: string;
  title: string;
  client_id: string | null;
  owners: string[];
  due_date: string | null;
  status: string;
  days_late: number | null;
  reason: string;
};

export type PmBoardSummary = {
  today: string;
  counts: { open_projects: number; open_posts: number; overdue: number; due_soon: number; needs_action: number; ai_stuck: number };
  overdue: PmBoardItem[];
  due_soon: PmBoardItem[];
  needs_action: PmBoardItem[];
  ai_stuck: PmBoardItem[];
  by_owner: Array<{ owner: string; overdue: number; due_soon: number; needs_action: number }>;
  events: PmEventBoard[];
  fingerprint: string;
};

// Event plans (planning or live) folded into the PM's daily brief, so the
// studio gets one morning brief instead of a separate Event Planner check.
// Structural copy of the fields of EventBoardSummary that the brief uses.
export type PmEventItem = { id: string; title: string; owner: string | null; due_date: string | null; status: string; blocker: string | null; waiting_on: string | null };
export type PmEventInput = {
  plan_id: string; title: string; slack_target: string | null; start_date: string; end_date: string; days_to_start: number;
  stage: "before" | "live" | "after"; progress: { done: number; total: number; percent: number };
  blocked: PmEventItem[]; waiting: PmEventItem[]; overdue: PmEventItem[]; due_soon: PmEventItem[];
};
export type PmEventBoard = PmEventInput;
const eventItem = (item: PmEventItem): PmEventItem => ({
  id: item.id, title: item.title, owner: item.owner, due_date: item.due_date, status: item.status, blocker: item.blocker, waiting_on: item.waiting_on,
});

// A project is finished once approved. A post is finished once posted, or once
// it is scheduled and its production is complete.
export const isOpenProject = (project: Pick<PmProjectRecord, "status">) => project.status !== "approved";
export function isOpenPost(post: Pick<PmPostRecord, "status" | "production_status" | "publishing_status">) {
  if (post.status === "posted" || post.publishing_status === "posted") return false;
  if (post.status === "scheduled" || post.publishing_status === "scheduled") {
    return post.production_status !== null && post.production_status !== "complete";
  }
  return true;
}

const owners = (value: string[] | null | undefined) => (value ?? []).map((name) => String(name).trim()).filter(Boolean);
const byDue = (a: PmBoardItem, b: PmBoardItem) =>
  (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31") || a.title.localeCompare(b.title);

function dated(ref_type: PmBoardItem["ref_type"], row: { id: string; title: string; client_id: string | null; due_date: string | null; status: string },
  people: string[], today: string, reason: string): PmBoardItem {
  const late = row.due_date && row.due_date < today ? daysBetween(row.due_date, today) : null;
  return { ref_type, id: row.id, title: row.title, client_id: row.client_id, owners: people, due_date: row.due_date, status: row.status, days_late: late, reason };
}

export function summarizePmBoard(input: {
  projects: PmProjectRecord[]; posts: PmPostRecord[]; aiTasks: PmAiTaskRecord[]; events?: PmEventInput[]; today: string; now?: number;
}): PmBoardSummary {
  const { today } = input;
  const soonEnd = addDays(today, PM_SOON_DAYS);
  const projects = input.projects.filter(isOpenProject);
  const posts = input.posts.filter(isOpenPost);

  const overdue: PmBoardItem[] = [];
  const dueSoon: PmBoardItem[] = [];
  const needsAction: PmBoardItem[] = [];

  for (const project of projects) {
    const people = owners(project.assignee_usernames);
    if (project.due_date && project.due_date < today) overdue.push(dated("project", project, people, today, "Project past its due date"));
    else if (project.due_date && project.due_date <= soonEnd) dueSoon.push(dated("project", project, people, today, "Project due soon"));
    if (!people.length) needsAction.push(dated("project", project, people, today, "Project has no assignee"));
    else if (!project.due_date) needsAction.push(dated("project", project, people, today, "Project has no due date"));
  }

  for (const post of posts) {
    const people = owners(post.assignee_usernames);
    const productionDone = post.production_status === "complete";
    if (!productionDone && post.due_date && post.due_date < today) overdue.push(dated("post", post, people, today, "Production past its due date"));
    else if (!productionDone && post.due_date && post.due_date <= soonEnd) dueSoon.push(dated("post", post, people, today, "Production due soon"));
    if (post.status === "changes_requested" || post.production_status === "changes_required") {
      needsAction.push(dated("post", post, people, today, "Changes requested"));
    } else if (post.publishing_status === "unscheduled" && post.scheduled_at && post.scheduled_at.slice(0, 10) < today) {
      needsAction.push(dated("post", post, people, today, "Planned publish date has passed and the post is not scheduled"));
    }
  }

  const now = input.now ?? Date.now();
  const aiStuck: PmBoardItem[] = [];
  for (const task of input.aiTasks) {
    let reason: string | null = null;
    if (task.status === "failed") reason = "AI task failed";
    else if (task.status === "waiting_for_input") reason = "AI task is waiting for input";
    else if (task.status === "waiting_for_approval") reason = "AI task is waiting for approval";
    else if (isStaleTask(task, now)) reason = "AI task has not reported progress";
    if (reason) aiStuck.push({ ref_type: "ai_task", id: task.id, title: task.title, client_id: task.client_id, owners: [task.assigned_agent],
      due_date: null, status: task.status, days_late: null, reason });
  }

  overdue.sort(byDue); dueSoon.sort(byDue); needsAction.sort(byDue);
  const tally = new Map<string, { owner: string; overdue: number; due_soon: number; needs_action: number }>();
  const count = (items: PmBoardItem[], key: "overdue" | "due_soon" | "needs_action") => {
    for (const item of items) for (const owner of item.owners.length ? item.owners : ["(unassigned)"]) {
      const row = tally.get(owner.toLowerCase()) ?? { owner, overdue: 0, due_soon: 0, needs_action: 0 };
      row[key] += 1;
      tally.set(owner.toLowerCase(), row);
    }
  };
  count(overdue, "overdue"); count(dueSoon, "due_soon"); count(needsAction, "needs_action");
  const byOwner = [...tally.values()].sort((a, b) => b.overdue - a.overdue || b.needs_action - a.needs_action || a.owner.localeCompare(b.owner));

  // Changes only when something on the lists changes, so n8n can skip the model
  // call on a quiet day.
  const events: PmEventBoard[] = (input.events ?? []).map((event) => ({
    plan_id: event.plan_id, title: event.title, slack_target: event.slack_target, start_date: event.start_date, end_date: event.end_date,
    days_to_start: event.days_to_start, stage: event.stage, progress: event.progress,
    blocked: event.blocked.slice(0, PM_LIST_LIMIT).map(eventItem), waiting: event.waiting.slice(0, PM_LIST_LIMIT).map(eventItem),
    overdue: event.overdue.slice(0, PM_LIST_LIMIT).map(eventItem), due_soon: event.due_soon.slice(0, PM_LIST_LIMIT).map(eventItem),
  }));
  const fingerprint = createHash("sha256").update(JSON.stringify([
    ...[overdue, dueSoon, needsAction, aiStuck].map((list) => list.map((item) => [item.ref_type, item.id, item.status, item.due_date, item.reason])),
    events.map((event) => [event.plan_id, event.progress.done, event.progress.total,
      ...[event.blocked, event.waiting, event.overdue, event.due_soon].map((list) => list.map((item) => [item.id, item.status, item.due_date]))]),
  ])).digest("hex").slice(0, 16);

  return {
    today,
    counts: { open_projects: projects.length, open_posts: posts.length, overdue: overdue.length, due_soon: dueSoon.length, needs_action: needsAction.length, ai_stuck: aiStuck.length },
    overdue: overdue.slice(0, PM_LIST_LIMIT),
    due_soon: dueSoon.slice(0, PM_LIST_LIMIT),
    needs_action: needsAction.slice(0, PM_LIST_LIMIT),
    ai_stuck: aiStuck.slice(0, PM_LIST_LIMIT),
    by_owner: byOwner,
    events,
    fingerprint,
  };
}

type PmToolRun = { task_id: string } | null;
type PmToolTask = { id: string; client_id: string | null } | null;
type PmToolConfig = { allowed_tools: string[] | null; permitted_client_ids: string[] | null } | null;

export type PmToolAuthorization =
  | { ok: true; clientIds: string[] | null; eventsAllowed: boolean }
  | { ok: false; reason: "task_or_run_not_found" | "tool_not_allowed" | "client_scope_conflict" };

// Scope: the task's client, else the agent's permitted clients, else every
// client (the PM watches the whole studio).
export function authorizePmBoardRequest(input: { request: { task_id: string; filters: { client_id?: string | null } }; run: PmToolRun; task: PmToolTask; config: PmToolConfig }): PmToolAuthorization {
  const { request, run, task, config } = input;
  if (!run || run.task_id !== request.task_id || !task || task.id !== request.task_id) return { ok: false, reason: "task_or_run_not_found" };
  if (!config?.allowed_tools?.includes("pm_board")) return { ok: false, reason: "tool_not_allowed" };
  const permitted = config.permitted_client_ids ?? [];
  const eventsAllowed = config.allowed_tools.includes("events");
  const requested = request.filters.client_id ?? null;
  if (task.client_id && requested && requested !== task.client_id) return { ok: false, reason: "client_scope_conflict" };
  const clientId = task.client_id ?? requested;
  if (clientId) {
    if (permitted.length && !permitted.includes(clientId)) return { ok: false, reason: "client_scope_conflict" };
    return { ok: true, clientIds: [clientId], eventsAllowed };
  }
  return { ok: true, clientIds: permitted.length ? permitted : null, eventsAllowed };
}
