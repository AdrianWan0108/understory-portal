// Deterministic Project Manager "my day" lists, meeting prep and plan hand-offs.
// Everything here is plain code so the PM can run every 15 minutes, 24/7,
// without a model call: the lists, the order and the reminders are computed,
// never written by AI.

import { createHash } from "node:crypto";

// Kept local (not imported from pm-board / stale) so the module loads in
// node's test runner without relative runtime imports.
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export const PM_DAY_SOON_DAYS = 3;
export const PM_DAY_LIMIT = 10;
// The hour reminder goes out once, in the tick that falls within this many minutes before the start.
export const PM_MEETING_REMINDER_MINUTES = 65;

export const PM_MEETING_SELECT = "id, title, starts_at, ends_at, client_id, project_id, attendees, agenda, location, source, status, day_reminder_sent_at, hour_reminder_sent_at";

export type PmMeetingRecord = {
  id: string; title: string; starts_at: string; ends_at: string | null; client_id: string | null; project_id: string | null;
  attendees: string[] | null; agenda: string | null; location: string | null; source: string; status: string;
  day_reminder_sent_at?: string | null; hour_reminder_sent_at?: string | null;
};

// Structural copies of the pm-board records this module reads.
type DayProject = { id: string; client_id: string | null; title: string; status: string; assignee_usernames: string[] | null; due_date: string | null };
type DayPost = { id: string; client_id: string | null; division_task_id: string | null; title: string; status: string; production_status: string | null;
  publishing_status: string | null; assignee_usernames: string[] | null; due_date: string | null; scheduled_at: string | null };
type DayAiTask = { id: string; client_id: string | null; project_id: string | null; assigned_agent: string; title: string; status: string };
export type PmHumanStep = { parent_task_id: string; parent_title: string; step_id: string; title: string; owner: string | null; due_date: string | null };

export type PmDayItem = {
  kind: "meeting" | "overdue" | "human_step" | "approval" | "due_soon" | "needs_action";
  ref_type: "meeting" | "project" | "post" | "ai_task";
  id: string;
  title: string;
  when: string | null; // HH:MM for meetings, YYYY-MM-DD for dated work
  days_late: number | null;
  reason: string;
};

export type PmPersonDay = {
  person: string;
  date: string;
  items: PmDayItem[];
  more: number;
  meetings_tomorrow: Array<{ id: string; title: string; time: string }>;
  fingerprint: string;
};

// Team usernames look like "Understory_Karen". A person matches their username,
// their first name, or a plan owner written as just "Karen".
export function personMatcher(person: string) {
  const full = person.trim().toLowerCase();
  const short = full.replace(/^understory[_\s-]*/, "");
  return (name: string | null | undefined) => {
    const value = String(name ?? "").trim().toLowerCase();
    if (!value) return false;
    return value === full || value === short || value.replace(/^understory[_\s-]*/, "") === short;
  };
}

const owners = (list: string[] | null | undefined) => (list ?? []).map((name) => name.trim()).filter(Boolean);

