"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { DIVISION_LABELS, type Division } from "@/lib/division-tasks";
import {
  SPRINTS_MIGRATION,
  TASK_SPRINTS_MIGRATION,
  addDays,
  daysBetween,
  formatShortDate,
  formatSprintRange,
  isItemDone,
  isOverdue,
  isSprintTaskDone,
  parseDateKey,
  relativeDueLabel,
  sprintState,
  sprintTaskProgress,
  summarizeItems,
  todayKey,
  type ItemStatus,
  type Sprint,
  type SprintState,
  type SprintTask,
} from "@/lib/project-items";
import {
  AvatarStack,
  EmptyState,
  StatusProgressBar,
  TonePill,
} from "@/app/team-hub/_components/WorkUi";
import { CardMenu } from "./ProjectWorkViews";

const BACKLOG = "backlog";

/** Colour family (--status-<tone>) for each sprint state. */
const STATE_TONE: Record<SprintState, string> = {
  active: "active",
  upcoming: "review",
  past: "done",
};

function stateLabel(sprint: Sprint, today: string) {
  const state = sprintState(sprint, today);
  if (state === "active") {
    const left = daysBetween(today, sprint.endDate);
    return left === 0
      ? "Ends today"
      : `${left} day${left === 1 ? "" : "s"} left`;
  }
  if (state === "upcoming") {
    const until = daysBetween(today, sprint.startDate);
    return until === 1 ? "Starts tomorrow" : `Starts in ${until} days`;
  }
  return "Finished";
}

function tasksProgress(tasks: SprintTask[]) {
  return {
    done: tasks.filter(isSprintTaskDone).length,
    total: tasks.length,
  };
}

/** Monday on or before a date key. */
function mondayOf(value: string) {
  const weekday = (parseDateKey(value).getDay() + 6) % 7;
  return addDays(value, -weekday);
}

/* ---------- one sprint, drawn ---------- */

/** Counts from 0 up to `target` once, unless the user prefers less motion. */
function useCountUp(target: number, duration = 1000) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    // Less motion: jump straight to the end on the first frame.
    const length = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : duration;
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const t = length ? Math.min(1, (now - started) / length) : 1;
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

/** Inline style carrying an animation delay for the anim-* classes. */
function delay(ms: number) {
  return { "--delay": `${ms}ms` } as CSSProperties;
}

/** Share of tasks done, as a ring. */
function ProgressRing({
  done,
  total,
  tone,
}: {
  done: number;
  total: number;
  tone: string;
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const share = total ? done / total : 0;
  const shown = useCountUp(Math.round(share * 100));
  return (
    <span className="relative inline-flex size-[72px] shrink-0 items-center justify-center">
      <svg
        viewBox="0 0 64 64"
        className="absolute inset-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          strokeWidth="7"
          stroke="var(--muted)"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          stroke={`var(--status-${tone})`}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - share)}
          className="anim-ring transition-[stroke-dashoffset] duration-700 motion-reduce:transition-none"
          style={{ "--ring-from": circumference } as CSSProperties}
        />
      </svg>
      <span className="flex flex-col items-center leading-none">
        <span className="text-base font-bold tabular-nums text-[var(--foreground)]">
          {shown}%
        </span>
        <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
          done
        </span>
      </span>
    </span>
  );
}

/** The sprint's dates as one bar, filled up to today. */
function SprintTimeBar({
  sprint,
  today,
  tone,
}: {
  sprint: Sprint;
  today: string;
  tone: string;
}) {
  const length = daysBetween(sprint.startDate, sprint.endDate) + 1;
  const state = sprintState(sprint, today);
  const elapsed =
    state === "upcoming"
      ? 0
      : state === "past"
        ? length
        : daysBetween(sprint.startDate, today) + 1;
  const caption =
    state === "upcoming"
      ? `${length} days, starts ${formatShortDate(sprint.startDate)}`
      : state === "past"
        ? `Finished ${formatShortDate(sprint.endDate)}`
        : `Day ${elapsed} of ${length}`;
  return (
    <div>
      <div className="flex justify-between text-xs text-[var(--muted-foreground)]">
        <span>{formatShortDate(sprint.startDate)}</span>
        <span className="font-semibold text-[var(--foreground)]">
          {caption}
        </span>
        <span>{formatShortDate(sprint.endDate)}</span>
      </div>
      <div className="relative mt-1.5 h-3 rounded-full bg-[var(--muted)]">
        <div
          className={`anim-reveal h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${
            state === "active" ? "anim-stripes" : ""
          }`}
          style={{
            ...delay(150),
            width: `${(elapsed / length) * 100}%`,
            backgroundColor: `var(--status-${tone})`,
          }}
        />
        {state === "active" && (
          <span
            aria-hidden="true"
            className="anim-pulse absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[var(--card)] bg-[var(--danger)]"
            style={{ left: `${(elapsed / length) * 100}%` }}
            title="Today"
          />
        )}
      </div>
    </div>
  );
}

