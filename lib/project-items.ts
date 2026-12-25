import {
  DIVISIONS,
  isDivisionTaskStatus,
  specializedDivisionHref,
  type Division,
  type DivisionTaskStatus,
  type DivisionTaskTemplate,
} from "@/lib/division-tasks";
import { supabase } from "@/lib/supabase";
import { teamNameForUsername } from "@/lib/team-assignments";
import { isWorkspaceClientSlug } from "@/lib/workspace-clients";

/*
 * One model for every work item shown in Projects: social posts (`tasks`),
 * division task items (`division_task_items`) and website tasks
 * (`website_tasks`). Cards, the list view, the timeline and the dashboard all
 * read status, progress and lateness from here so they can never disagree.
 */

export type ItemStatus =
  | DivisionTaskStatus
  | "internal-approved"
  | "external-approved"
  | "scheduled"
  | "changes-requested"
  | "posted";

export type ItemSource = "tasks" | "division_task_items" | "website_tasks";

export type TeamMember = {
  team_username: string;
  full_name: string;
  avatar_url: string | null;
};

export type WorkItem = {
  id: string;
  groupId: string;
  title: string;
  status: ItemStatus;
  href: string;
  startDate: string | null;
  dueDate: string | null;
  assignees: TeamMember[];
  source: ItemSource;
  /** null when in the backlog, or before the sprints migration is applied. */
  sprintId: string | null;
  /** Free-text notes; undefined for sources without a description (social posts). */
  description?: string | null;
  /** Website tasks only: the website workspace column (see WEBSITE_COLUMNS). */
  websiteColumn?: string;
};

export type ItemGroup = {
  /** The parent division task id, or a synthetic id for client-wide groups. */
  taskId: string;
  taskTitle: string;
  href: string;
  items: WorkItem[];
};

export const SOCIAL_ITEM_STATUSES: ItemStatus[] = [
  "planning",
  "production",
  "review",
  "changes-requested",
  "internal-approved",
  "external-approved",
  "scheduled",
  "posted",
];

export const DIVISION_ITEM_STATUSES: ItemStatus[] = [
  "planning",
  "production",
  "review",
  "approved",
];

export function itemStatusesFor(division: Division) {
  return division === "social-media"
    ? SOCIAL_ITEM_STATUSES
    : DIVISION_ITEM_STATUSES;
}

/**
 * `tone` names a CSS custom property family in globals.css
 * (`--status-<tone>` / `--status-<tone>-soft` / `--status-<tone>-ink`).
 */
export const ITEM_STATUS_META: Record<
  ItemStatus,
  { label: string; tone: string; done: boolean; stage: number }
> = {
  planning: { label: "Not started", tone: "idle", done: false, stage: 0 },
  production: { label: "In progress", tone: "active", done: false, stage: 1 },
  review: { label: "Awaiting approval", tone: "review", done: false, stage: 2 },
  "changes-requested": {
    label: "Changes requested",
    tone: "changes",
    done: false,
    stage: 1,
  },
  "internal-approved": {
    label: "Internal approved",
    tone: "internal",
    done: false,
    stage: 3,
  },
  "external-approved": {
    label: "Client approved",
    tone: "approved",
    done: false,
    stage: 4,
  },
  approved: { label: "Approved", tone: "done", done: true, stage: 5 },
  scheduled: { label: "Scheduled", tone: "scheduled", done: true, stage: 5 },
  posted: { label: "Posted", tone: "done", done: true, stage: 6 },
};

export function isItemDone(status: ItemStatus) {
  return ITEM_STATUS_META[status].done;
}

/* ---------- dates ---------- */

export function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayKey() {
  return dateKey(new Date());
}

export function parseDateKey(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

export function addDays(value: string, days: number) {
  const date = parseDateKey(value);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

export function daysBetween(from: string, to: string) {
  return Math.round(
    (parseDateKey(to).getTime() - parseDateKey(from).getTime()) / 86_400_000,
  );
}

export function isOverdue(item: Pick<WorkItem, "dueDate" | "status">, today = todayKey()) {
  return Boolean(item.dueDate && item.dueDate < today && !isItemDone(item.status));
}

export function isDueThisWeek(
  item: Pick<WorkItem, "dueDate" | "status">,
  today = todayKey(),
) {
  return Boolean(
    item.dueDate &&
      !isItemDone(item.status) &&
      item.dueDate >= today &&
      item.dueDate <= addDays(today, 6),
  );
}

/** "Today", "Tomorrow", "3 days late", "Dec 24" — short, scannable due text. */
export function relativeDueLabel(value: string, today = todayKey()) {
  const diff = daysBetween(today, value);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "1 day late";
  if (diff < 0) return `${-diff} days late`;
  if (diff < 7) {
    return new Intl.DateTimeFormat("en-CA", { weekday: "short" }).format(
      parseDateKey(value),
    );
  }
  return formatShortDate(value);
}

/** Due text for an item: finished work shows its date, never "late". */
export function itemDueLabel(
  item: Pick<WorkItem, "dueDate" | "status">,
  today = todayKey(),
) {
  if (!item.dueDate) return null;
  return isItemDone(item.status)
    ? formatShortDate(item.dueDate)
    : relativeDueLabel(item.dueDate, today);
}

export function formatShortDate(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "short",
    day: "numeric",
  }).format(parseDateKey(value));
}

