"use client";

import { useMemo, useState } from "react";
import {
  canChangeItemStatus,
  isOverdue,
  itemDueLabel,
  todayKey,
  type ItemGroup,
  type ItemStatus,
  type Sprint,
  type WorkItem,
} from "@/lib/project-items";
import { AvatarStack, StatusDot } from "@/app/team-hub/_components/WorkUi";
import { sortItems } from "./ProjectWorkViews";

const DRAG_TYPE = "application/x-understory-item";

type Lane = {
  key: "todo" | "doing" | "review" | "approved" | "done";
  label: string;
  /** --status-<tone> colour family for the lane. */
  tone: string;
  statuses: ItemStatus[];
  /** Status an item gets when it is dropped on this lane. */
  dropStatus: ItemStatus;
};

const LANES: Lane[] = [
  { key: "todo", label: "To do", tone: "idle", statuses: ["planning"], dropStatus: "planning" },
  {
    key: "doing",
    label: "In progress",
    tone: "active",
    statuses: ["production", "changes-requested"],
    dropStatus: "production",
  },
  {
    key: "review",
    label: "Under review",
    tone: "review",
    statuses: ["review", "internal-approved"],
    dropStatus: "review",
  },
  {
    // Client approved, waiting to be scheduled. Social posts only.
    key: "approved",
    label: "Approved",
    tone: "internal",
    statuses: ["external-approved"],
    dropStatus: "external-approved",
  },
  {
    key: "done",
    label: "Done",
    tone: "approved",
    statuses: ["approved", "scheduled", "posted"],
    dropStatus: "approved",
  },
];

/**
 * Kanban board with four lanes. Cards show no status (the lane is the
 * status); the sprint sits top right.
 * Dragging a card to a lane sets that lane's main status.
 */
