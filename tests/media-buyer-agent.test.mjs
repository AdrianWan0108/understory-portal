import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { adsReportSchema, agentKeySchema, structuredOutputSchema } from "../lib/ai-workspace/schemas.ts";
import { MAC_WORKER_AGENTS, isStaleTask } from "../lib/ai-workspace/stale.ts";

const report = {
  schema_version: 1, kind: "ads_report", period: { start: "2026-12-01", end: "2026-12-07" },
  headline: "Boardwalk cost per lead up 40%", summary: "One account spent; results fell.",
  accounts: [{ account_id: "606689832424907", name: "BWO-TOR-CAD", client: "Boardwalk Eye Care", currency: "CAD", spend: 122.27, previous_spend: 98.1,
    results: "9 leads", cost_per_result: 13.59, status: "watch" }],
  findings: [{ account_id: "606689832424907", severity: "watch", title: "Frequency 4.2", detail: "Same audience is seeing the ad too often." }],
  recommendations: [{ account_id: "606689832424907", entity: "Campaign: Winter dry eye", action: "change_ad_creative", change: "Swap in the new carousel",
    reason: "Creative fatigue", risk_level: "low", requires_approval: true }],
  open_questions: [], requires_human_review: true,
};

test("media buyer migration adds the agent, keeps the key constraint in sync and schedules a weekly report", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209020000_add_media_buyer_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  assert.deepEqual(keys, agentKeySchema.options.filter((key) => !["strategist", "ops_finance"].includes(key)));
  assert.match(sql, /'media_buyer', 'Media Buyer'/);
  assert.match(sql, /"weekly_report":\{"day":"monday","time":"09:00"/);
});

test("ads_report is strict, read-only and every recommendation needs approval", () => {
  assert.equal(structuredOutputSchema.parse(report).kind, "ads_report");
  assert.equal(adsReportSchema.safeParse({ ...report, requires_human_review: false }).success, false);
  const rec = report.recommendations[0];
  assert.equal(adsReportSchema.safeParse({ ...report, recommendations: [{ ...rec, requires_approval: false }] }).success, false);
  assert.equal(adsReportSchema.safeParse({ ...report, recommendations: [{ ...rec, applied: true }] }).success, false);
  assert.equal(adsReportSchema.safeParse({ ...report, accounts: [{ ...report.accounts[0], spend: -1 }] }).success, false);
});

test("a queued media buyer task waits for the Mac", () => {
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  assert.ok(MAC_WORKER_AGENTS.has("media_buyer"));
  assert.equal(isStaleTask({ status: "queued", assigned_agent: "media_buyer", updated_at: old }), false);
});
