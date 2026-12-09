import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildPersonDay, handoffObjective, meetingNeedsHourReminder, meetingPrep, openHumanSteps, personMatcher, readyPmSteps,
} from "../lib/ai-workspace/pm-day.ts";
import { pmMeetingInputSchema, pmMeetingOutputSchema, pmTickRequestSchema, structuredOutputSchema } from "../lib/ai-workspace/schemas.ts";
import { pmMeetingPrepSlackMessage, pmPersonDaySlackMessage } from "../lib/ai-workspace/slack-message.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const tz = "America/Toronto";
const today = "2026-12-10";
const project = (n, extra = {}) => ({ id: id(n), client_id: id(900), title: `Project ${n}`, status: "production", assignee_usernames: ["Understory_Karen"], due_date: "2026-12-20", ...extra });
const post = (n, extra = {}) => ({ id: id(200 + n), client_id: id(900), division_task_id: null, title: `Post ${n}`, status: "in_progress",
  production_status: "in_progress", publishing_status: "unscheduled", assignee_usernames: ["Understory_Karen"], due_date: "2026-12-20", scheduled_at: null, ...extra });
const meeting = (n, startsAt, extra = {}) => ({ id: id(500 + n), title: `Meeting ${n}`, starts_at: startsAt, ends_at: null, client_id: id(900), project_id: null,
  attendees: ["Understory_Karen"], agenda: null, location: null, source: "slack", status: "scheduled", hour_reminder_sent_at: null, ...extra });

test("person matcher accepts username, first name and plan owner names", () => {
  const karen = personMatcher("Understory_Karen");
  assert.equal(karen("Understory_Karen"), true);
  assert.equal(karen("karen"), true);
  assert.equal(karen("Karen "), true);
  assert.equal(karen("Understory_Adrian"), false);
  assert.equal(karen(null), false);
});

test("a person's day puts meetings first, then overdue (most late first), plan steps, approvals, due soon and decisions", () => {
  const day = buildPersonDay({
    person: "Understory_Karen", isOwner: true, today, timeZone: tz,
    projects: [project(1, { due_date: "2026-12-01" }), project(2, { due_date: "2026-12-12" }), project(3, { due_date: null }),
      project(4, { due_date: "2026-12-09", assignee_usernames: ["Understory_Adrian"] }), project(5, { status: "approved", due_date: "2026-11-01" })],
    posts: [post(1, { due_date: "2026-12-08" }), post(2, { status: "changes_requested", due_date: null })],
    aiTasks: [{ id: id(301), client_id: null, project_id: null, assigned_agent: "designer", title: "Banner", status: "waiting_for_approval" }],
    meetings: [meeting(1, "2026-12-10T20:00:00Z"), meeting(2, "2026-12-10T15:00:00Z"), meeting(3, "2026-12-11T19:00:00Z"),
      meeting(4, "2026-12-10T16:00:00Z", { attendees: ["Understory_Adrian"] })],
    humanSteps: [{ parent_task_id: id(400), parent_title: "Boardwalk plan", step_id: "s4", title: "客批 plan", owner: "Karen", due_date: "2026-12-11" }],
  });
  assert.deepEqual(day.items.map((item) => [item.kind, item.title]), [
    ["meeting", "Meeting 2"], ["meeting", "Meeting 1"],
    ["overdue", "Project 1"], ["overdue", "Post 1"],
    ["human_step", "客批 plan（Boardwalk plan）"],
    ["approval", "Banner"],
    ["due_soon", "Project 2"],
    ["needs_action", "Project 3"], ["needs_action", "Post 2"],
  ]);
  assert.deepEqual(day.items.slice(0, 2).map((item) => item.when), ["10:00", "15:00"]);
  assert.deepEqual(day.items.slice(2, 4).map((item) => item.days_late), [9, 2]);
  assert.deepEqual(day.meetings_tomorrow, [{ id: id(503), title: "Meeting 3", time: "14:00" }]);
  assert.equal(day.more, 0);
  assert.match(day.fingerprint, /^[a-f0-9]{16}$/);
});

