import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { agentKeySchema, designDraftSchema, structuredOutputSchema } from "../lib/ai-workspace/schemas.ts";
import { MAC_WORKER_AGENTS, isStaleTask } from "../lib/ai-workspace/stale.ts";

const draft = {
  schema_version: 1, kind: "design_draft", title: "Winter dry eye tips", client: "Boardwalk Eye Care", format: "carousel",
  figma_url: "https://www.figma.com/design/AbC123/Boardwalk-Winter-dry-eye", frames: 5, caption: "Dry eyes this winter?", brand_applied: true,
  notes: "Five 1080x1350 slides.", open_questions: ["Use Dr. Sarah's photo on slide 1?"], requires_human_review: true,
};

test("designer migration adds the agent, keeps the key constraint in sync and pauses Creative", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209010000_add_designer_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  assert.deepEqual(keys, agentKeySchema.options.filter((key) => !["media_buyer", "strategist", "ops_finance"].includes(key)));
  assert.match(sql, /'designer', 'Designer'/);
  assert.match(sql, /"provider":"worker"/);
  assert.match(sql, /set enabled = false, updated_at = now\(\) where agent_key = 'creative'/);
});

test("design_draft output is strict, needs review and only takes Figma links", () => {
  assert.equal(structuredOutputSchema.parse(draft).kind, "design_draft");
  assert.equal(designDraftSchema.safeParse({ ...draft, caption: null }).success, true);
  assert.equal(designDraftSchema.safeParse({ ...draft, requires_human_review: false }).success, false);
  assert.equal(designDraftSchema.safeParse({ ...draft, figma_url: "https://evil.example.com/design/x" }).success, false);
  assert.equal(designDraftSchema.safeParse({ ...draft, published_url: "https://instagram.com/p/x" }).success, false);
  assert.equal(designDraftSchema.safeParse({ ...draft, format: "billboard" }).success, false);
});

test("a queued designer task waits for the Mac instead of turning stuck", () => {
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  assert.ok(MAC_WORKER_AGENTS.has("designer"));
  assert.equal(isStaleTask({ status: "queued", assigned_agent: "designer", updated_at: old }), false);
  assert.equal(isStaleTask({ status: "running", assigned_agent: "designer", updated_at: old }), true);
});
