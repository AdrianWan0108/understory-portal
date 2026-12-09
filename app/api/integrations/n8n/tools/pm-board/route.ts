import type { NextRequest } from "next/server";
import { aiAdmin, aiError } from "@/lib/ai-workspace/server";
import { pmBoardToolRequestSchema } from "@/lib/ai-workspace/schemas";
import { verifyAiPayload } from "@/lib/ai-workspace/signatures";
import { todayIn } from "@/lib/ai-workspace/event-board";
import { PROJECTS_TOOL_VISIBILITY_FILTER } from "@/lib/ai-workspace/projects-tool";
import {
  PM_AI_TASK_SELECT, PM_POST_SELECT, PM_PROJECT_SELECT, authorizePmBoardRequest, summarizePmBoard,
  type PmAiTaskRecord, type PmPostRecord, type PmProjectRecord,
} from "@/lib/ai-workspace/pm-board";
import { loadPmEvents } from "@/lib/ai-workspace/pm-events";

export const runtime = "nodejs";

const PM_TIME_ZONE = "America/Toronto";
const ROW_LIMIT = 500;

// Read-only Project Manager tool. Returns the deterministic board: what is
// overdue, due in the next 3 days, needs a decision, and which AI tasks are stuck.
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyAiPayload({
    secret: process.env.N8N_PORTAL_SHARED_SECRET ?? "",
    timestamp: request.headers.get("x-ai-timestamp"),
    signature: request.headers.get("x-ai-signature"),
    body: raw,
  })) return aiError("Invalid integration signature.", 401);

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return aiError("Invalid JSON.", 400); }
  const parsed = pmBoardToolRequestSchema.safeParse(payload);
  if (!parsed.success) return aiError("Invalid pm_board tool request.", 400);
  const input = parsed.data;
  const admin = aiAdmin();

  const { data: run, error: runError } = await admin.from("ai_task_runs").select("task_id").eq("id", input.run_id).maybeSingle();
  if (runError) return aiError("Could not authorize pm_board tool request.", 500);
  const { data: task, error: taskError } = await admin.from("ai_tasks").select("id, assigned_agent, client_id").eq("id", input.task_id).maybeSingle();
  if (taskError) return aiError("Could not authorize pm_board tool request.", 500);
  const { data: config, error: configError } = task
    ? await admin.from("ai_agent_configs").select("allowed_tools, permitted_client_ids").eq("agent_key", task.assigned_agent).maybeSingle()
    : { data: null, error: null };
  if (configError) return aiError("Could not authorize pm_board tool request.", 500);

  const authorization = authorizePmBoardRequest({ request: input, run, task, config });
  if (!authorization.ok) {
    if (authorization.reason === "tool_not_allowed") return aiError("pm_board tool is not allowed for this agent.", 403);
    if (authorization.reason === "client_scope_conflict") return aiError("Client is outside the permitted task scope.", 403);
    return aiError("Task or run not found.", 404);
  }

  let projectQuery = admin.from("division_tasks").select(PM_PROJECT_SELECT).or(PROJECTS_TOOL_VISIBILITY_FILTER).neq("status", "approved").limit(ROW_LIMIT);
  let postQuery = admin.from("tasks").select(PM_POST_SELECT).neq("status", "posted").limit(ROW_LIMIT);
  let aiQuery = admin.from("ai_tasks").select(PM_AI_TASK_SELECT)
    .in("status", ["queued", "running", "waiting_for_input", "waiting_for_approval", "failed"]).neq("id", input.task_id)
    .order("updated_at", { ascending: false }).limit(100);
  if (authorization.clientIds) {
    projectQuery = projectQuery.in("client_id", authorization.clientIds);
    postQuery = postQuery.in("client_id", authorization.clientIds);
    aiQuery = aiQuery.in("client_id", authorization.clientIds);
  }
  const [projects, posts, aiTasks] = await Promise.all([
    projectQuery, postQuery, input.filters.include_ai_tasks ? aiQuery : Promise.resolve({ data: [], error: null }),
  ]);
  if (projects.error || posts.error || aiTasks.error) return aiError("Could not read the project board.", 500);
  // Event plans ride along in the same brief (the Event Planner's daily check is
  // folded in here) when the PM is allowed the events tool.
  let events: Awaited<ReturnType<typeof loadPmEvents>> = [];
  if (authorization.eventsAllowed) {
    try { events = await loadPmEvents(authorization.clientIds); } catch { return aiError("Could not read event plans.", 500); }
  }

  const board = summarizePmBoard({
    projects: (projects.data ?? []) as unknown as PmProjectRecord[],
    posts: (posts.data ?? []) as unknown as PmPostRecord[],
    aiTasks: (aiTasks.data ?? []) as unknown as PmAiTaskRecord[],
    events,
    today: todayIn(PM_TIME_ZONE),
  });
  return Response.json({ schema_version: 1, tool: "pm_board", time_zone: PM_TIME_ZONE, board });
}
