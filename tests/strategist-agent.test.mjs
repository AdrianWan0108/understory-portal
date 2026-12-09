import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { agentKeySchema, strategyResultSchema, structuredOutputSchema } from "../lib/ai-workspace/schemas.ts";
import { MAC_WORKER_AGENTS } from "../lib/ai-workspace/stale.ts";

const result = {
  schema_version: 1, kind: "strategy_result", title: "Q1 content pillars", client: "Boardwalk Eye Care", type: "strategy",
  summary: "Lean into myth-busting reels.", body_markdown: "# Q1\n\n- Pillar 1", recommendations: [{ title: "Weekly myth reel", detail: "Every Tuesday.", priority: "high" }],
  sources: [{ title: "Meta Reels guide", url: "https://www.facebook.com/business/help" }], open_questions: [], requires_human_review: true,
};

test("strategist migration adds the agent, keeps the key constraint in sync and keeps Research and Growth paused", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209030000_add_strategist_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  assert.deepEqual(keys, agentKeySchema.options.filter((key) => key !== "ops_finance"));
  assert.match(sql, /'strategist', 'Strategist'/);
  assert.match(sql, /set enabled = false, updated_at = now\(\) where agent_key in \('research', 'growth'\)/);
});

test("strategy_result is strict, sourced with web links and needs review", () => {
  assert.equal(structuredOutputSchema.parse(result).kind, "strategy_result");
  assert.equal(strategyResultSchema.safeParse({ ...result, requires_human_review: false }).success, false);
  assert.equal(strategyResultSchema.safeParse({ ...result, sources: [{ title: "x", url: "javascript:alert(1)" }] }).success, false);
  assert.equal(strategyResultSchema.safeParse({ ...result, sent_to_client: true }).success, false);
  assert.ok(MAC_WORKER_AGENTS.has("strategist"));
});