/* ---------- summaries ---------- */

export type GroupHealth =
  | "empty"
  | "not-started"
  | "in-progress"
  | "review"
  | "changes"
  | "done";

export const GROUP_HEALTH_META: Record<
  GroupHealth,
  { label: string; tone: string }
> = {
  empty: { label: "No items yet", tone: "idle" },
  "not-started": { label: "Not started", tone: "idle" },
  "in-progress": { label: "In progress", tone: "active" },
  review: { label: "Awaiting approval", tone: "review" },
  changes: { label: "Needs changes", tone: "changes" },
  done: { label: "Done", tone: "done" },
};

export type ItemSummary = {
  total: number;
  done: number;
  overdue: number;
  dueThisWeek: number;
  unscheduled: number;
  unassigned: number;
  counts: Partial<Record<ItemStatus, number>>;
  nextDue: WorkItem | null;
  health: GroupHealth;
};

export function summarizeItems(items: WorkItem[], today = todayKey()): ItemSummary {
  const counts: Partial<Record<ItemStatus, number>> = {};
  let done = 0;
  let overdue = 0;
  let dueThisWeek = 0;
  let unscheduled = 0;
  let unassigned = 0;
  let nextDue: WorkItem | null = null;

  for (const item of items) {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    const itemDone = isItemDone(item.status);
    if (itemDone) done += 1;
    if (isOverdue(item, today)) overdue += 1;
    if (isDueThisWeek(item, today)) dueThisWeek += 1;
    if (!item.dueDate && !itemDone) unscheduled += 1;
    if (!item.assignees.length && !itemDone) unassigned += 1;
    if (
      !itemDone &&
      item.dueDate &&
      (!nextDue || item.dueDate < (nextDue.dueDate ?? ""))
    ) {
      nextDue = item;
    }
  }

  let health: GroupHealth = "empty";
  if (items.length) {
    if (done === items.length) health = "done";
    else if (counts["changes-requested"]) health = "changes";
    else if (counts.review) health = "review";
    else if (
      items.some(
        (item) => item.status !== "planning" && !isItemDone(item.status),
      ) ||
      done > 0
    ) {
      health = "in-progress";
    } else health = "not-started";
  }

  return {
    total: items.length,
    done,
    overdue,
    dueThisWeek,
    unscheduled,
    unassigned,
    counts,
    nextDue,
    health,
  };
}

/* ---------- status mapping from each source table ---------- */

type ReviewDecision = { status?: unknown };

const clientReviewerKeys: Partial<Record<string, string[]>> = {
  mvp: ["MVP_Gary", "MVP_Dorothy"],
  boardwalk: ["Boardwalk_Sarah"],
};

const internalReviewerKeys = ["Understory_Karen"];

function reviewStatuses(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.values(value as Record<string, ReviewDecision>).flatMap(
    (decision) =>
      decision?.status === "approved" || decision?.status === "changes"
        ? [decision.status]
        : [],
  );
}

function allReviewsApproved(value: unknown) {
  const statuses = reviewStatuses(value);
  return statuses.length > 0 && statuses.every((status) => status === "approved");
}

