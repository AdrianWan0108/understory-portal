function escapeSlack(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\s+/g, " ").trim();
}

export function aiSlackNotification(input: { client: string; title: string; agent: string; status: string; requester: string; date: string; summary: string; url: string }) {
  return [
    `*${escapeSlack(input.client)}* · ${escapeSlack(input.title)}`,
    `${escapeSlack(input.agent)} · ${escapeSlack(input.status)} · Requested by ${escapeSlack(input.requester)}`,
    `Date: ${escapeSlack(input.date)}`,
    escapeSlack(input.summary).slice(0, 400),
    `<${input.url}|Open exact portal task>`,
  ].join("\n");
}

type BriefItem = { title: string; due_date: string | null; owner: string | null };
const briefLine = (item: BriefItem) => `• ${escapeSlack(item.title)}${item.due_date ? ` · ${item.due_date.slice(5).replace("-", "/")}` : ""}${item.owner ? ` · ${escapeSlack(item.owner)}` : ""}`;

// Daily Event Planner post. Only sections with something in them are shown.
export function eventBriefSlackMessage(input: {
  plan_title: string; days_to_start: number; headline: string; progress: { done: number; total: number; percent: number };
  blockers: BriefItem[]; overdue: BriefItem[]; due_soon: BriefItem[]; your_todos: BriefItem[]; suggestions: string[]; url: string;
}) {
  const countdown = input.days_to_start > 0 ? `${input.days_to_start} days to go` : input.days_to_start === 0 ? "Starts today" : "Event under way or done";
  const section = (title: string, items: BriefItem[]) => items.length ? [`*${title}*`, ...items.slice(0, 8).map(briefLine)] : [];
  return [
    `:spiral_calendar_pad: *${escapeSlack(input.plan_title)}* · ${countdown} · ${input.progress.done}/${input.progress.total} done (${input.progress.percent}%)`,
    escapeSlack(input.headline),
    ...section(":red_circle: Blockers", input.blockers),
    ...section(":warning: Overdue", input.overdue),
    ...section(":alarm_clock: Due in the next 3 days", input.due_soon),
    ...section(":bust_in_silhouette: Your to-dos", input.your_todos),
    ...(input.suggestions.length ? ["*Suggestions*", ...input.suggestions.slice(0, 5).map((text) => `• ${escapeSlack(text)}`)] : []),
    `<${input.url}|Open the event board>`,
  ].join("\n");
}

type PmItem = { title: string; due_date: string | null; owners: string[]; days_late: number | null; reason: string };
const pmLine = (item: PmItem) => `• ${escapeSlack(item.title)}${item.due_date ? ` · ${item.due_date.slice(5).replace("-", "/")}` : ""}`
  + `${item.days_late ? ` · 遲咗 ${item.days_late} 日` : ""}${item.owners.length ? ` · ${escapeSlack(item.owners.join(", "))}` : ""}`;

// Daily Project Manager brief. Only sections with something in them are shown.
export function pmBriefSlackMessage(input: {
  as_of: string; headline: string; counts: { overdue: number; due_soon: number; needs_action: number; ai_stuck: number; open_projects: number; open_posts: number };
  overdue: PmItem[]; due_soon: PmItem[]; needs_action: PmItem[]; ai_stuck: PmItem[];
  chase: Array<{ owner: string; message: string }>; suggestions: string[]; unchanged_since_last: boolean; url: string;
}) {
  const section = (title: string, items: PmItem[]) => items.length ? [`*${title}*`, ...items.slice(0, 8).map(pmLine), ...(items.length > 8 ? [`…仲有 ${items.length - 8} 項`] : [])] : [];
  return [
    `:clipboard: *PM 每日 brief · ${input.as_of}* · ${input.counts.open_projects} 個 project、${input.counts.open_posts} 個 post 進行中`,
    escapeSlack(input.headline),
    ...(input.unchanged_since_last ? ["_同上次一樣，冇新變化。_"] : []),
    ...section(":red_circle: 過咗期", input.overdue),
    ...section(":alarm_clock: 3 日內到期", input.due_soon),
    ...section(":raised_hand: 要人決定 / 跟進", input.needs_action),
    ...section(":robot_face: AI 卡住咗", input.ai_stuck),
    ...(input.chase.length ? ["*今日要追*", ...input.chase.slice(0, 8).map((row) => `• *${escapeSlack(row.owner)}*：${escapeSlack(row.message)}`)] : []),
    ...(input.suggestions.length ? ["*建議*", ...input.suggestions.slice(0, 5).map((text) => `• ${escapeSlack(text)}`)] : []),
    `<${input.url}|喺 portal 打開>`,
  ].join("\n");
}

const PM_ROLE_LABELS: Record<string, string> = {
  video_editor: "Video Editor", designer: "Designer", copywriter: "Copywriter", media_buyer: "Media Buyer",
  strategist: "Strategist", ops_finance: "Ops & Finance", human: "人手",
};

// Posted once when the Project Manager has split an instruction into steps.
export function pmPlanSlackMessage(input: {
  title: string; summary: string; deadline: string | null;
  steps: Array<{ step_id: string; title: string; role: string; owner: string | null; due_date: string | null; depends_on: string[]; status: string }>;
  questions: string[]; url: string;
}) {
  const statusIcon: Record<string, string> = { dispatched: ":arrow_forward:", queued: ":hourglass_flowing_sand:", manual: ":bust_in_silhouette:", skipped: ":heavy_minus_sign:" };
  return [
    `:clipboard: *PM 安排好：${escapeSlack(input.title)}*${input.deadline ? ` · 死線 ${input.deadline}` : ""}`,
    escapeSlack(input.summary).slice(0, 600),
    ...input.steps.map((step) => `${statusIcon[step.status] ?? "•"} ${step.step_id} ${escapeSlack(step.title)} · ${PM_ROLE_LABELS[step.role] ?? step.role}`
      + `${step.owner ? ` (${escapeSlack(step.owner)})` : ""}${step.due_date ? ` · ${step.due_date.slice(5).replace("-", "/")}` : ""}`
      + `${step.depends_on.length ? ` · 等 ${step.depends_on.join(", ")}` : ""}`),
    ...(input.questions.length ? ["*要你答*", ...input.questions.slice(0, 5).map((text) => `• ${escapeSlack(text)}`)] : []),
    `<${input.url}|喺 portal 打開>`,
  ].join("\n");
}
