import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { deriveAgents, ago } = createRequire(import.meta.url)("../renderer/state.js");
const agent = (key, enabled = true) => ({ key, name: key, responsibility: "", visual_key: key, enabled });
const task = (id, assigned_agent, status, extra = {}) => ({ id, assigned_agent, title: id, status, priority: "normal", current_stage: null, requested_at: "2026-10-30T00:00:00Z", completed_at: null, portal_deep_link: `/t/${id}`, ...extra });

test("each agent gets the state of its most important task", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  const desks = deriveAgents({
    agents: [agent("a"), agent("b"), agent("c"), agent("d"), agent("e"), agent("f", false)],
    tasks: [
      task("a2", "a", "queued"), task("a1", "a", "running", { current_stage: "drafting" }),
      task("b1", "b", "waiting_for_approval"),
      task("c2", "c", "queued"), task("c1", "c", "queued"),
      task("d1", "d", "failed"),
      task("e1", "e", "completed", { completed_at: "2026-10-30T09:00:00Z" }),
      task("f1", "f", "running"),
    ],
    events: [{ id: "ev", task_id: "a1", kind: "stage", summary: "Drafting", created_at: "2026-10-30T11:59:00Z" }],
    pending_approvals: ["b1"],
  }, now);
  assert.deepEqual(desks.map((desk) => desk.state), ["working", "waiting", "queued", "failed", "idle", "paused"]);
  assert.equal(desks[0].current.id, "a1");
  assert.equal(desks[0].queued, 1);
  assert.equal(desks[0].lastEvent.id, "ev");
  assert.equal(desks[2].current.id, "c1", "the oldest queued task is next");
  assert.equal(desks[4].current, null);
  assert.equal(desks[4].doneToday, 1);
});

test("a failure only counts while it is the agent's latest task", () => {
  const [desk] = deriveAgents({ agents: [agent("a")], tasks: [task("new", "a", "completed"), task("old", "a", "failed")], events: [] });
  assert.equal(desk.state, "idle");
});

test("an empty snapshot gives no desks", () => {
  assert.deepEqual(deriveAgents({}), []);
  assert.equal(ago("2026-10-30T11:30:00Z", Date.parse("2026-10-30T12:00:00Z")), "30 分鐘前");
});

test("event boards show the countdown, progress and only non-empty sections", () => {
  const { deriveEventBoards } = createRequire(import.meta.url)("../renderer/state.js");
  const item = (title, extra = {}) => ({ id: title, title, owner: "Karen", due_date: "2026-11-09", status: "todo", blocker: null, waiting_on: null, ...extra });
  const [board] = deriveEventBoards({ event_boards: [{
    plan_id: "p", title: "Anniversary", stage: "before", days_to_start: 16, progress: { done: 2, total: 27, percent: 7 },
    blocked: [item("Mindbody", { status: "blocked", blocker: "Needs Gary" })], overdue: [], due_soon: [item("Call Giacomo")],
    waiting: [item("Gary decides", { owner: "Gary", waiting_on: "Gary" })],
    owners: [{ owner: "Karen", open: 18, next: [item("Call Giacomo")] }],
  }] });
  assert.equal(board.countdown, "仲有 16 日");
  assert.equal(board.percent, 7);
  assert.deepEqual(board.sections.map((section) => section.key), ["blocked", "due_soon", "waiting"]);
  assert.deepEqual(board.sections[0].items[0], ["Mindbody", "11/9 · Karen · Needs Gary"]);
  assert.deepEqual(board.owners[0], { owner: "Karen", open: 18, next: "Call Giacomo" });
  assert.equal(deriveEventBoards({}).length, 0, "older portals without event boards show nothing");
});

test("tasks go to their brand's zone and roles map to stations", () => {
  const { zoneFor, deriveOffice, zoneCounts } = createRequire(import.meta.url)("../renderer/state.js");
  assert.equal(zoneFor({ client_slug: "boardwalk", title: "Reel" }), "boardwalk");
  assert.equal(zoneFor({ client_slug: null, title: "MVP Anniversary poster" }), "mvp");
  assert.equal(zoneFor({ client_slug: "red-house", title: "Eye exam promo" }), "hq", "other clients work from HQ");
  assert.equal(zoneFor({ title: "Website copy" }), "hq");
  const office = deriveOffice({
    agents: [agent("creative"), agent("pm"), agent("growth"), agent("operations")],
    tasks: [
      task("c1", "creative", "running", { client_slug: "mvp" }),
      task("p1", "pm", "waiting_for_approval", { title: "Boardwalk plan" }),
      task("o1", "operations", "running", { client_slug: "mvp" }),
    ],
    events: [],
  });
  const by = Object.fromEntries(office.map((info) => [info.key, info]));
  assert.deepEqual([by.creative.role, by.creative.zone], ["designer", "mvp"]);
  assert.deepEqual([by.pm.role, by.pm.zone], ["pm", "boardwalk"]);
  assert.deepEqual([by.growth.role, by.growth.zone, by.growth.state], ["media", "hq", "idle"]);
  assert.deepEqual([by.operations.zone, by.operations.brand], ["hq", "mvp"], "ops stays in HQ but still shows the brand");
  assert.deepEqual(office.filter((info) => info.planned).map((info) => info.role), ["video", "finance", "sales"]);
  assert.deepEqual(zoneCounts(office).mvp, { busy: 1, waiting: 0, total: 1 });
  assert.deepEqual(zoneCounts(office).boardwalk, { busy: 0, waiting: 1, total: 1 });
});

test("a stage about reading material sends the agent to the library", () => {
  const { deriveAgents } = createRequire(import.meta.url)("../renderer/state.js");
  const [reading, drawing] = deriveAgents({
    agents: [agent("research"), agent("creative")],
    tasks: [task("r1", "research", "running", { current_stage: "reading_brand_guide" }), task("c1", "creative", "running", { current_stage: "drafting" })],
    events: [],
  });
  assert.equal(reading.fetching, true);
  assert.equal(drawing.fetching, false);
});