function requiredReviewsApproved(value: unknown, reviewerKeys: string[]) {
  if (!reviewerKeys.length) return allReviewsApproved(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const reviews = value as Record<string, ReviewDecision>;
  return reviewerKeys.every((key) => reviews[key]?.status === "approved");
}

function hasChangesRequested(value: unknown) {
  return reviewStatuses(value).includes("changes");
}

export function socialItemStatus(
  post: {
    status: string;
    production_status: string;
    publishing_status: string;
    internal_approvals: unknown;
    client_approvals: unknown;
    sent_to_client_at: string | null;
    posted_at: string | null;
  },
  clientSlug: string,
): ItemStatus {
  if (post.publishing_status === "posted" || post.posted_at) return "posted";
  if (post.publishing_status === "scheduled") return "scheduled";
  if (post.production_status === "not_started") return "planning";
  if (post.production_status === "in_progress") return "production";
  if (post.production_status === "ready_for_review") return "review";
  if (post.production_status === "changes_required") return "changes-requested";
  if (
    post.status === "needs_revision" ||
    hasChangesRequested(post.internal_approvals) ||
    hasChangesRequested(post.client_approvals)
  ) {
    return "changes-requested";
  }
  if (
    post.status === "external_approved" ||
    requiredReviewsApproved(
      post.client_approvals,
      clientReviewerKeys[clientSlug] ?? [],
    )
  ) {
    return "external-approved";
  }
  if (
    requiredReviewsApproved(post.internal_approvals, internalReviewerKeys) ||
    post.status === "internal_approved" ||
    post.status === "approved" ||
    post.status === "done"
  ) {
    return "internal-approved";
  }
  if (
    post.sent_to_client_at ||
    post.status === "for_review" ||
    post.status === "review" ||
    post.status === "in_review"
  ) {
    return "review";
  }
  return "planning";
}

function socialProductionDatabaseStatus(status: ItemStatus) {
  if (status === "production") return "in_progress";
  if (status === "review") return "ready_for_review";
  if (status === "changes-requested") return "changes_required";
  if (
    status === "approved" ||
    status === "internal-approved" ||
    status === "external-approved"
  ) {
    return "complete";
  }
  return "not_started";
}

function socialDatabaseStatus(status: ItemStatus) {
  const statuses: Record<ItemStatus, string> = {
    planning: "not_started",
    production: "in_progress",
    review: "for_review",
    approved: "internal_approved",
    "internal-approved": "internal_approved",
    "external-approved": "external_approved",
    scheduled: "scheduled",
    "changes-requested": "changes_requested",
    posted: "posted",
  };
  return statuses[status];
}

export function websiteItemStatus(value: string): DivisionTaskStatus {
  if (value === "done") return "approved";
  if (value === "qa_testing" || value === "review") return "review";
  if (value === "in_progress") return "production";
  return "planning";
}

/* ---------- links ---------- */

export function socialCalendarHref(taskId: string) {
  const encodedId = encodeURIComponent(taskId);
  return `/team-hub/projects/${encodedId}/calendar?calendar=${encodedId}`;
}

export function divisionTaskHref(
  taskId: string,
  division: Division,
  clientSlug: string,
) {
  if (division === "website" && isWorkspaceClientSlug(clientSlug)) {
    return `/team-hub/projects/website?client=${clientSlug}&task=${encodeURIComponent(taskId)}`;
  }
  return `/team-hub/projects/${encodeURIComponent(taskId)}`;
}

/* ---------- people ---------- */

export function resolveAssignees(
  usernames: string[] | null,
  assignedTo: string | null,
  profiles: Map<string, TeamMember>,
) {
  const resolved = (usernames ?? []).map(
    (username): TeamMember =>
      profiles.get(username) ?? {
        team_username: username,
        full_name: teamNameForUsername(username) ?? username,
        avatar_url: null,
      },
  );
  if (resolved.length || !assignedTo) return resolved;

  const matchingProfile = Array.from(profiles.values()).find(
    (profile) =>
      profile.full_name.trim().toLocaleLowerCase() ===
      assignedTo.trim().toLocaleLowerCase(),
  );
  return [
    matchingProfile ?? {
      team_username: assignedTo,
      full_name: assignedTo,
      avatar_url: null,
    },
  ];
}

export async function loadTeamProfiles() {
  const { data, error } = await supabase
    .from("team_profile_directory")
    .select("team_username, full_name, avatar_url");
  if (error) throw new Error(error.message);
  return new Map<string, TeamMember>(
    ((data ?? []) as TeamMember[]).map((member) => [member.team_username, member]),
  );
}

/* ---------- loading ---------- */

type SocialPostRow = {
  id: string;
  division_task_id: string | null;
  title: string;
  status: string;
  production_status: string;
  publishing_status: string;
  start_date: string | null;
  due_date: string | null;
  internal_approvals: unknown;
  client_approvals: unknown;
  sent_to_client_at: string | null;
  posted_at: string | null;
  assigned_to: string | null;
  assignee_usernames: string[] | null;
  sprint_id?: string | null;
};

type WebsiteTaskRow = {
  id: string;
  title: string;
  description: string | null;
  column_status: string;
  assigned_to: string | null;
  assignee_usernames: string[] | null;
  sprint_id?: string | null;
};

type DivisionItemRow = {
  id: string;
  division_task_id: string;
  title: string;
  status: string;
  start_date: string | null;
  due_date: string | null;
  assignee_usernames: string[] | null;
  description: string | null;
  sprint_id?: string | null;
};

/** Posted social posts stay visible this long so progress includes them. */
const POSTED_LOOKBACK_DAYS = 30;

export async function loadDivisionItems({
  clientId,
  clientSlug,
  division,
  profiles,
  withSprints = false,
}: {
  clientId: string;
  clientSlug: string;
  division: Division;
  profiles: Map<string, TeamMember>;
  /** Only once loadSprints reports the sprint columns exist. */
  withSprints?: boolean;
}): Promise<ItemGroup[]> {
  // Widened to string: the Supabase typed-select parser cannot read a
  // template-built column list, and rows are read defensively below.
  const sprintColumn: string = withSprints ? ", sprint_id" : "";
  const sprintOf = (row: { sprint_id?: string | null }) =>
    withSprints ? (row.sprint_id ?? null) : null;
  if (division === "social-media") {
    const postedSince = new Date(
      Date.now() - POSTED_LOOKBACK_DAYS * 86_400_000,
    ).toISOString();
    const [calendarsResult, postsResult] = await Promise.all([
      supabase
        .from("division_tasks")
        .select("id, title")
        .eq("client_id", clientId)
        .eq("division", "social-media")
        .eq("template_type", "content_calendar")
        .order("created_at", { ascending: true }),
      supabase
        .from("tasks")
        .select<string, SocialPostRow>(
          `id, division_task_id, title, status, production_status, publishing_status, start_date, due_date, internal_approvals, client_approvals, sent_to_client_at, posted_at, assigned_to, assignee_usernames, created_at${sprintColumn}`,
        )
        .eq("client_id", clientId)
        .or(`posted_at.is.null,posted_at.gte.${postedSince}`)
        .order("created_at", { ascending: true })
        .limit(1000),
    ]);
    if (calendarsResult.error) throw new Error(calendarsResult.error.message);
    if (postsResult.error) throw new Error(postsResult.error.message);

    const calendars = calendarsResult.data ?? [];
    const groups = new Map<string, ItemGroup>(
      calendars.map((calendar) => [
        calendar.id,
        {
          taskId: calendar.id,
          taskTitle: "Social Content Calendar",
          href: socialCalendarHref(calendar.id),
          items: [],
        },
      ]),
    );
    const fallbackId = calendars.at(-1)?.id ?? `social-${clientId}`;
    if (!groups.has(fallbackId)) {
      groups.set(fallbackId, {
        taskId: fallbackId,
        taskTitle: "Social posts",
        href: "/team-hub/projects",
        items: [],
      });
    }

    for (const post of postsResult.data ?? []) {
      const group =
        (post.division_task_id && groups.get(post.division_task_id)) ||
        groups.get(fallbackId)!;
      group.items.push({
        id: post.id,
        groupId: group.taskId,
        title: post.title,
        status: socialItemStatus(post, clientSlug),
        href: group.href,
        startDate: post.start_date,
        dueDate: post.due_date,
        assignees: resolveAssignees(
          post.assignee_usernames,
          post.assigned_to,
          profiles,
        ),
        source: "tasks",
        sprintId: sprintOf(post),
      });
    }
    return Array.from(groups.values()).filter(
      (group) => group.items.length || calendars.some((c) => c.id === group.taskId),
    );
  }

  if (division === "website") {
    const { data, error } = await supabase
      .from("website_tasks")
      .select<string, WebsiteTaskRow>(
        `id, title, description, column_status, assigned_to, assignee_usernames, created_at${sprintColumn}`,
      )
      .eq("client_id", clientId)
      .order("created_at", { ascending: true })
      .limit(1000);
    if (error) throw new Error(error.message);

    const href = `/team-hub/projects/website?client=${clientSlug}`;
    const groupId = `website-${clientId}`;
    const items: WorkItem[] = (data ?? []).map((item) => ({
      id: item.id,
      groupId,
      title: item.title,
      status: websiteItemStatus(item.column_status),
      href: `${href}&task=${encodeURIComponent(item.id)}`,
      startDate: null,
      dueDate: null,
      assignees: resolveAssignees(item.assignee_usernames, item.assigned_to, profiles),
      source: "website_tasks",
      sprintId: sprintOf(item),
      description: item.description,
      websiteColumn: item.column_status,
    }));
    return items.length
      ? [{ taskId: groupId, taskTitle: "Website tasks", href, items }]
      : [];
  }

  const tasksResult = await supabase
    .from("division_tasks")
    .select("id, title, division")
    .eq("client_id", clientId)
    .eq("division", division)
    .neq("template_type", "internal_approval")
    .order("created_at", { ascending: true })
    .limit(500);
  if (tasksResult.error) throw new Error(tasksResult.error.message);

  const parentTasks = (tasksResult.data ?? []).filter((row) =>
    DIVISIONS.includes(row.division as Division),
  );
  if (!parentTasks.length) return [];

  const itemsResult = await supabase
    .from("division_task_items")
    .select<string, DivisionItemRow>(
      `id, division_task_id, title, description, status, start_date, due_date, assignee_usernames, created_at${sprintColumn}`,
    )
    .in(
      "division_task_id",
      parentTasks.map((task) => task.id),
    )
    .order("created_at", { ascending: true })
    .limit(1000);
  if (itemsResult.error) throw new Error(itemsResult.error.message);

  const groups = new Map<string, ItemGroup>(
    parentTasks.map((task) => [
      task.id,
      {
        taskId: task.id,
        taskTitle: task.title,
        href: divisionTaskHref(task.id, division, clientSlug),
        items: [],
      },
    ]),
  );
  for (const row of itemsResult.data ?? []) {
    if (!isDivisionTaskStatus(row.status)) continue;
    const group = groups.get(row.division_task_id);
    if (!group) continue;
    group.items.push({
      id: row.id,
      groupId: group.taskId,
      title: row.title,
      status: row.status,
      href: group.href,
      startDate: row.start_date,
      dueDate: row.due_date,
      assignees: resolveAssignees(row.assignee_usernames, null, profiles),
      source: "division_task_items",
      sprintId: sprintOf(row),
      description: row.description,
    });
  }
  return Array.from(groups.values());
}

/**
 * Per-division totals for the division tabs: how many tasks, and how many
 * open items are past their due date.
 */
export async function loadDivisionCounts(clientId: string, today = todayKey()) {
  const counts = Object.fromEntries(
    DIVISIONS.map((division) => [division, { tasks: 0, overdue: 0 }]),
  ) as Record<Division, { tasks: number; overdue: number }>;

  const [tasksResult, socialResult] = await Promise.all([
    supabase
      .from("division_tasks")
      .select("id, division")
      .eq("client_id", clientId)
      .neq("template_type", "internal_approval"),
    supabase
      .from("tasks")
      .select("id, publishing_status")
      .eq("client_id", clientId)
      .is("posted_at", null)
      .lt("due_date", today),
  ]);
  if (tasksResult.error) throw new Error(tasksResult.error.message);

  const divisionByTask = new Map<string, Division>();
  for (const row of tasksResult.data ?? []) {
    if (!DIVISIONS.includes(row.division as Division)) continue;
    counts[row.division as Division].tasks += 1;
    divisionByTask.set(row.id, row.division as Division);
  }

  counts["social-media"].overdue = (socialResult.data ?? []).filter(
    (post) =>
      post.publishing_status !== "scheduled" &&
      post.publishing_status !== "posted",
  ).length;

  if (divisionByTask.size) {
    const itemsResult = await supabase
      .from("division_task_items")
      .select("division_task_id, status")
      .in("division_task_id", Array.from(divisionByTask.keys()))
      .lt("due_date", today)
      .neq("status", "approved");
    for (const row of itemsResult.data ?? []) {
      const division = divisionByTask.get(row.division_task_id);
      if (division) counts[division].overdue += 1;
    }
  }
  return counts;
}

/* ---------- saving ---------- */

export function canScheduleItem(item: Pick<WorkItem, "source">) {
  return item.source !== "website_tasks";
}

/** Statuses a posted social post can go back to, to re-cut it after a trial. */
export const REEDIT_STATUSES: ItemStatus[] = ["production", "changes-requested"];

export function canChangeItemStatus(
  item: Pick<WorkItem, "source" | "status">,
  next?: ItemStatus,
) {
  if (item.source === "website_tasks") return false;
  if (item.source === "tasks") {
    // A posted post can go back for a re-edit (e.g. a trial reel that did
    // not work); nothing else. Scheduling and publishing are confirmed
    // inside the calendar.
    if (item.status === "posted") return !next || REEDIT_STATUSES.includes(next);
    if (item.status === "scheduled") return false;
    if (next === "scheduled" || next === "posted") return false;
  }
  return true;
}

export async function saveItemDates(
  item: Pick<WorkItem, "id" | "source">,
  startDate: string | null,
  dueDate: string | null,
) {
  if (!canScheduleItem(item)) {
    throw new Error("Website tasks are scheduled in the website workspace.");
  }
  const { error } = await supabase
    .from(item.source)
    .update({ start_date: startDate, due_date: dueDate })
    .eq("id", item.id);
  if (error) throw new Error(`Could not save dates: ${error.message}`);
}

export async function saveItemStatus(
  item: Pick<WorkItem, "id" | "source" | "status">,
  status: ItemStatus,
) {
  if (!canChangeItemStatus(item, status)) {
    throw new Error(
      item.source === "tasks"
        ? "Use Social Content Calendar to confirm Meta scheduling and publication."
        : "Change this status in the website workspace.",
    );
  }
  const payload =
    item.source === "tasks"
      ? {
          status: socialDatabaseStatus(status),
          production_status: socialProductionDatabaseStatus(status),
          posted_at: null,
          // Re-editing a posted post takes it out of the published list.
          ...(item.status === "posted" ? { publishing_status: "unscheduled" } : {}),
        }
      : {
          status: status as DivisionTaskStatus,
          completed: status === "approved",
          updated_at: new Date().toISOString(),
        };
  const { error } = await supabase.from(item.source).update(payload).eq("id", item.id);
  if (error) throw new Error(`Could not save status: ${error.message}`);
}

/** Columns of the website workspace board, with the status tone each maps to. */
export const WEBSITE_COLUMNS: Array<{ id: string; label: string; tone: string }> = [
  { id: "needs_content", label: "Needs content", tone: "idle" },
  { id: "ux_design", label: "UX design", tone: "review" },
  { id: "ui_design", label: "UI design", tone: "review" },
  { id: "in_progress", label: "In progress", tone: "active" },
  { id: "qa_testing", label: "QA testing", tone: "internal" },
  { id: "review", label: "Needs review", tone: "changes" },
  { id: "done", label: "Live", tone: "approved" },
];

export async function saveWebsiteColumn(item: Pick<WorkItem, "id" | "source">, column: string) {
  if (item.source !== "website_tasks") throw new Error("Only website tasks have columns.");
  if (!WEBSITE_COLUMNS.some((entry) => entry.id === column)) {
    throw new Error("Unknown website column.");
  }
  const { error } = await supabase
    .from("website_tasks")
    .update({ column_status: column })
    .eq("id", item.id);
  if (error) throw new Error(`Could not save status: ${error.message}`);
}

export type ItemFieldsPatch = {
  title?: string;
  description?: string | null;
  /** Team usernames, in display order. */
  assigneeUsernames?: string[];
};

export async function saveItemFields(
  item: Pick<WorkItem, "id" | "source">,
  patch: ItemFieldsPatch,
) {
  const update: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const title = patch.title.trim();
    if (!title) throw new Error("The title cannot be empty.");
    update.title = title;
  }
  if (patch.description !== undefined) {
    if (item.source === "tasks") throw new Error("Social posts have no description here.");
    update.description = patch.description?.trim() || null;
  }
  if (patch.assigneeUsernames !== undefined) {
    update.assignee_usernames = patch.assigneeUsernames;
    // Older rows also read the single assigned_to column; keep it in step so
    // clearing everyone does not fall back to a stale name.
    if (item.source !== "division_task_items") {
      update.assigned_to = patch.assigneeUsernames[0] ?? null;
    }
  }
  if (item.source === "division_task_items") update.updated_at = new Date().toISOString();
  const { error } = await supabase.from(item.source).update(update).eq("id", item.id);
  if (error) throw new Error(`Could not save: ${error.message}`);
}