/** Items of a task due inside a sprint's dates. */
function itemsInSprint(task: SprintTask, sprint: Sprint) {
  return task.items.filter(
    (item) =>
      item.dueDate &&
      item.dueDate >= sprint.startDate &&
      item.dueDate <= sprint.endDate,
  );
}

const ITEM_BUCKETS = [
  { key: "done", label: "done", tone: "done" },
  { key: "waiting", label: "waiting for approval", tone: "review" },
  { key: "doing", label: "in progress", tone: "active" },
  { key: "todo", label: "not started", tone: "idle" },
] as const;

function bucketOf(status: ItemStatus): (typeof ITEM_BUCKETS)[number]["key"] {
  if (isItemDone(status)) return "done";
  if (
    status === "review" ||
    status === "internal-approved" ||
    status === "external-approved"
  ) {
    return "waiting";
  }
  if (status === "planning") return "todo";
  return "doing";
}

/**
 * What a task has to deliver in this sprint, in words and one bar:
 * "6 posts due in this sprint: 2 done, 1 waiting for approval, 3 not started".
 */
function TaskBreakdown({
  task,
  sprint,
  today,
  wait = 0,
}: {
  task: SprintTask;
  sprint: Sprint;
  today: string;
  /** Animation delay in ms, to stagger rows. */
  wait?: number;
}) {
  const items = itemsInSprint(task, sprint);
  const noun = task.items[0]?.source === "tasks" ? "post" : "item";
  if (!items.length) {
    return (
      <span className="text-sm text-[var(--muted-foreground)]">
        {task.items.length
          ? `No ${noun}s due between ${formatSprintRange(sprint)}`
          : task.manualStatus === "approved"
            ? "Done"
            : "No items yet"}
      </span>
    );
  }
  const counts = { done: 0, waiting: 0, doing: 0, todo: 0 };
  for (const item of items) counts[bucketOf(item.status)] += 1;
  const late = items.filter((item) => isOverdue(item, today)).length;
  return (
    <span className="block">
      <span className="block text-sm text-[var(--foreground)]">
        <span className="font-semibold tabular-nums">{items.length}</span>{" "}
        {noun}
        {items.length === 1 ? "" : "s"} due in this sprint
        {late > 0 && (
          <span className="font-semibold text-[var(--danger-ink)]">
            {" "}
            · {late} late
          </span>
        )}
      </span>
      <span
        className="anim-reveal mt-1.5 flex h-3 overflow-hidden rounded-full bg-[var(--muted)]"
        style={delay(wait)}
      >
        {ITEM_BUCKETS.map((bucket) =>
          counts[bucket.key] ? (
            <span
              key={bucket.key}
              title={`${counts[bucket.key]} ${bucket.label}`}
              className={`h-full border-r-2 border-[var(--card)] transition-[filter] last:border-r-0 hover:brightness-110 ${
                bucket.key === "doing" ? "anim-stripes" : ""
              }`}
              style={{
                width: `${(counts[bucket.key] / items.length) * 100}%`,
                backgroundColor: `var(--status-${bucket.tone})`,
              }}
            />
          ) : null,
        )}
      </span>
      <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--muted-foreground)]">
        {ITEM_BUCKETS.map((bucket) =>
          counts[bucket.key] ? (
            <span key={bucket.key} className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: `var(--status-${bucket.tone})` }}
              />
              <span className="font-semibold tabular-nums text-[var(--foreground)]">
                {counts[bucket.key]}
              </span>
              {bucket.label}
            </span>
          ) : null,
        )}
      </span>
    </span>
  );
}