export function localTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
export function localDate(iso: string | number, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

const isOpenProject = (project: Pick<DayProject, "status">) => project.status !== "approved";
function isOpenPost(post: Pick<DayPost, "status" | "production_status" | "publishing_status">) {
  if (post.status === "posted" || post.publishing_status === "posted") return false;
  if (post.status === "scheduled" || post.publishing_status === "scheduled") return post.production_status !== null && post.production_status !== "complete";
  return true;
}

// One person's prioritized list for today: meetings, then overdue work (most
// late first), then their PM plan steps, then approvals waiting on an owner,
// then work due in the next 3 days, then work that needs a decision.
export function buildPersonDay(input: {
  person: string; isOwner: boolean; today: string; timeZone: string;
  projects: DayProject[]; posts: DayPost[]; aiTasks: DayAiTask[]; meetings: PmMeetingRecord[]; humanSteps: PmHumanStep[];
  limit?: number;
}): PmPersonDay {
  const mine = personMatcher(input.person);
  const isMine = (list: string[] | null | undefined) => owners(list).some(mine);
  const soonEnd = addDays(input.today, PM_DAY_SOON_DAYS);
  const tomorrow = addDays(input.today, 1);
  const meetings = input.meetings.filter((meeting) => meeting.status === "scheduled"
    && (!(meeting.attendees ?? []).length || isMine(meeting.attendees)));

  const meetingItems: PmDayItem[] = meetings
    .filter((meeting) => localDate(meeting.starts_at, input.timeZone) === input.today)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((meeting) => ({ kind: "meeting", ref_type: "meeting", id: meeting.id, title: meeting.title,
      when: localTime(meeting.starts_at, input.timeZone), days_late: null, reason: meeting.location ? `會議 · ${meeting.location}` : "會議" }));

  const overdue: PmDayItem[] = [];
  const dueSoon: PmDayItem[] = [];
  const needsAction: PmDayItem[] = [];
  for (const project of input.projects.filter(isOpenProject)) {
    if (!isMine(project.assignee_usernames)) continue;
    if (project.due_date && project.due_date < input.today) {
      overdue.push({ kind: "overdue", ref_type: "project", id: project.id, title: project.title, when: project.due_date,
        days_late: daysBetween(project.due_date, input.today), reason: "Project 過咗期" });
    } else if (project.due_date && project.due_date <= soonEnd) {
      dueSoon.push({ kind: "due_soon", ref_type: "project", id: project.id, title: project.title, when: project.due_date, days_late: null, reason: "Project 就到期" });
    } else if (!project.due_date) {
      needsAction.push({ kind: "needs_action", ref_type: "project", id: project.id, title: project.title, when: null, days_late: null, reason: "Project 未有 due date" });
    }
  }
  for (const post of input.posts.filter(isOpenPost)) {
    if (!isMine(post.assignee_usernames)) continue;
    const productionDone = post.production_status === "complete";
    if (!productionDone && post.due_date && post.due_date < input.today) {
      overdue.push({ kind: "overdue", ref_type: "post", id: post.id, title: post.title, when: post.due_date,
        days_late: daysBetween(post.due_date, input.today), reason: "Post 製作過咗期" });
    } else if (!productionDone && post.due_date && post.due_date <= soonEnd) {
      dueSoon.push({ kind: "due_soon", ref_type: "post", id: post.id, title: post.title, when: post.due_date, days_late: null, reason: "Post 就到期" });
    }
    if (post.status === "changes_requested" || post.production_status === "changes_required") {
      needsAction.push({ kind: "needs_action", ref_type: "post", id: post.id, title: post.title, when: post.due_date, days_late: null, reason: "客要改" });
    } else if (post.publishing_status === "unscheduled" && post.scheduled_at && localDate(post.scheduled_at, input.timeZone) < input.today) {
      needsAction.push({ kind: "needs_action", ref_type: "post", id: post.id, title: post.title, when: post.scheduled_at.slice(0, 10), days_late: null, reason: "原定出 post 日子過咗，未排期" });
    }
  }
  const humanSteps: PmDayItem[] = input.humanSteps
    .filter((step) => mine(step.owner))
    .map((step) => {
      const late = step.due_date && step.due_date < input.today ? daysBetween(step.due_date, input.today) : null;
      return { kind: "human_step" as const, ref_type: "ai_task" as const, id: step.parent_task_id, title: `${step.title}（${step.parent_title}）`,
        when: step.due_date, days_late: late, reason: late ? `PM 步驟 ${step.step_id} 過咗期` : `PM 步驟 ${step.step_id}` };
    })
    .filter((step) => !step.when || step.when <= soonEnd);
  const approvals: PmDayItem[] = input.isOwner
    ? input.aiTasks.filter((task) => task.status === "waiting_for_approval" || task.status === "waiting_for_input")
      .map((task) => ({ kind: "approval" as const, ref_type: "ai_task" as const, id: task.id, title: task.title, when: null, days_late: null,
        reason: task.status === "waiting_for_approval" ? "AI 等你批" : "AI 等你回覆" }))
    : [];

  overdue.sort((a, b) => (b.days_late ?? 0) - (a.days_late ?? 0) || a.title.localeCompare(b.title));
  dueSoon.sort((a, b) => String(a.when).localeCompare(String(b.when)) || a.title.localeCompare(b.title));
  humanSteps.sort((a, b) => (b.days_late ?? -1) - (a.days_late ?? -1) || String(a.when ?? "9999").localeCompare(String(b.when ?? "9999")));

  const ordered = [...meetingItems, ...overdue, ...humanSteps, ...approvals, ...dueSoon, ...needsAction];
  const limit = input.limit ?? PM_DAY_LIMIT;
  // Meetings are never cut: they are the reason to read the list today.
  const keep = Math.max(limit, meetingItems.length);
  const items = ordered.slice(0, keep);
  const meetingsTomorrow = meetings
    .filter((meeting) => localDate(meeting.starts_at, input.timeZone) === tomorrow)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((meeting) => ({ id: meeting.id, title: meeting.title, time: localTime(meeting.starts_at, input.timeZone) }));
  const fingerprint = createHash("sha256").update(JSON.stringify([input.person, input.today,
    items.map((item) => [item.kind, item.id, item.when, item.days_late]), meetingsTomorrow.map((meeting) => [meeting.id, meeting.time])]))
    .digest("hex").slice(0, 16);
  return { person: input.person, date: input.today, items, more: ordered.length - items.length, meetings_tomorrow: meetingsTomorrow, fingerprint };
}

// A meeting gets one reminder, in the first tick within the last 65 minutes
// before it starts. Late ticks after the start send nothing.
export function meetingNeedsHourReminder(meeting: PmMeetingRecord, now: number) {
  if (meeting.status !== "scheduled" || meeting.hour_reminder_sent_at) return false;
  const start = Date.parse(meeting.starts_at);
  return Number.isFinite(start) && start > now && start - now <= PM_MEETING_REMINDER_MINUTES * MINUTE_MS;
}

export type PmMeetingPrep = {
  meeting: { id: string; title: string; time: string; date: string; location: string | null; agenda: string | null; attendees: string[] };
  project: { title: string; status: string; due_date: string | null } | null;
  open_work: Array<{ title: string; reason: string; when: string | null }>;
  ai_results: Array<{ title: string; agent: string; summary: string | null }>;
  ai_pending: Array<{ title: string; agent: string; status: string }>;
};

// What to bring to a meeting, from the board only: the linked project, its
// open posts, and what the AI team delivered or still owes for that client.
export function meetingPrep(input: {
  meeting: PmMeetingRecord; timeZone: string; today: string;
  project: DayProject | null; posts: DayPost[];
  aiTasks: Array<DayAiTask & { output_summary?: string | null; completed_at?: string | null }>;
}): PmMeetingPrep {
  const { meeting } = input;
  const related = (row: { client_id: string | null; project_id?: string | null; division_task_id?: string | null }) =>
    (meeting.project_id && (row.project_id === meeting.project_id || row.division_task_id === meeting.project_id))
    || (!meeting.project_id && meeting.client_id && row.client_id === meeting.client_id);
  const openWork = input.posts.filter(isOpenPost).filter(related).map((post) => {
    const late = post.due_date && post.due_date < input.today && post.production_status !== "complete";
    const reason = post.status === "changes_requested" || post.production_status === "changes_required" ? "客要改"
      : late ? `過咗期 ${daysBetween(post.due_date as string, input.today)} 日` : post.production_status === "complete" ? "做好，未排期" : "製作中";
    return { title: post.title, reason, when: post.due_date };
  }).sort((a, b) => String(a.when ?? "9999").localeCompare(String(b.when ?? "9999"))).slice(0, 8);
  const relatedAi = input.aiTasks.filter(related);
  return {
    meeting: { id: meeting.id, title: meeting.title, time: localTime(meeting.starts_at, input.timeZone), date: localDate(meeting.starts_at, input.timeZone),
      location: meeting.location, agenda: meeting.agenda, attendees: owners(meeting.attendees) },
    project: input.project ? { title: input.project.title, status: input.project.status, due_date: input.project.due_date } : null,
    open_work: openWork,
    ai_results: relatedAi.filter((task) => task.status === "completed").slice(0, 5)
      .map((task) => ({ title: task.title, agent: task.assigned_agent, summary: task.output_summary ? task.output_summary.slice(0, 300) : null })),
    ai_pending: relatedAi.filter((task) => ["queued", "running", "waiting_for_input", "waiting_for_approval"].includes(task.status)).slice(0, 5)
      .map((task) => ({ title: task.title, agent: task.assigned_agent, status: task.status })),
  };
}

// --- Plan hand-offs -------------------------------------------------------

export type PmPlanStepLike = { step_id: string; title: string; role: string; agent: string | null; owner: string | null; due_date: string | null; depends_on: string[]; brief: string };
export type PmChildState = { task_id: string; status: string; title: string; output_summary: string | null };

// Steps an agent can start now: not started yet, and every step they wait on
// has an AI task that completed. A step that waits on a person ("human") stays
// waiting until that person's step is marked done in the plan's children.
export function readyPmSteps(steps: PmPlanStepLike[], children: Map<string, PmChildState>) {
  return steps.filter((step) => step.agent && !children.has(step.step_id) && step.depends_on.length > 0
    && step.depends_on.every((dependency) => children.get(dependency)?.status === "completed"));
}

// The brief handed to a step that waited on others: its own brief plus what
// each earlier step delivered, so the designer sees the strategist's research.
export function handoffObjective(step: PmPlanStepLike, children: Map<string, PmChildState>, parentTitle: string) {
  const delivered = step.depends_on.map((dependency) => {
    const child = children.get(dependency);
    if (!child) return null;
    return `- ${dependency} ${child.title}：${(child.output_summary ?? "（冇摘要，請睇 portal 入面嘅結果）").slice(0, 1500)}`;
  }).filter(Boolean);
  return [
    step.brief,
    ...(delivered.length ? ["", "前面步驟交咗：", ...delivered] : []),
    "",
    `(Project Manager 由「${parentTitle}」拆出嚟嘅步驟 ${step.step_id}${step.due_date ? `，死線 ${step.due_date}` : ""}）`,
  ].join("\n").slice(0, 10000);
}

// Human steps (approvals, filming, client contact) from open PM plans, for the
// owner's daily list. A human step counts as done once every step that waits
// on it has started.
export function openHumanSteps(plans: Array<{ task_id: string; title: string; steps: PmPlanStepLike[] }>, startedByPlan: Map<string, Set<string>>) {
  const result: PmHumanStep[] = [];
  for (const plan of plans) {
    const started = startedByPlan.get(plan.task_id) ?? new Set<string>();
    for (const step of plan.steps) {
      if (step.agent) continue;
      const waiting = plan.steps.filter((other) => other.depends_on.includes(step.step_id));
      if (waiting.length && waiting.every((other) => started.has(other.step_id))) continue;
      result.push({ parent_task_id: plan.task_id, parent_title: plan.title, step_id: step.step_id, title: step.title, owner: step.owner, due_date: step.due_date });
    }
  }
  return result;
}
