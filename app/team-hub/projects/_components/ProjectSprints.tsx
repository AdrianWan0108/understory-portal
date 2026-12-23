"use client";

import { useMemo, useState } from "react";
import {
  ITEM_STATUS_META,
  SPRINTS_MIGRATION,
  addDays,
  daysBetween,
  formatSprintRange,
  isItemDone,
  isOverdue,
  itemDueLabel,
  sprintState,
  summarizeItems,
  todayKey,
  type ItemGroup,
  type ItemStatus,
  type Sprint,
  type SprintState,
  type WorkItem,
} from "@/lib/project-items";
import {
  AvatarStack,
  EmptyState,
  StatusDot,
  StatusProgressBar,
  TonePill,
} from "@/app/team-hub/_components/WorkUi";
import { CardMenu, sortItems } from "./ProjectWorkViews";

const BACKLOG = "backlog";

const STATE_TONE: Record<SprintState, string> = {
  active: "active",
  upcoming: "idle",
  past: "done",
};

function stateLabel(sprint: Sprint, today: string) {
  const state = sprintState(sprint, today);
  if (state === "active") {
    const left = daysBetween(today, sprint.endDate);
    return left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`;
  }
  if (state === "upcoming") {
    const until = daysBetween(today, sprint.startDate);
    return until === 1 ? "Starts tomorrow" : `Starts in ${until} days`;
  }
  return "Finished";
}

/* ---------- the strip: every sprint on one time axis ---------- */

function SprintStrip({
  sprints,
  itemsBySprint,
  statuses,
  today,
}: {
  sprints: Sprint[];
  itemsBySprint: Map<string, WorkItem[]>;
  statuses: ItemStatus[];
  today: string;
}) {
  const first = sprints[0].startDate < addDays(today, -7) ? sprints[0].startDate : addDays(today, -7);
  const lastEnd = sprints.at(-1)!.endDate;
  const last = lastEnd > addDays(today, 14) ? lastEnd : addDays(today, 14);
  const span = daysBetween(first, last) + 1;
  const percent = (value: string) => (daysBetween(first, value) / span) * 100;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
      <div className="relative h-[72px] overflow-hidden">
        {sprints.map((sprint) => {
          const state = sprintState(sprint, today);
          const items = itemsBySprint.get(sprint.id) ?? [];
          const summary = summarizeItems(items, today);
          return (
            <button
              key={sprint.id}
              type="button"
              onClick={() =>
                document
                  .getElementById(`sprint-${sprint.id}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              title={`${sprint.name} · ${formatSprintRange(sprint)}`}
              className={`absolute inset-y-0 flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border px-2.5 py-2 text-left transition hover:border-[var(--foreground)]/40 ${
                state === "active"
                  ? "border-[var(--foreground)]/30 bg-[var(--muted)]"
                  : state === "upcoming"
                    ? "border-dashed border-[var(--border)] bg-[var(--card)]"
                    : "border-[var(--border)] bg-[var(--muted)]/30 opacity-70"
              }`}
              style={{
                left: `calc(${percent(sprint.startDate)}% + 2px)`,
                width: `calc(${((daysBetween(sprint.startDate, sprint.endDate) + 1) / span) * 100}% - 4px)`,
              }}
            >
              <span className="truncate text-xs font-semibold text-[var(--foreground)]">
                {sprint.name}
              </span>
              <span className="truncate text-[11px] text-[var(--muted-foreground)]">
                {formatSprintRange(sprint)}
                {summary.total ? ` · ${summary.done}/${summary.total}` : ""}
              </span>
              <StatusProgressBar counts={summary.counts} total={summary.total} statuses={statuses} />
            </button>
          );
        })}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-[var(--danger)]"
          style={{ left: `${percent(today) + 50 / span}%` }}
        />
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-[var(--muted-foreground)]">
        <span className="absolute -translate-x-1/2 font-medium text-[var(--danger-ink)]" style={{ left: `${percent(today) + 50 / span}%` }}>
          Today
        </span>
      </div>
    </div>
  );
}

/* ---------- the view ---------- */

