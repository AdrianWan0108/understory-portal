import "server-only";

import { aiAdmin } from "./server";
import { EVENT_ITEM_SELECT, EVENT_PLAN_SELECT, summarizeEventPlan, type EventItemRecord, type EventPlanRecord } from "./event-board";
import type { PmEventInput } from "./pm-board";

// Event plans that are still planning or live, summarized for the Project
// Manager's daily brief. clientIds null = every client; plans with no client
// are internal and always included.
export async function loadPmEvents(clientIds: string[] | null): Promise<PmEventInput[]> {
  const admin = aiAdmin();
  const { data: planRows, error: planError } = await admin.from("event_plans").select(EVENT_PLAN_SELECT)
    .in("status", ["planning", "live"]).order("start_date", { ascending: true }).limit(10);
  if (planError) throw planError;
  const plans = ((planRows ?? []) as EventPlanRecord[])
    .filter((plan) => !clientIds || !plan.client_id || clientIds.includes(plan.client_id));
  if (!plans.length) return [];
  const { data: itemRows, error: itemError } = await admin.from("event_plan_items").select(EVENT_ITEM_SELECT)
    .in("plan_id", plans.map((plan) => plan.id)).order("sort_order", { ascending: true });
  if (itemError) throw itemError;
  const items = (itemRows ?? []) as EventItemRecord[];
  return plans.map((plan) => {
    const summary = summarizeEventPlan(plan, items.filter((item) => item.plan_id === plan.id));
    return {
      plan_id: plan.id, title: plan.title, slack_target: plan.slack_target ?? null, start_date: plan.start_date, end_date: plan.end_date,
      days_to_start: summary.days_to_start, stage: summary.stage, progress: summary.progress,
      blocked: summary.blocked, waiting: summary.waiting, overdue: summary.overdue, due_soon: summary.due_soon,
    };
  });
}