function GoalIcon({ tone }: { tone: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="mt-px size-4 shrink-0"
      fill="none"
      stroke={`var(--status-${tone})`}
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="3.5" />
      <circle cx="10" cy="10" r="0.8" fill={`var(--status-${tone})`} />
    </svg>
  );
}

/** How the sprint's tasks split across divisions, as one bar. */
function DivisionMix({ tasks }: { tasks: SprintTask[] }) {
  const counts = new Map<Division, number>();
  for (const task of tasks)
    counts.set(task.division, (counts.get(task.division) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {Array.from(counts, ([division, count]) => (
        <span
          key={division}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]"
        >
          <span
            className="size-2.5 rounded-sm"
            style={{ backgroundColor: `var(--division-${division})` }}
          />
          {DIVISION_LABELS[division]}
          <span className="font-semibold tabular-nums text-[var(--foreground)]">
            {count}
          </span>
        </span>
      ))}
    </div>
  );
}

/* ---------- the timeline: sprints on a week grid ---------- */

function SprintTimeline({
  sprints,
  tasksBySprint,
  today,
}: {
  sprints: Sprint[];
  tasksBySprint: Map<string, SprintTask[]>;
  today: string;
}) {
  // The current and coming sprints, plus the last two finished ones.
  const past = sprints.filter(
    (sprint) => sprintState(sprint, today) === "past",
  );
  const shown = [
    ...past.slice(-2),
    ...sprints.filter((sprint) => sprintState(sprint, today) !== "past"),
  ];

  const earliest =
    shown[0].startDate < addDays(today, -7)
      ? shown[0].startDate
      : addDays(today, -7);
  const latestEnd = shown.reduce(
    (max, sprint) => (sprint.endDate > max ? sprint.endDate : max),
    addDays(today, 21),
  );
  const start = mondayOf(earliest);
  const end = addDays(mondayOf(latestEnd), 6);
  const span = daysBetween(start, end) + 1;
  const left = (value: string) => (daysBetween(start, value) / span) * 100;
  const width = (from: string, to: string) =>
    ((daysBetween(from, to) + 1) / span) * 100;

  const weeks: string[] = [];
  for (let week = start; week <= end; week = addDays(week, 7)) weeks.push(week);
  const todayLeft = left(today) + 50 / span;

  return (
    <div className="anim-rise overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
      {/* Week header: month name where it changes, then the Monday's date. */}
      <div className="relative h-12 border-b border-[var(--border)] bg-[var(--muted)]/50">
        {weeks.map((week, index) => {
          const date = parseDateKey(week);
          const newMonth =
            index === 0 ||
            parseDateKey(weeks[index - 1]).getMonth() !== date.getMonth();
          return (
            <div
              key={week}
              className="absolute inset-y-0 flex flex-col justify-center border-l border-[var(--border)] pl-2"
              style={{
                left: `${left(week)}%`,
                width: `${width(week, addDays(week, 6))}%`,
              }}
            >
              <span
                className={`text-xs font-semibold ${
                  newMonth ? "text-[var(--foreground)]" : "invisible"
                }`}
              >
                {date.toLocaleDateString("en", { month: "short" })}
              </span>
              <span className="text-xs tabular-nums text-[var(--muted-foreground)]">
                {date.getDate()}
              </span>
            </div>
          );
        })}
      </div>

      <div className="relative py-2">
        {/* Week lines and shaded weekends */}
        {weeks.map((week) => (
          <div key={week} aria-hidden="true">
            <div
              className="absolute inset-y-0 border-l border-[var(--border)]/60"
              style={{ left: `${left(week)}%` }}
            />
            <div
              className="absolute inset-y-0 bg-[var(--muted)]/45"
              style={{
                left: `${left(addDays(week, 5))}%`,
                width: `${width(addDays(week, 5), addDays(week, 6))}%`,
              }}
            />
          </div>
        ))}

        {shown.map((sprint) => {
          const state = sprintState(sprint, today);
          const tone = STATE_TONE[state];
          const { done, total } = tasksProgress(
            tasksBySprint.get(sprint.id) ?? [],
          );
          const percent = total ? Math.round((done / total) * 100) : 0;
          return (
            <div key={sprint.id} className="relative h-12">
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById(`sprint-${sprint.id}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                title={`${sprint.name} · ${formatSprintRange(sprint)} · ${done} of ${total} tasks done`}
                className={`anim-reveal absolute inset-y-1.5 flex min-w-0 items-center gap-2 overflow-hidden rounded-lg px-3 text-left shadow-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                  state === "past" ? "opacity-60" : ""
                }`}
                data-motion="none"
                style={{
                  ...delay(100 + shown.indexOf(sprint) * 120),
                  left: `calc(${left(sprint.startDate)}% + 2px)`,
                  width: `calc(${width(sprint.startDate, sprint.endDate)}% - 4px)`,
                  backgroundColor: `var(--status-${tone}-soft)`,
                  borderLeft: `4px solid var(--status-${tone})`,
                  color: `var(--status-${tone}-ink)`,
                }}
              >
                {/* The filled part of the bar is the share of tasks done. */}
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 transition-[width] duration-700 ${
                    state === "active" ? "anim-stripes" : ""
                  }`}
                  style={{
                    width: `${percent}%`,
                    backgroundColor: `color-mix(in srgb, var(--status-${tone}) 35%, transparent)`,
                  }}
                />
                <span className="relative min-w-0 truncate text-sm font-semibold">
                  {sprint.name}
                </span>
                <span className="relative hidden shrink-0 text-xs opacity-80 sm:inline">
                  {formatSprintRange(sprint)}
                </span>
                <span className="relative ml-auto shrink-0 text-xs font-semibold tabular-nums">
                  {done}/{total}
                </span>
              </button>
            </div>
          );
        })}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--danger)]"
          style={{ left: `${todayLeft}%` }}
        />
      </div>

      <div className="relative h-7 border-t border-[var(--border)]">
        <span
          className="anim-pulse absolute top-1 -translate-x-1/2 rounded-full bg-[var(--danger)] px-2 py-0.5 text-xs font-semibold text-white"
          style={{ left: `${todayLeft}%` }}
        >
          Today
        </span>
      </div>
    </div>
  );
}