test("staff get no approval items, and the list is capped without dropping meetings", () => {
  const many = Array.from({ length: 15 }, (_, index) => project(10 + index, { due_date: "2026-12-01" }));
  const day = buildPersonDay({ person: "Understory_Karen", isOwner: false, today, timeZone: tz, projects: many, posts: [],
    aiTasks: [{ id: id(301), client_id: null, project_id: null, assigned_agent: "designer", title: "Banner", status: "waiting_for_approval" }],
    meetings: [meeting(1, "2026-12-10T15:00:00Z")], humanSteps: [], limit: 5 });
  assert.equal(day.items.length, 5);
  assert.equal(day.items[0].kind, "meeting");
  assert.equal(day.items.some((item) => item.kind === "approval"), false);
  assert.equal(day.more, 11);
});

test("a meeting gets one reminder in the last 65 minutes before it starts", () => {
  const starts = "2026-12-10T15:00:00Z";
  const at = (iso) => Date.parse(iso);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts), at("2026-12-10T13:50:00Z")), false);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts), at("2026-12-10T14:00:00Z")), true);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts), at("2026-12-10T14:59:00Z")), true);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts), at("2026-12-10T15:01:00Z")), false);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts, { hour_reminder_sent_at: "2026-12-10T14:00:00Z" }), at("2026-12-10T14:30:00Z")), false);
  assert.equal(meetingNeedsHourReminder(meeting(1, starts, { status: "cancelled" }), at("2026-12-10T14:30:00Z")), false);
});

test("meeting prep lists the client's open posts and what the AI team delivered or still owes", () => {
  const prep = meetingPrep({
    meeting: meeting(1, "2026-12-10T19:00:00Z", { agenda: "1 月 plan" }), timeZone: tz, today, project: null,
    posts: [post(1, { due_date: "2026-12-08" }), post(2, { status: "changes_requested" }), post(3, { client_id: id(901) }), post(4, { status: "posted" })],
    aiTasks: [
      { id: id(301), client_id: id(900), project_id: null, assigned_agent: "strategist", title: "Research", status: "completed", output_summary: "3 個機會" },
      { id: id(302), client_id: id(900), project_id: null, assigned_agent: "designer", title: "Banner", status: "queued" },
      { id: id(303), client_id: id(901), project_id: null, assigned_agent: "designer", title: "Other client", status: "queued" },
    ],
  });
  assert.equal(prep.meeting.time, "14:00");
  assert.deepEqual(prep.open_work.map((row) => [row.title, row.reason]), [["Post 1", "過咗期 2 日"], ["Post 2", "客要改"]]);
  assert.deepEqual(prep.ai_results, [{ title: "Research", agent: "strategist", summary: "3 個機會" }]);
  assert.deepEqual(prep.ai_pending.map((row) => row.title), ["Banner"]);
  const text = pmMeetingPrepSlackMessage({ ...prep, url: "https://portal.example/x" });
  assert.match(text, /14:00 開會：Meeting 1/);
  assert.match(text, /Strategist：Research/);
});

const steps = [
  { step_id: "s1", title: "Research", role: "strategist", agent: "strategist", owner: null, due_date: "2026-12-12", depends_on: [], brief: "Read the market" },
  { step_id: "s2", title: "Design", role: "designer", agent: "designer", owner: null, due_date: "2026-12-15", depends_on: ["s1"], brief: "Make 3 posts" },
  { step_id: "s3", title: "Client approves", role: "human", agent: null, owner: "Karen", due_date: "2026-12-16", depends_on: ["s2"], brief: "Send to client" },
  { step_id: "s4", title: "Ads", role: "media_buyer", agent: "media_buyer", owner: null, due_date: "2026-12-18", depends_on: ["s3"], brief: "Plan ads" },
];