/* ---------- comments ---------- */

export type ItemComment = {
  id: string;
  author: string;
  body: string;
  createdAt: string;
};

export const ITEM_COMMENTS_MIGRATION =
  "supabase/migrations/20261223000000_add_project_item_comments.sql";

let itemCommentsMissing = false;

function isMissingTable(error: { code?: string; message?: string }, table: string) {
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    new RegExp(table, "i").test(error.message ?? "")
  );
}

/**
 * Comments on one work item, oldest first. Website tasks share the website
 * workspace's page_comments; other items use project_item_comments, which
 * needs ITEM_COMMENTS_MIGRATION (`available` is false until then).
 */
export async function loadItemComments(
  item: Pick<WorkItem, "id" | "source">,
): Promise<{ available: boolean; comments: ItemComment[] }> {
  if (item.source === "website_tasks") {
    const { data, error } = await supabase
      .from("page_comments")
      .select("id, author, comment, created_at")
      .eq("task_id", item.id)
      .order("created_at", { ascending: true });
    if (error) throw new Error(`Could not load comments: ${error.message}`);
    return {
      available: true,
      comments: (data ?? []).map((row) => ({
        id: row.id as string,
        author: row.author as string,
        body: row.comment as string,
        createdAt: row.created_at as string,
      })),
    };
  }
  if (itemCommentsMissing) return { available: false, comments: [] };
  const { data, error } = await supabase
    .from("project_item_comments")
    .select("id, author, body, created_at")
    .eq("item_source", item.source)
    .eq("item_id", item.id)
    .order("created_at", { ascending: true });
  if (error) {
    if (isMissingTable(error, "project_item_comments")) {
      itemCommentsMissing = true;
      return { available: false, comments: [] };
    }
    throw new Error(`Could not load comments: ${error.message}`);
  }
  return {
    available: true,
    comments: (data ?? []).map((row) => ({
      id: row.id as string,
      author: row.author as string,
      body: row.body as string,
      createdAt: row.created_at as string,
    })),
  };
}

