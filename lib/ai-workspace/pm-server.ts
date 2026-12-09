import "server-only";

import { createHash } from "node:crypto";
import { aiAdmin } from "./server";
import { signAiPayload } from "./signatures";
import { MAC_WORKER_AGENTS } from "./stale";
import { pmPlanSchema, type PmPlan } from "./schemas";
import { handoffObjective, readyPmSteps, type PmChildState, type PmPlanStepLike } from "./pm-day";

// Same UUIDv5-style ids the n8n PM workflow uses, so a step created here or in
// n8n gets the same task id and idempotency key and is never created twice.
export function stableUuid(name: string) {
  const namespace = Buffer.from("6ba7b8109dad11d180b400c04fd430c8", "hex");
  const digest = createHash("sha1").update(Buffer.concat([namespace, Buffer.from(name, "utf8")])).digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
}

export const pmStepKey = (parentTaskId: string, stepId: string) => `pm:${parentTaskId}:${stepId}`;

type ParentTask = {
  id: string; title: string; client_id: string | null; project_id: string | null; requested_by: string; priority: string;
  input_payload: Record<string, unknown> | null; structured_output: unknown; assigned_agent: string;
};

// The latest pm_plan on a PM task, or null when it has none or it does not parse.
export function planOf(task: Pick<ParentTask, "structured_output">): PmPlan | null {
  const parsed = pmPlanSchema.safeParse(task.structured_output);
  return parsed.success ? parsed.data : null;
}

// Child AI tasks of a plan, keyed by step id (found by their idempotency keys).
export async function loadPlanChildren(parentTaskId: string, plan: PmPlan) {
  const keys = plan.steps.map((step) => pmStepKey(parentTaskId, step.step_id));
  const { data, error } = await aiAdmin().from("ai_tasks").select("id, idempotency_key, status, title, output_summary").in("idempotency_key", keys);
  if (error) throw error;
  const children = new Map<string, PmChildState>();
  for (const row of data ?? []) {
    const stepId = String(row.idempotency_key).split(":").pop() as string;
    children.set(stepId, { task_id: row.id, status: row.status, title: row.title, output_summary: row.output_summary });
  }
  return children;
}

