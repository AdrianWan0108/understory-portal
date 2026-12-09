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
  events?: PmEventSlackInput[];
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
    ...(input.events?.length ? ["*活動*", ...pmEventsSlackLines(input.events)] : []),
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

type PmEventLine = { title: string; due_date: string | null; owner: string | null; blocker?: string | null; waiting_on?: string | null };
export type PmEventSlackInput = {
  title: string; days_to_start: number; stage: "before" | "live" | "after"; progress: { done: number; total: number; percent: number };
  blocked: PmEventLine[]; waiting: PmEventLine[]; overdue: PmEventLine[]; due_soon: PmEventLine[];
};

// Event plans inside the PM's daily brief (this replaced the Event Planner's
// own daily post). Deterministic: built from the event board, not the model.
export function pmEventsSlackLines(events: PmEventSlackInput[]) {
  return events.flatMap((event) => {
    const countdown = event.stage === "live" ? "進行中" : event.days_to_start > 0 ? `仲有 ${event.days_to_start} 日` : event.days_to_start === 0 ? "今日開始" : "已經完咗";
    const section = (title: string, items: PmEventLine[]) => items.length
      ? [`  _${title}_`, ...items.slice(0, 6).map((item) => `  ${briefLine(item)}${item.blocker ? ` · 卡住：${escapeSlack(item.blocker)}` : ""}${item.waiting_on ? ` · 等緊：${escapeSlack(item.waiting_on)}` : ""}`),
        ...(items.length > 6 ? [`  …仲有 ${items.length - 6} 項`] : [])]
      : [];
    return [
      `:spiral_calendar_pad: *${escapeSlack(event.title)}* · ${countdown} · 完成 ${event.progress.done}/${event.progress.total}（${event.progress.percent}%）`,
      ...section("卡住", event.blocked), ...section("過咗期", event.overdue), ...section("3 日內到期", event.due_soon), ...section("等緊人", event.waiting),
    ];
  });
}

// Posted to an event's own channel (e.g. MVP) with the same morning brief.
export function pmEventChannelSlackMessage(input: { as_of: string; event: PmEventSlackInput; url: string }) {
  return [`:clipboard: *活動每日更新 · ${input.as_of}*`, ...pmEventsSlackLines([input.event]), `<${input.url}|打開活動 board>`].join("\n");
}

const AGENT_LABELS: Record<string, string> = {
  video_editor: "Video Editor", designer: "Designer", content: "Copywriter", media_buyer: "Media Buyer",
  strategist: "Strategist", ops_finance: "Ops & Finance", pm: "PM",
};
const shortDate = (date: string | null) => (date ? date.slice(5).replace("-", "/") : "");

// One person's morning list, sent as a Slack DM. Built from the board only.
export function pmPersonDaySlackMessage(input: {
  name: string; date: string; url: string;
  items: Array<{ kind: string; title: string; when: string | null; days_late: number | null; reason: string }>;
  more: number; meetings_tomorrow: Array<{ title: string; time: string }>;
}) {
  const icon: Record<string, string> = { meeting: ":calendar:", overdue: ":red_circle:", human_step: ":bust_in_silhouette:", approval: ":raised_hand:",
    due_soon: ":alarm_clock:", needs_action: ":pushpin:" };
  const lines = input.items.map((item, index) => {
    const when = item.kind === "meeting" ? ` · ${item.when}` : item.when ? ` · ${shortDate(item.when)}` : "";
    const late = item.days_late ? ` · 遲咗 ${item.days_late} 日` : "";
    return `${index + 1}. ${icon[item.kind] ?? "•"} ${escapeSlack(item.title)}${when}${late} · _${escapeSlack(item.reason)}_`;
  });
  return [
    `:sunrise: *${escapeSlack(input.name)}，今日 ${input.date.slice(5).replace("-", "/")} 要做*（按緊急排好）`,
    ...(lines.length ? lines : ["今日冇嘢過期、冇會議，手上嘢都喺時間表內。"]),
    ...(input.more > 0 ? [`…仲有 ${input.more} 項，喺 portal 睇晒`] : []),
    ...(input.meetings_tomorrow.length ? ["*聽日會議*", ...input.meetings_tomorrow.map((meeting) => `• ${meeting.time} ${escapeSlack(meeting.title)}`)] : []),
    `<${input.url}|喺 portal 打開>`,
  ].join("\n");
}

// Sent about an hour before a meeting: what to bring, from the board only.
export function pmMeetingPrepSlackMessage(input: {
  meeting: { title: string; time: string; location: string | null; agenda: string | null; attendees: string[] };
  project: { title: string; status: string; due_date: string | null } | null;
  open_work: Array<{ title: string; reason: string; when: string | null }>;
  ai_results: Array<{ title: string; agent: string; summary: string | null }>;
  ai_pending: Array<{ title: string; agent: string; status: string }>;
  url: string;
}) {
  const { meeting } = input;
  return [
    `:calendar: *${meeting.time} 開會：${escapeSlack(meeting.title)}*${meeting.location ? ` · ${escapeSlack(meeting.location)}` : ""}`,
    ...(meeting.attendees.length ? [`參加：${escapeSlack(meeting.attendees.join("、"))}`] : []),
    ...(meeting.agenda ? [`*議程*`, escapeSlack(meeting.agenda).slice(0, 800)] : []),
    ...(input.project ? [`*Project*：${escapeSlack(input.project.title)} · ${escapeSlack(input.project.status)}${input.project.due_date ? ` · 死線 ${shortDate(input.project.due_date)}` : ""}`] : []),
    ...(input.open_work.length ? ["*未搞掂*", ...input.open_work.map((row) => `• ${escapeSlack(row.title)}${row.when ? ` · ${shortDate(row.when)}` : ""} · ${escapeSlack(row.reason)}`)] : []),
    ...(input.ai_results.length ? ["*AI 已經交咗*", ...input.ai_results.map((row) => `• ${AGENT_LABELS[row.agent] ?? row.agent}：${escapeSlack(row.title)}${row.summary ? ` · ${escapeSlack(row.summary).slice(0, 200)}` : ""}`)] : []),
    ...(input.ai_pending.length ? ["*AI 仲做緊*", ...input.ai_pending.map((row) => `• ${AGENT_LABELS[row.agent] ?? row.agent}：${escapeSlack(row.title)}`)] : []),
    `<${input.url}|喺 portal 打開>`,
  ].join("\n");
}

// Confirmation when the Project Manager saves a meeting from a Slack message.
export function pmMeetingSavedSlackMessage(input: { title: string; when: string; attendees: string[]; url: string }) {
  return [
    `:calendar: *PM 記低咗會議：${escapeSlack(input.title)}* · ${escapeSlack(input.when)}`,
    ...(input.attendees.length ? [`參加：${escapeSlack(input.attendees.join("、"))}`] : []),
    "開會前大約一個鐘，PM 會私訊參加嘅人準備資料。時間或者人唔啱，喺 Slack 再講一次就會更新。",
    `<${input.url}|喺 portal 打開>`,
  ].join("\n");
}
