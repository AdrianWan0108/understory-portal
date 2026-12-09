import "server-only";

import { aiAdmin } from "./server";
import { isStaleTask } from "./stale";
import { loadEventBoards } from "./event-server";
import { officeEventBoard } from "./event-board";
import { localDate } from "./pm-day";

// The PM counts as on duty while its 15-minute tick ran in the last 40 minutes.
const PM_DUTY_WINDOW_MS = 40 * 60_000;

// Read-only status snapshot shared by the desktop AI Office and the Team Hub
// AI Office page. It returns titles and stages only: no objectives, outputs,
// client data, costs or approval content. Event boards add item titles,
// owners, due dates and blocker notes.
export async function loadOfficeSnapshot(origin: string) {
  const admin = aiAdmin();
  const [agents, configs, tasks, events, approvals] = await Promise.all([
    admin.from("ai_agents").select("key, name, responsibility, visual_key").order("name"),
    admin.from("ai_agent_configs").select("agent_key, enabled, schedule_config"),
    admin.from("ai_tasks").select("id, assigned_agent, client_id, requested_by, title, status, approval_status, priority, current_stage, requested_at, started_at, completed_at, updated_at, portal_deep_link").order("requested_at", { ascending: false }).limit(150),
    admin.from("ai_task_events").select("id, task_id, kind, summary, created_at").order("created_at", { ascending: false }).limit(40),
    admin.from("ai_approvals").select("id, task_id").eq("status", "pending"),
  ]);
  if (agents.error || configs.error || tasks.error || events.error || approvals.error) return null;
  // The event board is optional: an office without event tables still loads.
  const eventBoards = await loadEventBoards().catch(() => []);
  // The Media Buyer's live ads board (spend, results, alerts per account), kept current by the Mac ads worker.
  const adsBoard = await admin.from("ai_ads_board").select("account_id, name, client_slug, currency, status, spend_today, spend_7d, results_7d, cost_per_result, active_ads, headline, alerts, checked_at").order("name");
  // Each task and event board carries its client's slug so the office can send
  // the agent to that brand's zone. Only the slug leaves the server.
  const clientIds = [...new Set([...(tasks.data ?? []).map((task) => task.client_id), ...eventBoards.map((board) => board.plan.client_id)].filter((id): id is string => Boolean(id)))];
  const clients = clientIds.length ? await admin.from("clients").select("id, slug").in("id", clientIds) : { data: [] as Array<{ id: string; slug: string }> };
  const slugs = new Map((clients.data ?? []).map((client) => [client.id as string, client.slug as string]));
  // The first name of whoever asked for each task, so an agent waiting for an
  // approval walks to that person in the office. Only the first name leaves the server.
  const requesterIds = [...new Set((tasks.data ?? []).map((task) => task.requested_by).filter((id): id is string => Boolean(id)))];
  const requesters = requesterIds.length ? await admin.from("profiles").select("id, full_name").in("id", requesterIds) : { data: [] as Array<{ id: string; full_name: string | null }> };
  const firstNames = new Map((requesters.data ?? []).map((profile) => [profile.id as string, String(profile.full_name ?? "").trim().split(/\s+/)[0] || null]));
  const pmDuty = await loadPmDuty(admin, (configs.data ?? []).find((config) => config.agent_key === "pm")).catch(() => null);
  const enabled = new Map((configs.data ?? []).map((config) => [config.agent_key, config.enabled]));
  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    portal_origin: origin,
    agents: (agents.data ?? []).map((agent) => ({ ...agent, enabled: enabled.get(agent.key) ?? true })),
    // A stuck task is reported as failed, so the office shows it as an error
    // instead of someone working forever. The installed app needs no update.
    tasks: (tasks.data ?? []).map(({ client_id: clientId, requested_by: requestedBy, ...task }) => {
      const row = { ...task, client_slug: clientId ? slugs.get(clientId) ?? null : null, requested_by_name: requestedBy ? firstNames.get(requestedBy) ?? null : null };
      return isStaleTask(row) ? { ...row, status: "failed", current_stage: "stuck_no_progress" } : row;
    }),
    events: events.data ?? [],
    pending_approvals: (approvals.data ?? []).map((approval) => approval.task_id),
    pm_duty: pmDuty,
    ads_board: adsBoard.error ? [] : adsBoard.data ?? [],
    event_boards: eventBoards.map((board) => ({
      ...officeEventBoard(board.summary, board.items),
      client_slug: (board.plan.client_id ? slugs.get(board.plan.client_id) : null) ?? (board.plan.slack_target !== "admin" ? board.plan.slack_target : null) ?? null,
    })),
  };
}

type PmConfig = { enabled: boolean; schedule_config: unknown } | undefined;

// What the Project Manager's tick has done today, so the office can show it
// on duty: when it last ran, how many morning lists went out and the next
// meeting (title and time only).
async function loadPmDuty(admin: ReturnType<typeof aiAdmin>, config: PmConfig) {
  if (!config?.enabled) return null;
  const schedule = (config.schedule_config ?? {}) as { last_tick?: { at?: string }; daily_lists?: { timezone?: string } };
  const lastTickAt = schedule.last_tick?.at ?? null;
  const timeZone = schedule.daily_lists?.timezone || "America/Toronto";
  const now = Date.now();
  const today = localDate(now, timeZone);
  const [lists, meeting] = await Promise.all([
    admin.from("pm_daily_lists").select("person", { count: "exact", head: true }).eq("list_date", today),
    admin.from("pm_meetings").select("title, starts_at").eq("status", "scheduled").gte("starts_at", new Date(now).toISOString()).order("starts_at").limit(1).maybeSingle(),
  ]);
  return {
    on_duty: Boolean(lastTickAt && now - new Date(lastTickAt).getTime() < PM_DUTY_WINDOW_MS),
    last_tick_at: lastTickAt,
    time_zone: timeZone,
    lists_today: lists.count ?? 0,
    next_meeting: meeting.data ? { title: meeting.data.title as string, starts_at: meeting.data.starts_at as string } : null,
  };
}
