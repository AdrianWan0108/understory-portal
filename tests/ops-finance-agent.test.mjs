import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { agentKeySchema, opsFinanceBriefSchema, structuredOutputSchema } from "../lib/ai-workspace/schemas.ts";
import { MAC_WORKER_AGENTS } from "../lib/ai-workspace/stale.ts";

const brief = {
  schema_version: 1, kind: "ops_finance_brief", period: { start: "2026-12-01", end: "2026-12-07" }, headline: "2 staff invoices waiting",
  summary: "Quiet week.", staff_hours: [{ name: "Emilia", hours: 12.5, entries: 4 }],
  to_pay: [{ source: "staff_invoice", reference: "INV-2026-11-EM", payee: "Emilia", amount: 500, currency: "CAD", due_date: null, note: "Sent to finance Dec 3" }],
  reminders: ["Pay November staff invoices"], open_questions: [], requires_human_review: true,
};

test("ops & finance migration adds the agent, keeps the key constraint in sync and pauses Operations", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209040000_add_ops_finance_agent.sql", import.meta.url), "utf8");
  const keys = sql.match(/check \(key in \(([^)]*)\)\)/)[1].split(",").map((value) => value.trim().replaceAll("'", ""));
  assert.deepEqual(keys, agentKeySchema.options);
  assert.match(sql, /'ops_finance', 'Ops & Finance'/);
  assert.match(sql, /set enabled = false, updated_at = now\(\) where agent_key = 'operations'/);
});

test("ops_finance_brief is strict, read-only and needs review", () => {
  assert.equal(structuredOutputSchema.parse(brief).kind, "ops_finance_brief");
  assert.equal(opsFinanceBriefSchema.safeParse({ ...brief, requires_human_review: false }).success, false);
  assert.equal(opsFinanceBriefSchema.safeParse({ ...brief, to_pay: [{ ...brief.to_pay[0], paid: true }] }).success, false);
  assert.equal(opsFinanceBriefSchema.safeParse({ ...brief, to_pay: [{ ...brief.to_pay[0], amount: -5 }] }).success, false);
  assert.ok(MAC_WORKER_AGENTS.has("ops_finance"));
});