/* ---------- the view ---------- */

export function ProjectSprints({
  available,
  tasksAvailable,
  sprints,
  tasks,
  statuses,
  leading,
  canEdit,
  onMoveToSprint,
  onCreateSprint,
  onEditSprint,
  onDeleteSprint,
}: {
  available: boolean;
  /** False until division_tasks has a sprint_id column. */
  tasksAvailable: boolean;
  sprints: Sprint[];
  tasks: SprintTask[];
  statuses: ItemStatus[];
  /** Shown before each task, e.g. its division badge. */
  leading?: (task: SprintTask) => ReactNode;
  canEdit: boolean;
  onMoveToSprint: (tasks: SprintTask[], sprintId: string | null) => void;
  onCreateSprint: () => void;
  onEditSprint: (sprint: Sprint) => void;
  onDeleteSprint: (sprint: Sprint) => void;
}) {
  const today = todayKey();
  const [showPast, setShowPast] = useState(false);
  const [dragging, setDragging] = useState<SprintTask | null>(null);
  const [overSection, setOverSection] = useState<string | null>(null);
  const canMove = canEdit && tasksAvailable;

  const tasksBySprint = useMemo(() => {
    const known = new Set(sprints.map((sprint) => sprint.id));
    const map = new Map<string, SprintTask[]>();
    for (const task of tasks) {
      const key =
        task.sprintId && known.has(task.sprintId) ? task.sprintId : BACKLOG;
      map.set(key, [...(map.get(key) ?? []), task]);
    }
    return map;
  }, [tasks, sprints]);

  if (!available) {
    return (
      <EmptyState title="Sprints need a database update.">
        Apply{" "}
        <code className="rounded bg-[var(--muted)] px-1">
          {SPRINTS_MIGRATION}
        </code>{" "}
        in Supabase, then reload this page.
      </EmptyState>
    );
  }

  if (!sprints.length) {
    return (
      <EmptyState
        title="No sprints yet."
        action={
          canEdit ? (
            <button
              type="button"
              onClick={onCreateSprint}
              className="rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
            >
              + New sprint
            </button>
          ) : undefined
        }
      >
        A sprint is a fixed stretch of time, usually two weeks, with a goal and
        the tasks the team commits to finishing in it, such as this month&apos;s
        content calendar or a research round.
      </EmptyState>
    );
  }

  const active = sprints.filter(
    (sprint) => sprintState(sprint, today) === "active",
  );
  const upcoming = sprints.filter(
    (sprint) => sprintState(sprint, today) === "upcoming",
  );
  const past = sprints
    .filter((sprint) => sprintState(sprint, today) === "past")
    .reverse();

  function dropProps(sectionId: string) {
    const sprintId = sectionId === BACKLOG ? null : sectionId;
    const droppable = Boolean(
      canMove && dragging && (dragging.sprintId ?? null) !== sprintId,
    );
    return {
      droppable,
      isOver: droppable && overSection === sectionId,
      handlers: {
        onDragOver: (event: React.DragEvent) => {
          if (!droppable) return;
          event.preventDefault();
          if (overSection !== sectionId) setOverSection(sectionId);
        },
        onDragLeave: (event: React.DragEvent<HTMLElement>) => {
          if (
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            setOverSection((current) =>
              current === sectionId ? null : current,
            );
          }
        },
        onDrop: (event: React.DragEvent) => {
          event.preventDefault();
          const task = dragging;
          setDragging(null);
          setOverSection(null);
          if (task && droppable) onMoveToSprint([task], sprintId);
        },
      },
    };
  }

  function sectionClass(droppable: boolean, isOver: boolean) {
    return `scroll-mt-6 rounded-xl border bg-[var(--card)] transition-colors ${
      isOver
        ? "border-[var(--primary)] bg-[var(--muted)]/50"
        : droppable
          ? "border-dashed border-[var(--primary)]/50"
          : "border-[var(--border)]"
    }`;
  }

  function renderTasks(list: SprintTask[], emptyText: string, sprint?: Sprint) {
    if (!list.length) {
      return (
        <p className="px-4 py-5 text-sm text-[var(--muted-foreground)]">
          {emptyText}
        </p>
      );
    }
    const sorted = [...list].sort(
      (a, b) =>
        Number(isSprintTaskDone(a)) - Number(isSprintTaskDone(b)) ||
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
        a.title.localeCompare(b.title),
    );
    return (
      <ul className="divide-y divide-[var(--border)]/70">
        {sorted.map((task, rowIndex) => {
          const summary = summarizeItems(task.items, today);
          const progress = sprintTaskProgress(task);
          const done = isSprintTaskDone(task);
          const lateItems = task.items.filter((item) =>
            isOverdue(item, today),
          ).length;
          const taskLate = Boolean(
            task.dueDate && !done && task.dueDate < today,
          );
          return (
            <li
              key={task.id}
              className="anim-rise"
              style={delay(120 + rowIndex * 60)}
            >
              <Link
                href={task.href}
                draggable={canMove}
                data-motion="none"
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", task.title);
                  event.dataTransfer.effectAllowed = "move";
                  setDragging(task);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOverSection(null);
                }}
                className={`group/row relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--muted)]/50 ${
                  dragging?.id === task.id ? "opacity-40" : ""
                } ${canMove ? "cursor-grab active:cursor-grabbing" : ""}`}
              >
                {/* Division-coloured edge that grows in on hover. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2 left-0 w-1 origin-center scale-y-0 rounded-r-full transition-transform duration-200 group-hover/row:scale-y-100"
                  style={{
                    backgroundColor: `var(--division-${task.division})`,
                  }}
                />
                {leading?.(task)}
                <span
                  className={
                    sprint ? "w-56 min-w-0 shrink-0 lg:w-72" : "min-w-0 flex-1"
                  }
                >
                  <span
                    className={`block truncate text-sm font-semibold ${
                      done
                        ? "text-[var(--muted-foreground)]"
                        : "text-[var(--foreground)]"
                    }`}
                  >
                    {task.title}
                    {done && (
                      <span
                        className="ml-2 inline-flex size-5 items-center justify-center rounded-full align-middle text-white"
                        style={{ backgroundColor: "var(--status-done)" }}
                        title="Done"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          className="size-3"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m3.5 8.5 3 3 6-7" />
                        </svg>
                      </span>
                    )}
                  </span>
                  {!sprint && (
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                      {task.items.length ? (
                        <span>
                          {progress.done} of {progress.total} item
                          {progress.total === 1 ? "" : "s"} done
                        </span>
                      ) : (
                        <span>{done ? "Done" : "No items yet"}</span>
                      )}
                      {lateItems > 0 && (
                        <span className="font-semibold text-[var(--danger-ink)]">
                          · {lateItems} late
                        </span>
                      )}
                    </span>
                  )}
                </span>
                {sprint ? (
                  <span className="hidden min-w-0 flex-1 md:block">
                    <TaskBreakdown
                      task={task}
                      sprint={sprint}
                      today={today}
                      wait={250 + rowIndex * 60}
                    />
                  </span>
                ) : (
                  <span className="hidden w-40 shrink-0 sm:block">
                    {task.items.length > 0 && (
                      <StatusProgressBar
                        counts={summary.counts}
                        total={summary.total}
                        statuses={statuses}
                      />
                    )}
                  </span>
                )}
                <span className="w-14 shrink-0">
                  <AvatarStack members={task.assignees} size={22} max={2} />
                </span>
                <span
                  className={`w-24 shrink-0 text-right text-xs tabular-nums ${
                    taskLate
                      ? "font-semibold text-[var(--danger-ink)]"
                      : "text-[var(--muted-foreground)]"
                  }`}
                >
                  {task.dueDate ? relativeDueLabel(task.dueDate, today) : "—"}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }

  function renderSprint(sprint: Sprint, order = 0) {
    const list = tasksBySprint.get(sprint.id) ?? [];
    const state = sprintState(sprint, today);
    const tone = STATE_TONE[state];
    const { done, total } = tasksProgress(list);
    const lateItems = list.reduce(
      (sum, task) =>
        sum +
        itemsInSprint(task, sprint).filter((item) => isOverdue(item, today))
          .length,
      0,
    );
    const { droppable, isOver, handlers } = dropProps(sprint.id);
    // Open backlog tasks due inside this sprint: the obvious ones to plan in.
    const suggested =
      state === "past" || !canMove
        ? []
        : (tasksBySprint.get(BACKLOG) ?? []).filter(
            (task) =>
              task.dueDate &&
              !isSprintTaskDone(task) &&
              task.dueDate >= sprint.startDate &&
              task.dueDate <= sprint.endDate,
          );

    return (
      <section
        key={sprint.id}
        id={`sprint-${sprint.id}`}
        aria-label={sprint.name}
        {...handlers}
        className={`anim-rise ${sectionClass(droppable, isOver)}`}
        style={{
          ...delay(80 + order * 120),
          boxShadow: `inset 4px 0 0 var(--status-${tone}), 0 1px 2px rgb(0 0 0 / 0.04)`,
        }}
      >
        <header
          className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-t-xl border-b border-[var(--border)] px-5 py-4"
          style={{
            background: `radial-gradient(120% 140% at 0% 0%, var(--status-${tone}-soft), var(--card) 65%)`,
          }}
        >
          <ProgressRing done={done} total={total} tone={tone} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {state === "active" && (
                <span className="relative flex size-2.5" title="Running now">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--status-active)] opacity-70 motion-reduce:animate-none" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-[var(--status-active)]" />
                </span>
              )}
              <h3 className="text-lg font-semibold text-[var(--foreground)]">
                {sprint.name}
              </h3>
              <span className="text-sm text-[var(--muted-foreground)]">
                {formatSprintRange(sprint)}
              </span>
              <TonePill tone={tone}>{stateLabel(sprint, today)}</TonePill>
              <span className="text-sm text-[var(--muted-foreground)]">
                ·{" "}
                <span className="font-semibold tabular-nums text-[var(--foreground)]">
                  {done} of {total}
                </span>{" "}
                task{total === 1 ? "" : "s"} done
                {lateItems > 0 && (
                  <span className="font-semibold text-[var(--danger-ink)]">
                    {" "}
                    · {lateItems} late item{lateItems === 1 ? "" : "s"}
                  </span>
                )}
              </span>
            </div>
            {sprint.goal ? (
              <p
                className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm text-[var(--foreground)]"
                style={{
                  backgroundColor: `color-mix(in srgb, var(--status-${tone}-soft) 60%, var(--card))`,
                }}
              >
                <GoalIcon tone={tone} />
                <span>
                  <span className="font-semibold">Goal:</span> {sprint.goal}
                </span>
              </p>
            ) : canEdit ? (
              <button
                type="button"
                onClick={() => onEditSprint(sprint)}
                className="flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-left text-sm text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-[var(--foreground)]"
              >
                <GoalIcon tone={tone} />
                No goal yet. Add what this sprint should achieve
              </button>
            ) : null}
            <SprintTimeBar sprint={sprint} today={today} tone={tone} />
            <DivisionMix tasks={list} />
          </div>
          {canEdit && (
            <CardMenu
              label={`Actions for ${sprint.name}`}
              actions={[
                { label: "Edit sprint…", onSelect: () => onEditSprint(sprint) },
                {
                  label: "Delete sprint…",
                  danger: true,
                  onSelect: () => onDeleteSprint(sprint),
                },
              ]}
            />
          )}
        </header>
        {suggested.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--warning-soft)] px-4 py-2 text-sm text-[var(--warning-ink)]">
            <span>
              {suggested.length} backlog task
              {suggested.length === 1 ? " is" : "s are"} due during this sprint.
            </span>
            <button
              type="button"
              onClick={() => onMoveToSprint(suggested, sprint.id)}
              className="shrink-0 font-semibold underline underline-offset-4"
            >
              Add {suggested.length === 1 ? "it" : "them"}
            </button>
          </div>
        )}
        {renderTasks(
          list,
          droppable
            ? "Drop a task here."
            : canMove
              ? "No tasks in this sprint yet. Drag one in from the backlog."
              : "No tasks in this sprint yet.",
          sprint,
        )}
      </section>
    );
  }

  const backlog = tasksBySprint.get(BACKLOG) ?? [];
  const backlogDrop = dropProps(BACKLOG);
  const openBacklog = backlog.filter((task) => !isSprintTaskDone(task));
  const finishedBacklog = backlog.length - openBacklog.length;

  return (
    <div className="space-y-4">
      {!tasksAvailable && (
        <p className="rounded-lg bg-[var(--warning-soft)] px-4 py-2.5 text-sm text-[var(--warning-ink)]">
          To plan tasks into sprints, apply{" "}
          <code className="break-all rounded bg-[var(--card)] px-1">
            {TASK_SPRINTS_MIGRATION}
          </code>{" "}
          in Supabase.
        </p>
      )}

      <SprintTimeline
        sprints={sprints}
        tasksBySprint={tasksBySprint}
        today={today}
      />

      {active.map((sprint, index) => renderSprint(sprint, index))}
      {upcoming.map((sprint, index) =>
        renderSprint(sprint, active.length + index),
      )}

      <section
        aria-label="Backlog"
        {...backlogDrop.handlers}
        className={`anim-rise ${sectionClass(backlogDrop.droppable, backlogDrop.isOver)}`}
        style={delay(80 + (active.length + upcoming.length) * 120)}
      >
        <header className="flex items-baseline gap-2 border-b border-[var(--border)] px-4 py-3">
          <h3 className="text-base font-semibold text-[var(--foreground)]">
            Backlog
          </h3>
          <span className="text-sm text-[var(--muted-foreground)]">
            {openBacklog.length} open task{openBacklog.length === 1 ? "" : "s"}{" "}
            not in a sprint
            {finishedBacklog > 0 && ` · ${finishedBacklog} finished not shown`}
          </span>
        </header>
        {renderTasks(openBacklog, "Every open task is planned into a sprint.")}
      </section>

      {past.length > 0 && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setShowPast((current) => !current)}
            className="text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            {showPast ? "Hide" : "Show"} {past.length} finished sprint
            {past.length === 1 ? "" : "s"}
          </button>
          {showPast && past.map((sprint, index) => renderSprint(sprint, index))}
        </div>
      )}
    </div>
  );
}