export async function addItemComment(
  item: Pick<WorkItem, "id" | "source">,
  author: string,
  body: string,
): Promise<ItemComment> {
  const text = body.trim();
  if (!text) throw new Error("Write a comment first.");
  if (item.source === "website_tasks") {
    const { data, error } = await supabase
      .from("page_comments")
      .insert({ task_id: item.id, author, comment: text })
      .select("id, author, comment, created_at")
      .single();
    if (error) throw new Error(`Could not post comment: ${error.message}`);
    return {
      id: data.id as string,
      author: data.author as string,
      body: data.comment as string,
      createdAt: data.created_at as string,
    };
  }
  const { data, error } = await supabase
    .from("project_item_comments")
    .insert({ item_source: item.source, item_id: item.id, author, body: text })
    .select("id, author, body, created_at")
    .single();
  if (error) throw new Error(`Could not post comment: ${error.message}`);
  return {
    id: data.id as string,
    author: data.author as string,
    body: data.body as string,
    createdAt: data.created_at as string,
  };
}

/* ---------- sprints ---------- */

export type Sprint = {
  id: string;
  clientId: string;
  name: string;
  goal: string | null;
  startDate: string;
  endDate: string;
};

export type SprintState = "active" | "upcoming" | "past";

export const SPRINTS_MIGRATION =
  "supabase/migrations/20261222000000_add_strategy_division_and_sprints.sql";

