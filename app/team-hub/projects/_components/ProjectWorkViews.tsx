"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ITEM_STATUS_META,
  isItemDone,
  isOverdue,
  relativeDueLabel,
  summarizeItems,
  todayKey,
  type ItemGroup,
  type ItemStatus,
  type ItemSummary,
  type TeamMember,
  type WorkItem,
} from "@/lib/project-items";
import {
  AvatarStack,
  DangerPill,
  StatusProgressBar,
  TonePill,
} from "@/app/team-hub/_components/WorkUi";

/* ---------- filters ---------- */

export type QuickFilter =
  | "overdue"
  | "changes"
  | "unassigned"
  | "unscheduled";

export type ItemFilters = {
  search: string;
  assignee: string;
  quick: QuickFilter | null;
  hideDone: boolean;
};

export const EMPTY_FILTERS: ItemFilters = {
  search: "",
  assignee: "",
  quick: null,
  hideDone: true,
};

export function hasActiveFilters(filters: ItemFilters) {
  return Boolean(
    filters.search || filters.assignee || filters.quick,
  );
}

function matchesQuick(item: WorkItem, quick: QuickFilter, today: string) {
  switch (quick) {
    case "overdue":
      return isOverdue(item, today);
    case "changes":
      return item.status === "changes-requested";
    case "unassigned":
      return !item.assignees.length && !isItemDone(item.status);
    case "unscheduled":
      return !item.dueDate && !isItemDone(item.status);
  }
}

export function filterGroups(groups: ItemGroup[], filters: ItemFilters) {
  const today = todayKey();
  const search = filters.search.trim().toLocaleLowerCase();
  const active = hasActiveFilters(filters);
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (filters.hideDone && isItemDone(item.status)) return false;
        if (
          filters.assignee &&
          !item.assignees.some((member) => member.team_username === filters.assignee)
        ) {
          return false;
        }
        if (filters.quick && !matchesQuick(item, filters.quick, today)) return false;
        if (
          search &&
          !item.title.toLocaleLowerCase().includes(search) &&
          !group.taskTitle.toLocaleLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      }),
    }))
    .filter((group) => group.items.length || !active);
}

/** Open work first: late, then soonest due, then undated, then finished. */
export function sortItems(items: WorkItem[], today = todayKey()) {
  const rank = (item: WorkItem) =>
    isItemDone(item.status) ? 3 : isOverdue(item, today) ? 0 : item.dueDate ? 1 : 2;
  return [...items].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
      a.title.localeCompare(b.title),
  );
}

/* ---------- attention line ---------- */

const ATTENTION: Array<{
  key: QuickFilter;
  label: string;
  /** CSS colour family: --danger, --warning or --status-<tone>. */
  color: string;
  value: (summary: ItemSummary) => number;
}> = [
  { key: "overdue", label: "overdue", color: "danger", value: (s) => s.overdue },
  {
    key: "changes",
    label: "changes requested",
    color: "status-changes",
    value: (s) => s.counts["changes-requested"] ?? 0,
  },
  { key: "unscheduled", label: "no due date", color: "warning", value: (s) => s.unscheduled },
  { key: "unassigned", label: "unassigned", color: "status-idle", value: (s) => s.unassigned },
];

/**
 * One line listing only the problems that exist ("3 overdue · 2 no due
 * date"). Each part filters the items; nothing shows when all is well.
 */
export function AttentionLine({
  summary,
  active,
  onSelect,
}: {
  summary: ItemSummary;
  active: QuickFilter | null;
  onSelect: (key: QuickFilter | null) => void;
}) {
  const parts = ATTENTION.map((entry) => ({ ...entry, count: entry.value(summary) })).filter(
    (entry) => entry.count > 0 || entry.key === active,
  );
  if (!parts.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {parts.map((part) => {
        const isActive = active === part.key;
        return (
          <button
            key={part.key}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelect(isActive ? null : part.key)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
            style={{
              backgroundColor: `var(--${part.color}-soft)`,
              color: `var(--${part.color}-ink)`,
              boxShadow: isActive ? `inset 0 0 0 1.5px var(--${part.color})` : undefined,
            }}
          >
            <span
              aria-hidden="true"
              className="size-2 rounded-full"
              style={{ backgroundColor: `var(--${part.color})` }}
            />
            <span className="tabular-nums">{part.count}</span> {part.label}
          </button>
        );
      })}
      {active && (
        <button
          type="button"
          onClick={() => onSelect(null)}
          className="ml-1 text-[var(--muted-foreground)] underline underline-offset-4 hover:text-[var(--foreground)]"
        >
          Show all
        </button>
      )}
    </div>
  );
}