// Create one step's AI task. Mac-worker agents are left queued for the worker;
// the copywriter (content) still runs in n8n and is dispatched there.
async function createStepTask(parent: ParentTask, step: PmPlanStepLike, objective: string, references: Array<{ type: string; id: string; title: string }>, origin: string) {
  const admin = aiAdmin();
  const agent = step.agent as string;
  const { data: config } = await admin.from("ai_agent_configs").select("enabled").eq("agent_key", agent).maybeSingle();
  if (!config?.enabled) return { ok: false as const, reason: "agent_paused" };
  const key = pmStepKey(parent.id, step.step_id);
  const taskId = stableUuid(`${key}:task`);
  const runId = stableUuid(`${key}:run`);
  const correlationId = stableUuid(`${key}:correlation`);
  const payload = parent.input_payload ?? {};
  const slack = typeof payload.channel_id === "string"
    ? { channel_id: payload.channel_id, user_id: payload.user_id, message_ts: payload.message_ts, thread_ts: payload.thread_ts ?? payload.message_ts }
    : {};
  const portalDeepLink = `/team-hub/ai-workspace/tasks/${taskId}`;
  const { data: created, error } = await admin.rpc("ai_create_task", {
    p_task: { id: taskId, client_id: parent.client_id, project_id: parent.project_id, content_item_id: null, requested_by: parent.requested_by,
      assigned_profile_id: null, assigned_agent: agent, title: step.title.slice(0, 200), objective,
      input_payload: { source: "pm", parent_task_id: parent.id, pm_step_id: step.step_id, due_date: step.due_date, handoff: true, ...slack },
      context_references: [{ type: "ai_task", id: parent.id, title: parent.title.slice(0, 300) }, ...references],
      priority: parent.priority || "normal", portal_deep_link: portalDeepLink, idempotency_key: key, correlation_id: correlationId },
    p_run: { id: runId, trigger_source: "system_event", idempotency_key: `${key}:run:1` },
    p_event: { event_key: stableUuid(`${key}:created`), summary: `Project Manager handed over step ${step.step_id} after the steps it waited on finished.` },
  });
  if (error || !created) return { ok: false as const, reason: "create_failed" };
  if (created.duplicate) return { ok: true as const, task_id: created.id as string, duplicate: true };
  if (MAC_WORKER_AGENTS.has(agent)) {
    await admin.from("ai_task_events").insert({ task_id: taskId, run_id: runId, event_key: `${key}:queued_for_mac`, kind: "dispatched",
      summary: "Queued for the Mac worker by the Project Manager.", correlation_id: correlationId });
    return { ok: true as const, task_id: taskId, duplicate: false };
  }
  const base = process.env.N8N_WEBHOOK_BASE_URL;
  const secret = process.env.N8N_PORTAL_SHARED_SECRET;
  if (!base || !secret || secret.length < 32) return { ok: true as const, task_id: taskId, duplicate: false };
  try {
    const body = JSON.stringify({ schema_version: 1, task_id: taskId, run_id: runId, correlation_id: correlationId, idempotency_key: key,
      context_url: `${origin}/api/ai/tasks/${taskId}/context`, portal_deep_link: `${origin}${portalDeepLink}`, agent });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await fetch(new URL(`${base.replace(/\/$/, "")}/ai-task`), { method: "POST",
      headers: { "content-type": "application/json", "x-ai-timestamp": timestamp, "x-ai-signature": signAiPayload(secret, timestamp, body) },
      body, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`n8n returned ${response.status}`);
    await admin.from("ai_task_events").insert({ task_id: taskId, run_id: runId, event_key: `${key}:dispatched`, kind: "dispatched", summary: "Sent to n8n by the Project Manager.", correlation_id: correlationId });
  } catch {
    await admin.from("ai_tasks").update({ status: "failed", current_stage: "dispatch", error_details: "Could not dispatch to n8n. Retry from the task page.", updated_at: new Date().toISOString() }).eq("id", taskId);
  }
  return { ok: true as const, task_id: taskId, duplicate: false };
}

// Start every step whose earlier steps have all completed, carrying what those
// steps delivered into its brief. Safe to call any number of times.
export async function advancePmPlan(parentTaskId: string, origin: string) {
  const { data: parent, error } = await aiAdmin().from("ai_tasks")
    .select("id, title, client_id, project_id, requested_by, priority, input_payload, structured_output, assigned_agent").eq("id", parentTaskId).maybeSingle();
  if (error || !parent || parent.assigned_agent !== "pm") return { started: [] as string[] };
  const plan = planOf(parent as ParentTask);
  if (!plan) return { started: [] as string[] };
  const children = await loadPlanChildren(parent.id, plan);
  const started: string[] = [];
  for (const step of readyPmSteps(plan.steps, children)) {
    const references = step.depends_on.map((dependency) => children.get(dependency))
      .filter((child): child is PmChildState => Boolean(child))
      .map((child) => ({ type: "ai_task", id: child.task_id, title: child.title.slice(0, 300) }));
    const result = await createStepTask(parent as ParentTask, step, handoffObjective(step, children, parent.title), references, origin);
    if (result.ok && !result.duplicate) started.push(step.step_id);
  }
  return { started };
}

// Called when any task completes: if it is a PM step, hand over the next steps.
export async function advanceAfterCompletion(taskId: string, origin: string) {
  const { data: task } = await aiAdmin().from("ai_tasks").select("input_payload").eq("id", taskId).maybeSingle();
  const payload = (task?.input_payload ?? {}) as Record<string, unknown>;
  if (payload.source !== "pm" || typeof payload.parent_task_id !== "string") return { started: [] as string[] };
  return advancePmPlan(payload.parent_task_id, origin);
}