export function sprintState(sprint: Sprint, today = todayKey()): SprintState {
  if (today < sprint.startDate) return "upcoming";
  if (today > sprint.endDate) return "past";
  return "active";
}

export function sprintForDate(sprints: Sprint[], value: string) {
  return sprints.find((sprint) => sprint.startDate <= value && value <= sprint.endDate);
}

/** "Dec 15 – 28" or "Dec 29 – Jan 11". */
export function formatSprintRange(sprint: Pick<Sprint, "startDate" | "endDate">) {
  const start = parseDateKey(sprint.startDate);
  const end = parseDateKey(sprint.endDate);
  const sameMonth =
    start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const endLabel = sameMonth
    ? String(end.getDate())
    : formatShortDate(sprint.endDate);
  return `${formatShortDate(sprint.startDate)} – ${endLabel}`;
}

function isMissingSprintSchema(error: { code?: string; message?: string }) {
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "42703" ||
    /project_sprints|sprint_id/i.test(error.message ?? "")
  );
}

/**
 * Sprints for a client, oldest first. `available` is false until the sprints
 * migration has been applied, so callers can hide sprint features instead of
 * failing.
 */
// Once the table is known to be missing, stop asking until the page reloads
// (each attempt is a 404 in the console).
let sprintSchemaMissing = false;

