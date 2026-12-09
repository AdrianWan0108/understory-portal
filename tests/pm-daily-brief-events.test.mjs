import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { authorizePmBoardRequest, summarizePmBoard } from "../lib/ai-workspace/pm-board.ts";
import { pmBriefSlackMessage, pmEventChannelSlackMessage } from "../lib/ai-workspace/slack-message.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n, extra = {}) => ({ id: id(500 + n), title: `Item ${n}`, owner: "Karen", due_date: "2026-12-10", status: "todo", blocker: null, waiting_on: null, ...extra });
const event = (extra = {}) => ({
  plan_id: id(400), title: "Spring Open House", slack_target: "mvp", start_date: "2026-12-20", end_date: "2026-12-21", days_to_start: 11,
  stage: "before", progress: { done: 3, total: 10, percent: 30 },
  blocked: [item(1, { status: "blocked", blocker: "Venue not confirmed" })], waiting: [], overdue: [item(2, { due_date: "2026-12-05" })], due_soon: [item(3)],
  ...extra,
});
const base = { projects: [], posts: [], aiTasks: [], today: "2026-12-09" };

test("pm board carries event plans and its fingerprint follows them", () => {
  const quiet = summarizePmBoard(base);
  assert.deepEqual(quiet.events, []);
  const board = summarizePmBoard({ ...base, events: [event()] });
  assert.equal(board.events.length, 1);
  assert.equal(board.events[0].title, "Spring Open House");
  assert.deepEqual(board.events[0].blocked.map((row) => row.blocker), ["Venue not confirmed"]);
  assert.notEqual(board.fingerprint, quiet.fingerprint);
  const same = summarizePmBoard({ ...base, events: [event()] });
  assert.equal(same.fingerprint, board.fingerprint);
  const moved = summarizePmBoard({ ...base, events: [event({ progress: { done: 4, total: 10, percent: 40 } })] });
  assert.notEqual(moved.fingerprint, board.fingerprint);
});

test("pm board tool reads events only when the PM is allowed the events tool", () => {
  const request = { task_id: id(1), filters: {} };
  const run = { task_id: id(1) };
  const task = { id: id(1), client_id: null };
  const withEvents = authorizePmBoardRequest({ request, run, task, config: { allowed_tools: ["pm_board", "events"], permitted_client_ids: [] } });
  const without = authorizePmBoardRequest({ request, run, task, config: { allowed_tools: ["pm_board"], permitted_client_ids: [] } });
  assert.equal(withEvents.ok && withEvents.eventsAllowed, true);
  assert.equal(without.ok && without.eventsAllowed, false);
});

test("pm brief Slack post shows the events section, and the event channel gets its own copy", () => {
  const brief = {
    as_of: "2026-12-09", headline: "Quiet day", counts: { overdue: 0, due_soon: 0, needs_action: 0, ai_stuck: 0, open_projects: 2, open_posts: 3 },
    overdue: [], due_soon: [], needs_action: [], ai_stuck: [], chase: [], suggestions: [], unchanged_since_last: false, url: "https://portal/x",
  };
  assert.doesNotMatch(pmBriefSlackMessage(brief), /活動/);
  const text = pmBriefSlackMessage({ ...brief, events: [event()] });
  assert.match(text, /\*活動\*/);
  assert.match(text, /Spring Open House\* · 仲有 11 日 · 完成 3\/10（30%）/);
  assert.match(text, /卡住：Venue not confirmed/);
  const channel = pmEventChannelSlackMessage({ as_of: "2026-12-09", event: event(), url: "https://portal/events" });
  assert.match(channel, /活動每日更新 · 2026-12-09/);
  assert.match(channel, /<https:\/\/portal\/events\|打開活動 board>/);
});

test("migration folds the event check into the PM brief and pauses the Event Planner", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209000000_fold_event_brief_into_pm.sql", import.meta.url), "utf8");
  assert.match(sql, /agent_key = 'pm'/);
  assert.match(sql, /array\['events'\]/);
  assert.match(sql, /set enabled = false,\s+schedule_config = '\{\}'::jsonb/);
  assert.match(sql, /where agent_key = 'events'/);
});
