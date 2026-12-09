// A queued or running task whose row has not changed for this long never
// reached n8n, or n8n stopped reporting on it. Every n8n event bumps updated_at.
export const STALE_AFTER_MS = 30 * 60 * 1000;

// Agents whose tasks are picked up by a worker on the team Mac instead of n8n. A queued task for them
// simply waits until the Mac is on; only a running task that stops reporting counts as stuck.
export const MAC_WORKER_AGENTS = new Set(["video_editor", "designer", "media_buyer", "strategist", "ops_finance"]);

export function isStaleTask(task: { status: string; assigned_agent?: string | null; updated_at?: string | null; requested_at?: string | null }, now = Date.now()) {
  if (task.status !== "queued" && task.status !== "running") return false;
  if (task.status === "queued" && task.assigned_agent && MAC_WORKER_AGENTS.has(task.assigned_agent)) return false;
  const last = Date.parse(task.updated_at ?? task.requested_at ?? "");
  return Number.isFinite(last) && now - last > STALE_AFTER_MS;
}

export const CANCELLABLE_STATUSES = new Set(["queued", "running", "waiting_for_input", "waiting_for_approval", "failed"]);