export async function loadSprints(
  clientId: string,
): Promise<{ available: boolean; sprints: Sprint[] }> {
  if (sprintSchemaMissing) return { available: false, sprints: [] };
  const { data, error } = await supabase
    .from("project_sprints")
    .select("id, client_id, name, goal, start_date, end_date")
    .eq("client_id", clientId)
    .order("start_date", { ascending: true });
  if (error) {
    if (isMissingSprintSchema(error)) {
      sprintSchemaMissing = true;
      return { available: false, sprints: [] };
    }
    throw new Error(error.message);
  }
  return {
    available: true,
    sprints: (data ?? []).map((row) => ({
      id: row.id,
      clientId: row.client_id,
      name: row.name,
      goal: row.goal,
      startDate: row.start_date,
      endDate: row.end_date,
    })),
  };
}

export type SprintDraft = Pick<Sprint, "name" | "goal" | "startDate" | "endDate">;

function sprintRow(draft: SprintDraft) {
  return {
    name: draft.name.trim(),
    goal: draft.goal?.trim() || null,
    start_date: draft.startDate,
    end_date: draft.endDate,
  };
}

export async function createSprint(clientId: string, draft: SprintDraft) {
  const { error } = await supabase
    .from("project_sprints")
    .insert({ client_id: clientId, ...sprintRow(draft) });
  if (error) throw new Error(`Could not create the sprint: ${error.message}`);
}