export function ProjectBoard({
  groups,
  statuses,
  sprints,
  canEdit,
  onMoveStatus,
  onOpenItem,
}: {
  groups: ItemGroup[];
  statuses: ItemStatus[];
  sprints: Sprint[];
  canEdit: boolean;
  onMoveStatus: (item: WorkItem, status: ItemStatus) => void;
  onOpenItem: (item: WorkItem) => void;
}) {
  const [dragging, setDragging] = useState<WorkItem | null>(null);
  const [overLane, setOverLane] = useState<Lane["key"] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const today = todayKey();

  const showGroup = groups.filter((group) => group.items.length).length > 1;
  const groupTitles = useMemo(
    () => new Map(groups.map((group) => [group.taskId, group.taskTitle])),
    [groups],
  );
  const sprintNames = useMemo(
    () => new Map(sprints.map((sprint) => [sprint.id, sprint.name])),
    [sprints],
  );
  const lanes = useMemo(() => {
    const items = groups.flatMap((group) => group.items);
    return LANES.filter(
      // Only social posts have an approved-but-not-scheduled step.
      (lane) => lane.key !== "approved" || statuses.includes(lane.dropStatus),
    ).map((lane) => ({
      lane,
      items: sortItems(
        items.filter((item) => lane.statuses.includes(item.status)),
        today,
      ),
    }));
  }, [groups, statuses, today]);

  function laneTarget(lane: Lane) {
    // Social posts finish in the calendar, so their Done lane takes no drops.
    return statuses.includes(lane.dropStatus) ? lane.dropStatus : null;
  }

  function canDropOn(lane: Lane) {
    const target = laneTarget(lane);
    return Boolean(
      dragging &&
        target &&
        canEdit &&
        !lane.statuses.includes(dragging.status) &&
        canChangeItemStatus(dragging, target),
    );
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-3" role="list" aria-label="Board">
      {lanes.map(({ lane, items }) => {
        const isDone = lane.key === "done";
        const collapsed = isDone && !showDone;
        const droppable = canDropOn(lane);
        const isOver = overLane === lane.key && droppable;
        const target = laneTarget(lane);

        return (
          <section
            key={lane.key}
            role="listitem"
            aria-label={`${lane.label}, ${items.length} items`}
            onDragOver={(event) => {
              if (!droppable) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              if (overLane !== lane.key) setOverLane(lane.key);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setOverLane((current) => (current === lane.key ? null : current));
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              const item = dragging;
              setDragging(null);
              setOverLane(null);
              if (item && droppable && target) onMoveStatus(item, target);
            }}
            className={`flex shrink-0 flex-col self-start rounded-xl p-2 transition ${
              collapsed ? "w-40 flex-none" : "min-w-56 flex-1"
            } ${
              dragging && !droppable && !lane.statuses.includes(dragging.status)
                ? "opacity-50"
                : ""
            }`}
            style={{
              // Slightly see-through so the client's brand backdrop shows.
              backgroundColor: `color-mix(in srgb, var(--status-${lane.tone}-soft) 82%, transparent)`,
              boxShadow: isOver
                ? `inset 0 0 0 2px var(--status-${lane.tone})`
                : droppable
                  ? `inset 0 0 0 1px var(--status-${lane.tone})`
                  : undefined,
            }}
          >
            <header className="flex items-center gap-2 px-1.5 pb-2 pt-1">
              <StatusDot tone={lane.tone} className="size-2.5" />
              <h3
                className="text-sm font-semibold"
                style={{ color: `var(--status-${lane.tone}-ink)` }}
              >
                {lane.label}
              </h3>
              <span
                className="rounded-md bg-[var(--card)] px-1.5 text-xs font-medium tabular-nums"
                style={{ color: `var(--status-${lane.tone}-ink)` }}
              >
                {items.length}
              </span>
              {isDone && items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDone((current) => !current)}
                  className="ml-auto text-sm font-medium hover:underline"
                  style={{ color: `var(--status-${lane.tone}-ink)` }}
                >
                  {showDone ? "Hide" : "Show"}
                </button>
              )}
            </header>

            {collapsed ? (
              droppable ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--muted-foreground)]">
                  Drop here
                </p>
              ) : null
            ) : (
              <ul
                className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto rounded-lg"
                style={{ maxHeight: "65vh" }}
              >
                {items.map((item) => {
                  const late = isOverdue(item, today);
                  const due = itemDueLabel(item, today);
                  const sprintName = item.sprintId ? sprintNames.get(item.sprintId) : null;
                  const groupTitle = showGroup ? groupTitles.get(item.groupId) : null;
                  const movable = canEdit && canChangeItemStatus(item);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        draggable={movable}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(DRAG_TYPE, item.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(item);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOverLane(null);
                        }}
                        onClick={() => onOpenItem(item)}
                        className={`block w-full rounded-xl border border-black/5 bg-[var(--card)] p-3 text-left shadow-xs hover:border-black/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] ${
                          dragging?.id === item.id ? "opacity-40" : ""
                        } ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
                      >
                        <span className="flex items-start gap-2">
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--foreground)]">
                              {item.title}
                            </span>
                            {groupTitle && (
                              <span className="mt-0.5 block truncate text-xs text-[var(--muted-foreground)]">
                                {groupTitle}
                              </span>
                            )}
                          </span>
                          {sprintName && <SprintTag name={sprintName} />}
                        </span>
                        {(due || item.assignees.length > 0) && (
                          <span className="mt-3 flex items-center gap-2">
                            {due && <DueTag label={due} late={late} />}
                            {item.assignees.length > 0 && (
                              <span className="ml-auto">
                                <AvatarStack members={item.assignees} size={22} max={2} />
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
                {!items.length && (
                  <li className="px-1 py-6 text-center text-sm text-[var(--muted-foreground)]">
                    {droppable ? "Drop here" : "Nothing here"}
                  </li>
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The card's sprint, top right. */
function SprintTag({ name }: { name: string }) {
  return (
    <span
      title={`Sprint: ${name}`}
      className="inline-flex max-w-[45%] shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{
        backgroundColor: "color-mix(in srgb, var(--primary) 12%, var(--card))",
        color: "var(--primary)",
      }}
    >
      <svg viewBox="0 0 20 20" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 10a7 7 0 0 1 12-4.9M17 10a7 7 0 0 1-12 4.9" />
        <path d="M15.5 2.5v3h-3M4.5 17.5v-3h3" />
      </svg>
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Due date with a calendar icon; red when late. */
function DueTag({ label, late }: { label: string; late: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${
        late ? "bg-[var(--danger-soft)] text-[var(--danger-ink)]" : "text-[var(--muted-foreground)]"
      }`}
    >
      <svg viewBox="0 0 20 20" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
        <path d="M3 8.5h14M7 3v3M13 3v3" />
      </svg>
      {label}
    </span>
  );
}
