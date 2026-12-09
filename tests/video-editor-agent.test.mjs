import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { agentKeySchema, structuredOutputSchema, videoDraftSchema } from "../lib/ai-workspace/schemas.ts";
import { MAC_WORKER_AGENTS, isStaleTask } from "../lib/ai-workspace/stale.ts";

const draft = {
  schema_version: 1, kind: "video_draft", draft_name: "Winter Dry Eye", client: "Boardwalk Eye Care", preset: "talking-head",
  stage: "draft_ready", length_seconds: 48.2, shots: 14, captions: 40, brand_applied: false, edit_plan: "# Edit plan",
  open_questions: ["Which hook?"], requires_human_review: true,
};

test("video editor migration adds the agent and keeps the key constraint in sync", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261208120000_add_video_editor_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  assert.deepEqual(keys, agentKeySchema.options.filter((key) => !["designer", "media_buyer", "strategist", "ops_finance"].includes(key)));
  assert.match(sql, /'video_editor', 'Video Editor'/);
  assert.match(sql, /"provider":"worker"/);
});

test("video_draft output is strict and always needs human review", () => {
  assert.equal(structuredOutputSchema.parse(draft).kind, "video_draft");
  assert.equal(videoDraftSchema.safeParse({ ...draft, requires_human_review: false }).success, false);
  assert.equal(videoDraftSchema.safeParse({ ...draft, exported_url: "https://example.com/v.mp4" }).success, false);
  assert.equal(videoDraftSchema.safeParse({ ...draft, preset: "documentary" }).success, false);
});

test("a queued video editor task waits for the Mac instead of turning stuck", () => {
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  assert.ok(MAC_WORKER_AGENTS.has("video_editor"));
  assert.equal(isStaleTask({ status: "queued", assigned_agent: "video_editor", updated_at: old }), false);
  assert.equal(isStaleTask({ status: "running", assigned_agent: "video_editor", updated_at: old }), true);
  assert.equal(isStaleTask({ status: "queued", assigned_agent: "content", updated_at: old }), true);
});