test("a step starts once every step it waits on has completed, never twice, and waits on people", () => {
  const children = new Map([["s1", { task_id: id(1), status: "running", title: "Research", output_summary: null }]]);
  assert.deepEqual(readyPmSteps(steps, children).map((step) => step.step_id), []);
  children.set("s1", { task_id: id(1), status: "completed", title: "Research", output_summary: "Boardwalk 嘅客最關心價錢" });
  assert.deepEqual(readyPmSteps(steps, children).map((step) => step.step_id), ["s2"]);
  children.set("s2", { task_id: id(2), status: "completed", title: "Design", output_summary: "3 張圖" });
  assert.deepEqual(readyPmSteps(steps, children).map((step) => step.step_id), []);
  const objective = handoffObjective(steps[1], children, "Boardwalk 1 月 plan");
  assert.match(objective, /^Make 3 posts/);
  assert.match(objective, /前面步驟交咗：\n- s1 Research：Boardwalk 嘅客最關心價錢/);
  assert.match(objective, /步驟 s2，死線 2026-12-15/);
});

test("human steps stay on the owner's list until the steps waiting on them have started", () => {
  const plans = [{ task_id: id(400), title: "Boardwalk plan", steps }];
  assert.deepEqual(openHumanSteps(plans, new Map([[id(400), new Set(["s1", "s2"])]])).map((step) => step.step_id), ["s3"]);
  assert.deepEqual(openHumanSteps(plans, new Map([[id(400), new Set(["s1", "s2", "s4"])]])), []);
});

test("schemas accept meetings, the tick and the pm_meeting output", () => {
  assert.equal(pmMeetingInputSchema.safeParse({ source: "slack", title: "Boardwalk", starts_at: "2026-12-12T15:00:00-05:00", attendees: ["Karen"] }).success, true);
  assert.equal(pmMeetingInputSchema.safeParse({ source: "email", title: "x", starts_at: "2026-12-12T15:00:00Z" }).success, false);
  assert.equal(pmMeetingInputSchema.safeParse({ source: "slack", title: "x", starts_at: "2026-12-12" }).success, false);
  assert.deepEqual(pmTickRequestSchema.parse({ schema_version: 1 }), { schema_version: 1, dry_run: false });
  const output = { schema_version: 1, kind: "pm_meeting", meeting_id: id(1), title: "Boardwalk", starts_at: "2026-12-12T20:00:00Z", attendees: ["Understory_Karen"], requires_human_review: true };
  assert.equal(pmMeetingOutputSchema.safeParse(output).success, true);
  assert.equal(structuredOutputSchema.safeParse(output).success, true);
});

test("the morning list message is numbered and says when there is nothing to do", () => {
  const text = pmPersonDaySlackMessage({ name: "Karen", date: today, url: "https://portal.example/x", more: 2,
    items: [{ kind: "meeting", title: "Boardwalk", when: "10:00", days_late: null, reason: "會議" }, { kind: "overdue", title: "Post 1", when: "2026-12-08", days_late: 2, reason: "Post 製作過咗期" }],
    meetings_tomorrow: [{ title: "MVP", time: "14:00" }] });
  assert.match(text, /Karen，今日 12\/10 要做/);
  assert.match(text, /1\. :calendar: Boardwalk · 10:00/);
  assert.match(text, /2\. :red_circle: Post 1 · 12\/08 · 遲咗 2 日/);
  assert.match(text, /仲有 2 項/);
  assert.match(text, /\*聽日會議\*\n• 14:00 MVP/);
  assert.match(pmPersonDaySlackMessage({ name: "Adrian", date: today, url: "u", more: 0, items: [], meetings_tomorrow: [] }), /今日冇嘢過期/);
});

test("migration adds meetings, daily list claims and the PM's daily list people", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261210000000_add_pm_meetings_and_daily_lists.sql", import.meta.url), "utf8");
  assert.match(sql, /create table public\.pm_meetings/);
  assert.match(sql, /create table public\.pm_daily_lists/);
  assert.match(sql, /'Understory_Karen', 'Understory_Adrian'/);
  assert.match(sql, /enable row level security/);
});
