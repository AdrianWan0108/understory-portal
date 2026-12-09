import type { NextRequest } from "next/server";
import { aiAdmin, aiError } from "@/lib/ai-workspace/server";
import { taskEventSchema, type EventBrief, type PmBrief, type PmMeetingOutput, type PmPlan } from "@/lib/ai-workspace/schemas";
import { verifyAiPayload } from "@/lib/ai-workspace/signatures";
import { HIGH_RISK_ACTIONS, requiresHumanApproval } from "@/lib/ai-workspace/policy";
import { eventBriefSlackMessage, pmBriefSlackMessage, pmEventChannelSlackMessage, pmMeetingSavedSlackMessage, pmPlanSlackMessage } from "@/lib/ai-workspace/slack-message";
import { loadPmEvents } from "@/lib/ai-workspace/pm-events";
import { advanceAfterCompletion } from "@/lib/ai-workspace/pm-server";
import { sendSlackMessage, type SlackWebhookTarget } from "@/lib/slack";

export const runtime = "nodejs";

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
  const parsed = taskEventSchema.safeParse(payload);
  if (!parsed.success) return aiError("Invalid or unsupported event schema.", 400);
  const event = parsed.data;
  if (event.output?.kind === "approval_request" && !event.approval) return aiError("Approval output requires an approval request.", 400);
  if (event.approval && requiresHumanApproval(event.approval.action_type, event.approval.risk_level) && event.approval.risk_level !== "high") {
    return aiError("High-risk action must request high-risk approval.", 400);
  }
  const completedHighRiskActions = event.tool_actions.filter((action) => action.result === "success" && HIGH_RISK_ACTIONS.has(action.name));
  if (completedHighRiskActions.length) {
    const { data: task } = await aiAdmin().from("ai_tasks").select("assigned_agent").eq("id", event.task_id).maybeSingle();
    const { data: config } = task ? await aiAdmin().from("ai_agent_configs").select("allowed_actions").eq("agent_key", task.assigned_agent).maybeSingle() : { data: null };
    if (completedHighRiskActions.some((action) => !config?.allowed_actions?.includes(action.name))) return aiError("High-risk action is disabled for this agent.", 409);
    const { data: approved } = await aiAdmin().from("ai_approvals").select("action_type").eq("task_id", event.task_id).eq("status", "approved");
    if (completedHighRiskActions.some((action) => !(approved ?? []).some((approval) => approval.action_type === action.name))) {
      return aiError("High-risk tool action has no matching human approval.", 409);
    }
  }

  const { data, error } = await aiAdmin().rpc("ai_apply_task_event", { p_event: event });
  if (error) {
    if (error.message.includes("status transition")) return aiError("Invalid task status transition.", 409);
    if (error.message.includes("not found") || error.message.includes("correlation mismatch")) return aiError("Task or run not found.", 404);
    if (error.message.includes("requires output")) return aiError("Completed runs require a versioned output or approval request.", 400);
    return aiError("Could not record task event.", 500);
  }
  if (data?.accepted && event.status === "completed" && event.output?.kind === "event_brief") {
    await postEventBrief(event.output, request.nextUrl.origin);
  }
  if (data?.accepted && event.status === "completed" && (event.output?.kind === "pm_brief" || event.output?.kind === "pm_plan" || event.output?.kind === "pm_meeting")) {
    await postPmOutput(event.output, event.task_id, request.nextUrl.origin);
  }
  // A finished Project Manager step hands its result to the steps that waited on it.
  if (data?.accepted && event.status === "completed") {
    const origin = (process.env.FRONTEND_URL ?? request.nextUrl.origin).replace(/\/$/, "");
    await advanceAfterCompletion(event.task_id, origin).catch(() => undefined);
  }
  return Response.json(data);
}

// The Event Planner's brief goes to the plan's Slack channel once, when the
// event is first accepted. A Slack failure never fails the event itself.
async function postEventBrief(brief: EventBrief, origin: string) {
  try {
    const { data: plan } = await aiAdmin().from("event_plans").select("slack_target").eq("id", brief.plan_id).maybeSingle();
    if (!plan?.slack_target) return;
    const base = process.env.FRONTEND_URL?.replace(/\/$/, "") || origin;
    await sendSlackMessage(plan.slack_target as SlackWebhookTarget, eventBriefSlackMessage({ ...brief, url: `${base}/team-hub/ai-workspace/events` }));
  } catch {
    // Slack is a convenience copy; the brief is already stored on the task.
  }
}

// Project Manager plans and daily briefs go to the admin channel once, when the
// event is first accepted. A Slack failure never fails the event itself.
async function postPmOutput(output: PmBrief | PmPlan | PmMeetingOutput, taskId: string, origin: string) {
  try {
    const base = process.env.FRONTEND_URL?.replace(/\/$/, "") || origin;
    const url = `${base}/team-hub/ai-workspace/tasks/${taskId}`;
    if (output.kind === "pm_brief") {
      // Event plans are read from the board here, not from the model, so the
      // brief always carries them (the Event Planner's daily post is folded in).
      const events = await loadPmEvents(null).catch(() => []);
      await sendSlackMessage("admin", pmBriefSlackMessage({ ...output, url, events }));
      const eventsUrl = `${base}/team-hub/ai-workspace/events`;
      for (const event of events) {
        if (!event.slack_target || event.slack_target === "admin") continue;
        await sendSlackMessage(event.slack_target as SlackWebhookTarget, pmEventChannelSlackMessage({ as_of: output.as_of, event, url: eventsUrl })).catch(() => undefined);
      }
      return;
    }
    if (output.kind === "pm_meeting") {
      const when = new Intl.DateTimeFormat("zh-HK", { timeZone: "America/Toronto", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
        .format(new Date(output.starts_at));
      await sendSlackMessage("admin", pmMeetingSavedSlackMessage({ title: output.title, when, attendees: output.attendees, url }));
      return;
    }
    const { data: task } = await aiAdmin().from("ai_tasks").select("title").eq("id", taskId).maybeSingle();
    await sendSlackMessage("admin", pmPlanSlackMessage({ ...output, title: task?.title ?? "New request", url }));
  } catch {
    // Slack is a convenience copy; the output is already stored on the task.
  }
}