/* ---------- task cards ---------- */

export type CardTask = {
  id: string;
  title: string;
  href: string;
  isResearchLog: boolean;
  description: string | null;
  manualStatus: ItemStatus;
  dueDate: string | null;
  assignees: TeamMember[];
  items: WorkItem[];
};

export function sortCardTasks(tasks: CardTask[]) {
  const today = todayKey();
  return tasks
    .map((task) => ({ task, summary: summarizeItems(task.items, today) }))
    .sort((a, b) => {
      const doneA = a.summary.health === "done" ? 1 : 0;
      const doneB = b.summary.health === "done" ? 1 : 0;
      const nextA = a.summary.nextDue?.dueDate ?? a.task.dueDate ?? "9999";
      const nextB = b.summary.nextDue?.dueDate ?? b.task.dueDate ?? "9999";
      return (
        doneA - doneB ||
        b.summary.overdue - a.summary.overdue ||
        (b.summary.counts["changes-requested"] ?? 0) -
          (a.summary.counts["changes-requested"] ?? 0) ||
        nextA.localeCompare(nextB)
      );
    });
}

export function TaskCard({
  task,
  summary,
  statuses,
  leading,
  menu,
}: {
  task: CardTask;
  summary: ItemSummary;
  statuses: ItemStatus[];
  leading?: ReactNode;
  menu?: ReactNode;
}) {
  const today = todayKey();
  const hasItems = summary.total > 0;
  const nextDue = summary.nextDue?.dueDate ?? (isItemDone(task.manualStatus) ? null : task.dueDate);
  const taskLate = !hasItems && task.dueDate && task.dueDate < today && !isItemDone(task.manualStatus);
  const lateCount = hasItems ? summary.overdue : taskLate ? 1 : 0;
  const allDone = hasItems ? summary.done === summary.total : isItemDone(task.manualStatus);

  return (
    <article className="relative flex flex-col rounded-xl border border-[var(--border)] bg-[var(--card)] transition duration-200 ease-out hover:border-[var(--foreground)]/30 motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-[0_10px_24px_-14px_rgb(30_16_48/0.45)]">
      <Link
        href={task.href}
        data-motion="none"
        className="flex flex-1 flex-col gap-3 rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ring)]"
      >
        <div className="flex items-center gap-3 pr-7">
          {leading}
          <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-[var(--foreground)]">
            {task.title}
          </h3>
        </div>

        {hasItems ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm text-[var(--muted-foreground)]">
              <span>
                <span className="font-medium tabular-nums text-[var(--foreground)]">
                  {summary.done} of {summary.total}
                </span>{" "}
                done
              </span>
              {lateCount > 0 && <DangerPill>{lateCount} late</DangerPill>}
            </div>
            <StatusProgressBar
              counts={summary.counts}
              total={summary.total}
              statuses={statuses}
              className="h-2"
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {task.isResearchLog ? (
              <TonePill tone="idle">Research log</TonePill>
            ) : (
              <TonePill tone={ITEM_STATUS_META[task.manualStatus].tone}>
                {ITEM_STATUS_META[task.manualStatus].label}
              </TonePill>
            )}
            {lateCount > 0 && <DangerPill>Late</DangerPill>}
          </div>
        )}

        <div className="mt-auto flex min-h-[22px] items-center justify-between gap-3 text-sm">
          <span
            className={
              lateCount
                ? "font-medium text-[var(--danger-ink)]"
                : "text-[var(--muted-foreground)]"
            }
          >
            {allDone
              ? hasItems
                ? "Complete"
                : null
              : nextDue
                ? `${summary.nextDue ? "Next due" : "Due"} ${relativeDueLabel(nextDue, today)}`
                : null}
          </span>
          {task.assignees.length > 0 && <AvatarStack members={task.assignees} size={22} />}
        </div>
      </Link>
      {menu && <div className="absolute right-2 top-2.5">{menu}</div>}
    </article>
  );
}

export function CardMenu({
  label,
  actions,
}: {
  label: string;
  actions: Array<{ label: string; onSelect: () => void; danger?: boolean }>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && ref.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-8 z-20 min-w-40 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] py-1 shadow-lg"
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                action.onSelect();
              }}
              className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--muted)] ${
                action.danger ? "text-[var(--danger-ink)]" : "text-[var(--foreground)]"
              }`}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
