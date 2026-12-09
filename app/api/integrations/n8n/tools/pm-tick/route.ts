import type { NextRequest } from "next/server";
import { aiAdmin, aiError } from "@/lib/ai-workspace/server";
import { pmTickRequestSchema } from "@/lib/ai-workspace/schemas";
import { verifyAiPayload } from "@/lib/ai-workspace/signatures";
import { PROJECTS_TOOL_VISIBILITY_FILTER } from "@/lib/ai-workspace/projects-tool";
import { PM_POST_SELECT, PM_PROJECT_SELECT, type PmPostRecord, type PmProjectRecord } from "@/lib/ai-workspace/pm-board";
import {
  PM_MEETING_SELECT, buildPersonDay, localDate, meetingNeedsHourReminder, meetingPrep, openHumanSteps, personMatcher,
  type PmMeetingRecord,
} from "@/lib/ai-workspace/pm-day";
import { advancePmPlan, loadPlanChildren, planOf } from "@/lib/ai-workspace/pm-server";
import { pmMeetingPrepSlackMessage, pmPersonDaySlackMessage } from "@/lib/ai-workspace/slack-message";
import { sendSlackMessage } from "@/lib/slack";

export const runtime = "nodejs";

const ROW_LIMIT = 500;
const PLAN_WINDOW_DAYS = 30;
const AI_SELECT = "id, client_id, project_id, assigned_agent, title, status, output_summary, completed_at";

type DailyListConfig = { time?: string; timezone?: string; people?: string[] };
type Message = { slack_user_id: string; text: string; kind: "daily_list" | "meeting_prep"; person: string };

