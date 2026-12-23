"use client";

import { useMemo, useState } from "react";
import {
  ITEM_STATUS_META,
  canChangeItemStatus,
  isOverdue,
  itemDueLabel,
  todayKey,
  type ItemGroup,
  type ItemStatus,
  type Sprint,
  type WorkItem,
} from "@/lib/project-items";
import { AvatarStack, DangerPill, StatusDot, TonePill } from "@/app/team-hub/_components/WorkUi";
import { sortItems } from "./ProjectWorkViews";

const DRAG_TYPE = "application/x-understory-item";

type Lane = {
  key: "todo" | "doing" | "review" | "done";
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
    label: "In review",
    tone: "review",
    statuses: ["review", "internal-approved", "external-approved"],
    dropStatus: "review",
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
 * Kanban board with four lanes. Detailed statuses (changes requested,
 * scheduled…) show as a small tag on the card instead of their own column.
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
    return LANES.map((lane) => ({
      lane,
      items: sortItems(
        items.filter((item) => lane.statuses.includes(item.status)),
        today,
      ),
    }));
  }, [groups, today]);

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
              collapsed ? "w-44 flex-none" : "min-w-64 flex-1"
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
                  const showStatusTag = item.status !== lane.dropStatus;
                  const meta = [
                    showGroup ? groupTitles.get(item.groupId) : null,
                    sprintName,
                  ].filter(Boolean);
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
                        className={`block w-full rounded-lg border border-black/5 bg-[var(--card)] px-3 py-2.5 text-left shadow-xs hover:border-black/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] ${
                          dragging?.id === item.id ? "opacity-40" : ""
                        } ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
                      >
                        <span className="block text-sm leading-snug text-[var(--foreground)]">
                          {item.title}
                        </span>
                        {meta.length > 0 && (
                          <span className="mt-1 block truncate text-sm text-[var(--muted-foreground)]">
                            {meta.join(" · ")}
                          </span>
                        )}
                        {(showStatusTag || due || item.assignees.length > 0) && (
                          <span className="mt-2 flex items-center gap-2">
                            {showStatusTag && (
                              <TonePill tone={ITEM_STATUS_META[item.status].tone}>
                                {ITEM_STATUS_META[item.status].label}
                              </TonePill>
                            )}
                            {due &&
                              (late ? (
                                <DangerPill>{due}</DangerPill>
                              ) : (
                                <span className="text-xs text-[var(--muted-foreground)]">{due}</span>
                              ))}
                            {item.assignees.length > 0 && (
                              <span className="ml-auto">
                                <AvatarStack members={item.assignees} size={20} max={2} />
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