export function ProjectSprints({
  available,
  sprints,
  groups,
  statuses,
  divisionLabel,
  canEdit,
  onOpenItem,
  onMoveToSprint,
  onCreateSprint,
  onEditSprint,
  onDeleteSprint,
}: {
  available: boolean;
  sprints: Sprint[];
  groups: ItemGroup[];
  statuses: ItemStatus[];
  divisionLabel: string;
  canEdit: boolean;
  onOpenItem: (item: WorkItem) => void;
  onMoveToSprint: (items: WorkItem[], sprintId: string | null) => void;
  onCreateSprint: () => void;
  onEditSprint: (sprint: Sprint) => void;
  onDeleteSprint: (sprint: Sprint) => void;
}) {
  const today = todayKey();
  const [showPast, setShowPast] = useState(false);
  const [dragging, setDragging] = useState<WorkItem | null>(null);
  const [overSection, setOverSection] = useState<string | null>(null);

  const groupTitles = useMemo(
    () => new Map(groups.map((group) => [group.taskId, group.taskTitle])),
    [groups],
  );
  const allItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const itemsBySprint = useMemo(() => {
    const known = new Set(sprints.map((sprint) => sprint.id));
    const map = new Map<string, WorkItem[]>();
    for (const item of allItems) {
      const key = item.sprintId && known.has(item.sprintId) ? item.sprintId : BACKLOG;
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [allItems, sprints]);

  if (!available) {
    return (
      <EmptyState title="Sprints need a database update.">
        Apply <code className="rounded bg-[var(--muted)] px-1">{SPRINTS_MIGRATION}</code> in
        Supabase, then reload this page.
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
              className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)]"
            >
              + New sprint
            </button>
          ) : undefined
        }
      >
        A sprint is a fixed stretch of time, usually two weeks, with a goal and the items
        the team commits to finishing in it.
      </EmptyState>
    );
  }

  const active = sprints.filter((sprint) => sprintState(sprint, today) === "active");
  const upcoming = sprints.filter((sprint) => sprintState(sprint, today) === "upcoming");
  const past = sprints
    .filter((sprint) => sprintState(sprint, today) === "past")
    .reverse();

  function dropProps(sectionId: string) {
    const sprintId = sectionId === BACKLOG ? null : sectionId;
    const droppable = Boolean(canEdit && dragging && (dragging.sprintId ?? null) !== sprintId);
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
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setOverSection((current) => (current === sectionId ? null : current));
          }
        },
        onDrop: (event: React.DragEvent) => {
          event.preventDefault();
          const item = dragging;
          setDragging(null);
          setOverSection(null);
          if (item && droppable) onMoveToSprint([item], sprintId);
        },
      },
    };
  }

  function renderRows(items: WorkItem[], emptyText: string) {
    if (!items.length) {
      return <p className="px-4 py-4 text-sm text-[var(--muted-foreground)]">{emptyText}</p>;
    }
    return (
      <ul className="divide-y divide-[var(--border)]/60">
        {sortItems(items, today).map((item) => {
          const late = isOverdue(item, today);
          return (
            <li key={item.id}>
              <button
                type="button"
                draggable={canEdit}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", item.title);
                  event.dataTransfer.effectAllowed = "move";
                  setDragging(item);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOverSection(null);
                }}
                onClick={() => onOpenItem(item)}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--muted)]/40 ${
                  dragging?.id === item.id ? "opacity-40" : ""
                } ${canEdit ? "cursor-grab active:cursor-grabbing" : ""}`}
              >
                <StatusDot tone={ITEM_STATUS_META[item.status].tone} />
                <span
                  className={`min-w-0 flex-1 truncate text-sm ${
                    isItemDone(item.status)
                      ? "text-[var(--muted-foreground)]"
                      : "text-[var(--foreground)]"
                  }`}
                >
                  {item.title}
                </span>
                <span className="hidden w-44 shrink-0 truncate text-xs text-[var(--muted-foreground)] md:block">
                  {groupTitles.get(item.groupId)}
                </span>
                <span className="hidden w-40 shrink-0 sm:block">
                  <TonePill tone={ITEM_STATUS_META[item.status].tone}>
                    {ITEM_STATUS_META[item.status].label}
                  </TonePill>
                </span>
                <span className="w-12 shrink-0">
                  <AvatarStack members={item.assignees} size={20} max={2} />
                </span>
                <span
                  className={`w-24 shrink-0 text-right text-xs tabular-nums ${
                    late ? "font-semibold text-[var(--danger-ink)]" : "text-[var(--muted-foreground)]"
                  }`}
                >
                  {itemDueLabel(item, today) ?? "—"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  function renderSprint(sprint: Sprint) {
    const items = itemsBySprint.get(sprint.id) ?? [];
    const summary = summarizeItems(items, today);
    const state = sprintState(sprint, today);
    const { droppable, isOver, handlers } = dropProps(sprint.id);
    // Open items due inside this sprint's dates that are still in the
    // backlog: the obvious candidates to plan in.
    const suggested =
      state === "past"
        ? []
        : (itemsBySprint.get(BACKLOG) ?? []).filter(
            (item) =>
              item.dueDate &&
              !isItemDone(item.status) &&
              item.dueDate >= sprint.startDate &&
              item.dueDate <= sprint.endDate,
          );

    return (
      <section
        key={sprint.id}
        id={`sprint-${sprint.id}`}
        aria-label={sprint.name}
        {...handlers}
        className={`scroll-mt-6 rounded-xl border bg-[var(--card)] transition-colors ${
          isOver
            ? "border-[var(--foreground)]/40 bg-[var(--muted)]/50"
            : droppable
              ? "border-dashed border-[var(--foreground)]/25"
              : "border-[var(--border)]"
        }`}
        style={state === "active" ? { boxShadow: "inset 3px 0 0 var(--status-active)" } : undefined}
      >
        <header className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[var(--foreground)]">{sprint.name}</h3>
              <span className="text-sm text-[var(--muted-foreground)]">{formatSprintRange(sprint)}</span>
              <TonePill tone={STATE_TONE[state]}>{stateLabel(sprint, today)}</TonePill>
            </div>
            {sprint.goal && (
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                <span className="font-medium text-[var(--foreground)]">Goal:</span> {sprint.goal}
              </p>
            )}
          </div>
          <div className="flex w-56 flex-col gap-1.5 pt-1">
            <div className="flex justify-between text-xs text-[var(--muted-foreground)]">
              <span>
                <span className="font-semibold tabular-nums text-[var(--foreground)]">
                  {summary.done}/{summary.total}
                </span>{" "}
                done
              </span>
              {summary.overdue > 0 && (
                <span className="font-semibold text-[var(--danger-ink)]">{summary.overdue} late</span>
              )}
            </div>
            <StatusProgressBar counts={summary.counts} total={summary.total} statuses={statuses} />
          </div>
          {canEdit && (
            <CardMenu
              label={`Actions for ${sprint.name}`}
              actions={[
                { label: "Edit sprint…", onSelect: () => onEditSprint(sprint) },
                { label: "Delete sprint…", danger: true, onSelect: () => onDeleteSprint(sprint) },
              ]}
            />
          )}
        </header>
        {canEdit && suggested.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--warning-soft)] px-4 py-2 text-sm text-[var(--warning-ink)]">
            <span>
              {suggested.length} backlog item{suggested.length === 1 ? " is" : "s are"} due during
              this sprint.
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
        {renderRows(
          items,
          droppable ? "Drop an item here." : `No ${divisionLabel.toLowerCase()} items in this sprint.`,
        )}
      </section>
    );
  }

  const backlog = itemsBySprint.get(BACKLOG) ?? [];
  const backlogDrop = dropProps(BACKLOG);

  return (
    <div className="space-y-4">
      <SprintStrip
        sprints={sprints}
        itemsBySprint={itemsBySprint}
        statuses={statuses}
        today={today}
      />

      {active.map(renderSprint)}
      {upcoming.map(renderSprint)}

      <section
        aria-label="Backlog"
        {...backlogDrop.handlers}
        className={`rounded-xl border bg-[var(--card)] transition-colors ${
          backlogDrop.isOver
            ? "border-[var(--foreground)]/40 bg-[var(--muted)]/50"
            : backlogDrop.droppable
              ? "border-dashed border-[var(--foreground)]/25"
              : "border-[var(--border)]"
        }`}
      >
        <header className="flex items-baseline gap-2 border-b border-[var(--border)] px-4 py-3">
          <h3 className="text-base font-semibold text-[var(--foreground)]">Backlog</h3>
          <span className="text-sm text-[var(--muted-foreground)]">
            {backlog.length} not in a sprint
          </span>
        </header>
        {renderRows(backlog, "Every item is planned into a sprint.")}
      </section>

      {past.length > 0 && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setShowPast((current) => !current)}
            className="text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            {showPast ? "Hide" : "Show"} {past.length} finished sprint{past.length === 1 ? "" : "s"}
          </button>
          {showPast && past.map(renderSprint)}
        </div>
      )}
    </div>
  );
}