// The Project Manager's 15-minute tick. Plain code, no model: hands finished
// plan steps to the next agent, sends each listed person their morning list
// once a day, and sends a prep note about an hour before each meeting.
// n8n posts the returned messages as Slack DMs. A message is claimed (marked
// sent) before it is returned, so a retried tick never sends it twice.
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
  const parsed = pmTickRequestSchema.safeParse(payload);
  if (!parsed.success) return aiError("Invalid pm_tick request.", 400);
  const { dry_run: dryRun } = parsed.data;

  const admin = aiAdmin();
  const origin = (process.env.FRONTEND_URL ?? request.nextUrl.origin).replace(/\/$/, "");
  const { data: config } = await admin.from("ai_agent_configs").select("enabled, schedule_config").eq("agent_key", "pm").maybeSingle();
  if (!config?.enabled) return Response.json({ schema_version: 1, tool: "pm_tick", paused: true, messages: [] });
  const schedule = (config.schedule_config ?? {}) as { daily_lists?: DailyListConfig };
  const lists = schedule.daily_lists ?? {};
  const timeZone = lists.timezone || "America/Toronto";
  const now = Date.now();
  const today = localDate(now, timeZone);
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(now));

  // 1. Hand-offs: any PM plan step whose earlier steps finished but did not start
  //    (for example if the completion event's hand-off failed) starts now.
  const since = new Date(now - PLAN_WINDOW_DAYS * 86_400_000).toISOString();
  const { data: planRows, error: planError } = await admin.from("ai_tasks")
    .select("id, title, structured_output, status").eq("assigned_agent", "pm").eq("status", "completed").gte("requested_at", since)
    .order("requested_at", { ascending: false }).limit(50);
  if (planError) return aiError("Could not read Project Manager plans.", 500);
  const plans = (planRows ?? []).map((row) => ({ row, plan: planOf(row) })).filter((entry) => entry.plan !== null);
  const handedOff: Array<{ plan: string; steps: string[] }> = [];
  const startedByPlan = new Map<string, Set<string>>();
  for (const { row, plan } of plans) {
    if (!dryRun && plan!.steps.some((step) => step.depends_on.length)) {
      const result = await advancePmPlan(row.id, origin).catch(() => ({ started: [] as string[] }));
      if (result.started.length) handedOff.push({ plan: row.id, steps: result.started });
    }
    const children = await loadPlanChildren(row.id, plan!).catch(() => new Map());
    startedByPlan.set(row.id, new Set(children.keys()));
  }
  const humanSteps = openHumanSteps(plans.map(({ row, plan }) => ({ task_id: row.id, title: row.title, steps: plan!.steps })), startedByPlan);

  // 2. Board and meetings, read once for every person.
  const windowStart = new Date(now - 12 * 3_600_000).toISOString();
  const windowEnd = new Date(now + 48 * 3_600_000).toISOString();
  const [projects, posts, aiTasks, meetings, people] = await Promise.all([
    admin.from("division_tasks").select(PM_PROJECT_SELECT).or(PROJECTS_TOOL_VISIBILITY_FILTER).neq("status", "approved").limit(ROW_LIMIT),
    admin.from("tasks").select(PM_POST_SELECT).neq("status", "posted").limit(ROW_LIMIT),
    admin.from("ai_tasks").select(AI_SELECT).in("status", ["queued", "running", "waiting_for_input", "waiting_for_approval", "completed"])
      .gte("updated_at", since).order("updated_at", { ascending: false }).limit(ROW_LIMIT),
    admin.from("pm_meetings").select(PM_MEETING_SELECT).eq("status", "scheduled").gte("starts_at", windowStart).lte("starts_at", windowEnd).order("starts_at"),
    admin.from("profiles").select("team_username, full_name, role, slack_user_id").in("role", ["owner", "staff"]),
  ]);
  if (projects.error || posts.error || aiTasks.error || meetings.error || people.error) return aiError("Could not read the project board.", 500);
  const projectRows = (projects.data ?? []) as unknown as PmProjectRecord[];
  const postRows = (posts.data ?? []) as unknown as PmPostRecord[];
  const aiRows = aiTasks.data ?? [];
  const meetingRows = (meetings.data ?? []) as PmMeetingRecord[];
  const profiles = people.data ?? [];
  const profileFor = (name: string) => {
    const matches = personMatcher(name);
    return profiles.find((profile) => matches(profile.team_username) || matches(profile.full_name)) ?? null;
  };

  const messages: Message[] = [];
  const adminCopies: string[] = [];

  // 3. Morning lists, once per person per day, from the configured time.
  if (lists.time && clock >= lists.time) {
    for (const person of lists.people ?? []) {
      const profile = profileFor(person);
      const day = buildPersonDay({ person, isOwner: profile?.role === "owner", today, timeZone, projects: projectRows, posts: postRows,
        aiTasks: aiRows.filter((task) => task.status !== "completed"), meetings: meetingRows, humanSteps });
      if (!dryRun) {
        const { data: claimed } = await admin.from("pm_daily_lists")
          .upsert({ person, list_date: today, fingerprint: day.fingerprint, item_count: day.items.length }, { onConflict: "person,list_date", ignoreDuplicates: true })
          .select("person");
        if (!claimed?.length) continue;
      }
      const text = pmPersonDaySlackMessage({ name: profile?.full_name ?? person, date: today, url: `${origin}/team-hub/ai-office`,
        items: day.items, more: day.more, meetings_tomorrow: day.meetings_tomorrow });
      if (profile?.slack_user_id) messages.push({ slack_user_id: profile.slack_user_id, text, kind: "daily_list", person });
      else adminCopies.push(text);
    }
  }

  // 4. Meeting prep, about an hour before each meeting.
  for (const meeting of meetingRows.filter((row) => meetingNeedsHourReminder(row, now))) {
    if (!dryRun) {
      const { data: claimed } = await admin.from("pm_meetings").update({ hour_reminder_sent_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() })
        .eq("id", meeting.id).is("hour_reminder_sent_at", null).select("id");
      if (!claimed?.length) continue;
    }
    const project = meeting.project_id ? projectRows.find((row) => row.id === meeting.project_id) ?? null : null;
    const prep = meetingPrep({ meeting, timeZone, today, project, posts: postRows, aiTasks: aiRows });
    const text = pmMeetingPrepSlackMessage({ ...prep, url: `${origin}/team-hub/ai-office` });
    const attendees = (meeting.attendees ?? []).length ? meeting.attendees ?? [] : lists.people ?? [];
    const recipients = [...new Map(attendees.map((name) => profileFor(name)).filter((profile) => profile?.slack_user_id)
      .map((profile) => [profile!.slack_user_id as string, profile!])).values()];
    if (!recipients.length) adminCopies.push(text);
    for (const profile of recipients) messages.push({ slack_user_id: profile.slack_user_id as string, text, kind: "meeting_prep", person: profile.team_username ?? profile.full_name });
  }

  // Anyone without a Slack user id gets their copy in the admin channel instead.
  if (!dryRun) for (const text of adminCopies) await sendSlackMessage("admin", text).catch(() => undefined);
  // The AI Office shows the PM on duty while this tick keeps running.
  if (!dryRun) {
    await admin.from("ai_agent_configs").update({ schedule_config: { ...(config.schedule_config ?? {}), last_tick: {
      at: new Date(now).toISOString(), daily_lists: messages.filter((m) => m.kind === "daily_list").length,
      meeting_preps: messages.filter((m) => m.kind === "meeting_prep").length, handed_off: handedOff.reduce((sum, entry) => sum + entry.steps.length, 0),
    } } }).eq("agent_key", "pm");
  }
  return Response.json({ schema_version: 1, tool: "pm_tick", time_zone: timeZone, today, clock, dry_run: dryRun,
    handed_off: handedOff, messages, admin_copies: adminCopies.length });
}