export async function updateSprint(id: string, draft: SprintDraft) {
  const { error } = await supabase
    .from("project_sprints")
    .update({ ...sprintRow(draft), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(`Could not save the sprint: ${error.message}`);
}

export async function deleteSprint(id: string) {
  const { error } = await supabase.from("project_sprints").delete().eq("id", id);
  if (error) throw new Error(`Could not delete the sprint: ${error.message}`);
}

export async function saveItemSprint(
  item: Pick<WorkItem, "id" | "source">,
  sprintId: string | null,
) {
  const { error } = await supabase
    .from(item.source)
    .update({ sprint_id: sprintId })
    .eq("id", item.id);
  if (error) throw new Error(`Could not move the item: ${error.message}`);
}

/* ---------- sprint tasks: what a sprint plans ---------- */

/**
 * Sprints plan whole tasks (a content calendar, a research log, a landing
 * page), not single posts. Progress comes from the task's items.
 */
export type SprintTask = {
  id: string;
  title: string;
  division: Division;
  href: string;
  sprintId: string | null;
  manualStatus: DivisionTaskStatus | null;
  dueDate: string | null;
  assignees: TeamMember[];
  items: WorkItem[];
};

export const TASK_SPRINTS_MIGRATION =
  "supabase/migrations/20261224000000_add_sprint_to_division_tasks.sql";

type SprintTaskRow = {
  id: string;
  title: string;
  division: string;
  status: string | null;
  template_type: string | null;
  due_date: string | null;
  assignee_usernames: string[] | null;
  sprint_id?: string | null;
};

/**
 * Every task of a client across divisions, with its items attached from
 * `groups` (loadDivisionItems for each division). `available` is false until
 * division_tasks has a sprint_id column.
 */
export async function loadSprintTasks({
  clientId,
  clientSlug,
  profiles,
  groups,
}: {
  clientId: string;
  clientSlug: string;
  profiles: Map<string, TeamMember>;
  groups: ItemGroup[];
}): Promise<{ available: boolean; tasks: SprintTask[] }> {
  const columns =
    "id, title, division, status, template_type, due_date, assignee_usernames";
  const query = (withSprint: boolean) =>
    supabase
      .from("division_tasks")
      .select<string, SprintTaskRow>(withSprint ? `${columns}, sprint_id` : columns)
      .eq("client_id", clientId)
      .neq("template_type", "internal_approval")
      .order("created_at", { ascending: true })
      .limit(500);

  let available = true;
  let result = await query(true);
  if (result.error && isMissingSprintSchema(result.error)) {
    available = false;
    result = await query(false);
  }
  if (result.error) throw new Error(result.error.message);

  const rows = (result.data ?? []).filter((row) =>
    DIVISIONS.includes(row.division as Division),
  );
  const groupsById = new Map(groups.map((group) => [group.taskId, group]));
  // Website items belong to the client, not to one task: give them to the
  // first website task.
  const websiteGroup = groups.find((group) => group.taskId === `website-${clientId}`);
  const firstWebsiteTask = rows.find((row) => row.division === "website");

  return {
    available,
    tasks: rows.map((row) => {
      const division = row.division as Division;
      const group =
        groupsById.get(row.id) ??
        (websiteGroup && row.id === firstWebsiteTask?.id ? websiteGroup : undefined);
      return {
        id: row.id,
        title: row.title,
        division,
        href:
          specializedDivisionHref(
            division,
            clientSlug,
            row.id,
            (row.template_type ?? undefined) as DivisionTaskTemplate | undefined,
          ) ??
          (row.template_type === "content_calendar"
            ? socialCalendarHref(row.id)
            : divisionTaskHref(row.id, division, clientSlug)),
        sprintId: available ? (row.sprint_id ?? null) : null,
        manualStatus: row.status && isDivisionTaskStatus(row.status) ? row.status : null,
        dueDate: row.due_date,
        assignees: resolveAssignees(row.assignee_usernames, null, profiles),
        items: group?.items ?? [],
      };
    }),
  };
}

/** done / total for a task: its items, or its own status when it has none. */
export function sprintTaskProgress(task: SprintTask) {
  if (task.items.length) {
    return {
      done: task.items.filter((item) => isItemDone(item.status)).length,
      total: task.items.length,
    };
  }
  return { done: task.manualStatus === "approved" ? 1 : 0, total: 1 };
}

export function isSprintTaskDone(task: SprintTask) {
  const { done, total } = sprintTaskProgress(task);
  return total > 0 && done === total;
}

/**
 * Items follow their task's sprint: sets every item's sprintId to the sprint
 * of the task it belongs to. Website items belong to the client's first
 * website task (as in loadSprintTasks). Leaves groups unchanged when
 * division_tasks has no sprint_id column yet.
 */
export async function withTaskSprints(
  clientId: string,
  groups: ItemGroup[],
): Promise<ItemGroup[]> {
  const { data, error } = await supabase
    .from("division_tasks")
    .select<string, { id: string; division: string; sprint_id: string | null }>(
      "id, division, sprint_id",
    )
    .eq("client_id", clientId)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) return groups;
  const sprintByTask = new Map((data ?? []).map((row) => [row.id, row.sprint_id ?? null]));
  const firstWebsiteTask = (data ?? []).find((row) => row.division === "website");
  return groups.map((group) => {
    const sprintId =
      group.taskId === `website-${clientId}`
        ? (firstWebsiteTask?.sprint_id ?? null)
        : (sprintByTask.get(group.taskId) ?? null);
    return { ...group, items: group.items.map((item) => ({ ...item, sprintId })) };
  });
}

export async function saveTaskSprint(taskId: string, sprintId: string | null) {
  const { error } = await supabase
    .from("division_tasks")
    .update({ sprint_id: sprintId })
    .eq("id", taskId);
  if (error) throw new Error(`Could not move the task: ${error.message}`);
}

/** Two weeks starting the day after the latest sprint, or this Monday. */
export function nextSprintDraft(sprints: Sprint[], today = todayKey()): SprintDraft {
  const last = sprints.at(-1);
  let startDate: string;
  if (last && last.endDate >= today) {
    startDate = addDays(last.endDate, 1);
  } else {
    const weekday = (parseDateKey(today).getDay() + 6) % 7;
    startDate = addDays(today, -weekday);
  }
  const number = sprints.length + 1;
  return {
    name: `Sprint ${number}`,
    goal: "",
    startDate,
    endDate: addDays(startDate, 13),
  };
}
