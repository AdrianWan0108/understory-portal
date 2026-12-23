"use client";

import Link from "next/link";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ITEM_STATUS_META,
  addDays,
  canScheduleItem,
  daysBetween,
  isOverdue,
  itemDueLabel,
  parseDateKey,
  relativeDueLabel,
  sprintState,
  todayKey,
  type ItemGroup,
  type Sprint,
  type WorkItem,
} from "@/lib/project-items";
import { Avatar, StatusDot } from "@/app/team-hub/_components/WorkUi";

export type TimelineScale = "day" | "week" | "month";

export type TimelineHandle = {
  scrollToToday: () => void;
  shift: (direction: -1 | 1) => void;
};

const DAY_WIDTH: Record<TimelineScale, number> = { day: 34, week: 14, month: 4 };
const LABEL_WIDTH = 300;
const ROW_HEIGHT = 36;
const GROUP_ROW_HEIGHT = 34;

type DragState = {
  itemId: string;
  mode: "move" | "start" | "end";
  pointerX: number;
  originalStart: string;
  originalDue: string;
  deltaDays: number;
};

function itemSpan(item: WorkItem) {
  if (!item.dueDate) return null;
  const start =
    item.startDate && item.startDate <= item.dueDate ? item.startDate : item.dueDate;
  return { start, due: item.dueDate };
}

function monthLabel(value: string, withYear = false) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(parseDateKey(value));
}

export const ProjectTimeline = forwardRef<
  TimelineHandle,
  {
    groups: ItemGroup[];
    sprints?: Sprint[];
    scale: TimelineScale;
    canEdit: boolean;
    onMoveItem: (item: WorkItem, startDate: string, dueDate: string) => void;
    onOpenItem: (item: WorkItem) => void;
  }
>(function ProjectTimeline(
  { groups, sprints = [], scale, canEdit, onMoveItem, onOpenItem },
  ref,
) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const today = todayKey();
  const dayWidth = DAY_WIDTH[scale];

  const scheduledItems = useMemo(
    () => groups.flatMap((group) => group.items).filter((item) => item.dueDate),
    [groups],
  );

  // The visible range always contains today and every scheduled item, with
  // breathing room on both sides.
  const range = useMemo(() => {
    let first = addDays(today, -14);
    let last = addDays(today, scale === "day" ? 45 : 120);
    for (const item of scheduledItems) {
      const span = itemSpan(item)!;
      if (span.start < first) first = span.start;
      if (span.due > last) last = span.due;
    }
    const padding = scale === "month" ? 30 : 7;
    first = addDays(first, -padding);
    last = addDays(last, padding);
    // Start on a Monday so week columns line up.
    const weekday = (parseDateKey(first).getDay() + 6) % 7;
    first = addDays(first, -weekday);
    return { first, days: daysBetween(first, last) + 1 };
  }, [scale, scheduledItems, today]);

  const trackWidth = range.days * dayWidth;
  const offsetFor = useCallback(
    (value: string) => daysBetween(range.first, value) * dayWidth,
    [dayWidth, range.first],
  );

  const scrollToDate = useCallback(
    (value: string, behavior: ScrollBehavior = "smooth") => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const visibleTrack = scroller.clientWidth - LABEL_WIDTH;
      scroller.scrollTo({
        left: Math.max(offsetFor(value) - visibleTrack * 0.3, 0),
        behavior,
      });
    },
    [offsetFor],
  );

  useImperativeHandle(
    ref,
    () => ({
      scrollToToday: () => scrollToDate(today),
      shift: (direction) => {
        const scroller = scrollerRef.current;
        if (!scroller) return;
        scroller.scrollBy({
          left: direction * (scroller.clientWidth - LABEL_WIDTH) * 0.7,
          behavior: "smooth",
        });
      },
    }),
    [scrollToDate, today],
  );

  // On first render and scale change, show today — unless nothing is
  // scheduled near today, in which case jump to the nearest open item so the
  // chart never opens on empty rows.
  useEffect(() => {
    const openItems = scheduledItems.filter(
      (item) => !ITEM_STATUS_META[item.status].done,
    );
    const windowDays = scale === "day" ? 21 : 60;
    const nearToday = openItems.some(
      (item) => Math.abs(daysBetween(today, item.dueDate!)) <= windowDays,
    );
    if (nearToday || !openItems.length) {
      scrollToDate(today, "auto");
      return;
    }
    const nearest = [...openItems].sort(
      (a, b) =>
        Math.abs(daysBetween(today, a.dueDate!)) -
        Math.abs(daysBetween(today, b.dueDate!)),
    )[0];
    scrollToDate(itemSpan(nearest)!.start, "auto");
    // Only on mount / scale change: re-centring on every data refresh would
    // fight the user's own scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale]);

  /* ---------- drag to reschedule ---------- */

  function beginDrag(
    event: React.PointerEvent<HTMLElement>,
    item: WorkItem,
    mode: DragState["mode"],
  ) {
    if (!canEdit || !canScheduleItem(item) || event.button !== 0) return;
    const span = itemSpan(item);
    if (!span) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const next: DragState = {
      itemId: item.id,
      mode,
      pointerX: event.clientX,
      originalStart: span.start,
      originalDue: span.due,
      deltaDays: 0,
    };
    dragRef.current = next;
    setDrag(next);
  }

  function continueDrag(event: React.PointerEvent<HTMLElement>) {
    const current = dragRef.current;
    if (!current) return;
    const deltaDays = Math.round((event.clientX - current.pointerX) / dayWidth);
    if (deltaDays === current.deltaDays) return;
    const next = { ...current, deltaDays };
    dragRef.current = next;
    setDrag(next);
  }

  function draggedSpan(state: DragState) {
    let start = state.originalStart;
    let due = state.originalDue;
    if (state.mode === "move" || state.mode === "start") {
      start = addDays(start, state.deltaDays);
    }
    if (state.mode === "move" || state.mode === "end") {
      due = addDays(due, state.deltaDays);
    }
    if (start > due) {
      if (state.mode === "start") start = due;
      else due = start;
    }
    return { start, due };
  }

  function endDrag(item: WorkItem) {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!current) return;
    if (current.deltaDays === 0) {
      onOpenItem(item);
      return;
    }
    const { start, due } = draggedSpan(current);
    onMoveItem(item, start, due);
  }

  /* ---------- header ---------- */

  const header = useMemo(() => {
    const top: Array<{ key: string; left: number; width: number; label: string }> = [];
    const bottom: Array<{
      key: string;
      left: number;
      width: number;
      label: string;
      isToday?: boolean;
      isWeekend?: boolean;
    }> = [];

    let segmentStart = 0;
    for (let index = 0; index <= range.days; index += 1) {
      const value = addDays(range.first, index);
      const date = parseDateKey(value);
      const boundary =
        index === range.days ||
        (scale === "month" ? date.getMonth() === 0 && date.getDate() === 1 : date.getDate() === 1);
      if (boundary && index > segmentStart) {
        const segmentValue = addDays(range.first, segmentStart);
        top.push({
          key: `top-${segmentValue}`,
          left: segmentStart * dayWidth,
          width: (index - segmentStart) * dayWidth,
          label:
            scale === "month"
              ? String(parseDateKey(segmentValue).getFullYear())
              : monthLabel(segmentValue, parseDateKey(segmentValue).getMonth() === 0),
        });
        segmentStart = index;
      }
      if (index === range.days) break;

      if (scale === "day") {
        const weekday = date.getDay();
        bottom.push({
          key: value,
          left: index * dayWidth,
          width: dayWidth,
          label: String(date.getDate()),
          isToday: value === today,
          isWeekend: weekday === 0 || weekday === 6,
        });
      } else if (scale === "week" && index % 7 === 0) {
        bottom.push({
          key: value,
          left: index * dayWidth,
          width: dayWidth * 7,
          label: String(date.getDate()),
        });
      } else if (scale === "month" && date.getDate() === 1) {
        const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
        bottom.push({
          key: value,
          left: index * dayWidth,
          width: dayWidth * daysInMonth,
          label: monthLabel(value),
        });
      }
    }
    return { top, bottom };
  }, [dayWidth, range.days, range.first, scale, today]);

  const weekendStripes = useMemo(() => {
    if (scale !== "day") return [];
    return header.bottom.filter((cell) => cell.isWeekend);
  }, [header.bottom, scale]);

  const todayOffset = offsetFor(today) + dayWidth / 2;
  const SPRINT_ROW = 22;
  const headerHeight = 48 + (sprints.length ? SPRINT_ROW : 0);
  const sprintBands = sprints
    .filter((sprint) => sprint.endDate >= range.first)
    .map((sprint) => ({
      sprint,
      left: Math.max(offsetFor(sprint.startDate), 0),
      right: offsetFor(sprint.endDate) + dayWidth,
      state: sprintState(sprint, today),
    }));

  /* ---------- rows ---------- */

  function toggleGroup(taskId: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  function renderBar(item: WorkItem) {
    const span =
      drag && drag.itemId === item.id ? draggedSpan(drag) : itemSpan(item);
    if (!span) {
      return (
        <button
          type="button"
          onClick={() => onOpenItem(item)}
          className="sticky ml-2 rounded-md border border-dashed border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)] hover:border-[var(--foreground)] hover:text-[var(--foreground)]"
          style={{ left: LABEL_WIDTH + 8 }}
        >
          {canScheduleItem(item) ? "No date · set dates" : "No date"}
        </button>
      );
    }
    const meta = ITEM_STATUS_META[item.status];
    const late = isOverdue(item, today);
    const left = offsetFor(span.start);
    const width = Math.max((daysBetween(span.start, span.due) + 1) * dayWidth, 10);
    const editable = canEdit && canScheduleItem(item);
    const isDragging = drag?.itemId === item.id;
    const showInsideLabel = width > 90;

    return (
      <div
        className="absolute top-1/2 flex -translate-y-1/2 items-center"
        style={{ left }}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={`${item.title}, ${meta.label}, due ${span.due}`}
          onPointerDown={(event) => beginDrag(event, item, "move")}
          onPointerMove={continueDrag}
          onPointerUp={() => endDrag(item)}
          onPointerCancel={() => {
            dragRef.current = null;
            setDrag(null);
          }}
          onClick={(event) => {
            // Keyboard activation and read-only bars; pointer clicks are
            // handled in endDrag so a drag never also opens the editor.
            if (!editable || event.detail === 0) onOpenItem(item);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onOpenItem(item);
            }
          }}
          className={`group/bar relative flex h-6 items-center overflow-hidden rounded-md text-xs font-medium text-white shadow-sm transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
            editable ? (isDragging ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer"
          } ${late ? "ring-2 ring-[var(--danger)] ring-offset-1" : ""} ${
            isDragging ? "shadow-md" : ""
          }`}
          style={{
            width,
            backgroundColor: `var(--status-${meta.tone})`,
            touchAction: "none",
          }}
        >
          {editable && (
            <span
              aria-hidden="true"
              onPointerDown={(event) => beginDrag(event, item, "start")}
              className="absolute inset-y-0 left-0 w-2 cursor-ew-resize opacity-0 group-hover/bar:bg-black/15 group-hover/bar:opacity-100"
            />
          )}
          {showInsideLabel && (
            <span className="truncate px-2">{item.title}</span>
          )}
          {editable && (
            <span
              aria-hidden="true"
              onPointerDown={(event) => beginDrag(event, item, "end")}
              className="absolute inset-y-0 right-0 w-2 cursor-ew-resize opacity-0 group-hover/bar:bg-black/15 group-hover/bar:opacity-100"
            />
          )}
        </div>
        {late && (
          <span className="ml-1.5 whitespace-nowrap text-xs font-semibold text-[var(--danger-ink)]">
            {relativeDueLabel(item.dueDate!, today)}
          </span>
        )}
        {isDragging && drag && (
          <span className="ml-1.5 whitespace-nowrap rounded bg-[var(--foreground)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--background)]">
            {span.start === span.due ? span.due : `${span.start} → ${span.due}`}
          </span>
        )}
      </div>
    );
  }

  const stickyLabel =
    "sticky left-0 z-10 flex shrink-0 items-center border-r border-[var(--border)] bg-[var(--card)]";

  return (
    <div
      ref={scrollerRef}
      className="relative max-h-[70vh] overflow-auto rounded-xl border border-[var(--border)] bg-[var(--card)]"
      style={{ overscrollBehaviorX: "contain" }}
    >
      <div className="relative" style={{ width: LABEL_WIDTH + trackWidth }}>
        {/* Header */}
        <div className="sticky top-0 z-20 flex border-b border-[var(--border)] bg-[var(--card)]">
          <div
            className={`${stickyLabel} z-30 px-3 text-xs font-medium text-[var(--muted-foreground)]`}
            style={{ width: LABEL_WIDTH, height: headerHeight }}
          >
            Item
          </div>
          <div className="relative" style={{ width: trackWidth, height: headerHeight }}>
            {sprintBands.map(({ sprint, left, right, state }) => (
              <div
                key={sprint.id}
                title={`${sprint.name}${sprint.goal ? ` — ${sprint.goal}` : ""}`}
                className={`absolute top-0.5 flex items-center overflow-hidden rounded px-2 text-[11px] font-medium ${
                  state === "active"
                    ? "bg-[var(--status-active-soft)] text-[var(--status-active-ink)]"
                    : state === "upcoming"
                      ? "border border-dashed border-[var(--border)] text-[var(--muted-foreground)]"
                      : "bg-[var(--muted)] text-[var(--muted-foreground)]"
                }`}
                style={{ left: left + 1, width: right - left - 2, height: SPRINT_ROW - 4 }}
              >
                <span className="sticky truncate" style={{ left: LABEL_WIDTH + 8 }}>
                  {sprint.name}
                </span>
              </div>
            ))}
            {header.top.map((cell) => (
              <div
                key={cell.key}
                className="absolute h-6 border-l border-[var(--border)] px-2 pt-1 text-xs font-semibold text-[var(--foreground)]"
                style={{ left: cell.left, width: cell.width, top: headerHeight - 48 }}
              >
                <span className="sticky" style={{ left: LABEL_WIDTH + 8 }}>
                  {cell.label}
                </span>
              </div>
            ))}
            {header.bottom.map((cell) => (
              <div
                key={cell.key}
                className={`absolute bottom-0 flex h-6 items-center justify-center text-[11px] ${
                  cell.isToday
                    ? "font-semibold text-[var(--danger-ink)]"
                    : cell.isWeekend
                      ? "text-[var(--muted-foreground)]/60"
                      : "text-[var(--muted-foreground)]"
                } ${scale === "day" ? "" : "justify-start border-l border-[var(--border)] pl-1"}`}
                style={{ left: cell.left, width: cell.width }}
              >
                {cell.label}
              </div>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0"
            style={{ left: LABEL_WIDTH, width: trackWidth }}
          >
            {weekendStripes.map((cell) => (
              <div
                key={cell.key}
                className="absolute inset-y-0 bg-[var(--muted)]/50"
                style={{ left: cell.left, width: cell.width }}
              />
            ))}
            {sprintBands.map(({ sprint, left, right }) => (
              <div
                key={sprint.id}
                className="absolute inset-y-0 border-x border-dashed border-[var(--border)]"
                style={{ left, width: right - left }}
              />
            ))}
            <div
              className="absolute inset-y-0 w-px bg-[var(--danger)]"
              style={{ left: todayOffset }}
            />
          </div>

          {groups.map((group) => {
            const isCollapsed = collapsed.has(group.taskId);
            const openCount = group.items.filter(
              (item) => !ITEM_STATUS_META[item.status].done,
            ).length;
            const lateCount = group.items.filter((item) => isOverdue(item, today)).length;
            return (
              <div key={group.taskId} role="rowgroup">
                <div
                  className="relative flex border-b border-[var(--border)] bg-[var(--muted)]/40"
                  style={{ height: GROUP_ROW_HEIGHT }}
                >
                  <div
                    className={`${stickyLabel} gap-2 bg-[var(--muted)] px-2`}
                    style={{ width: LABEL_WIDTH }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.taskId)}
                      aria-expanded={!isCollapsed}
                      aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${group.taskTitle}`}
                      className="flex size-6 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--card)]"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        className={`size-3.5 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="m4 6 4 4 4-4" />
                      </svg>
                    </button>
                    <Link
                      href={group.href}
                      className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--foreground)] hover:underline"
                    >
                      {group.taskTitle}
                    </Link>
                    <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                      {openCount} open
                    </span>
                    {lateCount > 0 && (
                      <span className="shrink-0 text-xs font-semibold text-[var(--danger-ink)]">
                        {lateCount} late
                      </span>
                    )}
                  </div>
                </div>

                {!isCollapsed &&
                  group.items.map((item) => {
                    const late = isOverdue(item, today);
                    return (
                      <div
                        key={item.id}
                        role="row"
                        className="relative flex border-b border-[var(--border)]/60 hover:bg-[var(--muted)]/30"
                        style={{ height: ROW_HEIGHT }}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenItem(item)}
                          className={`${stickyLabel} gap-2 pl-9 pr-3 text-left hover:bg-[var(--muted)]`}
                          style={{ width: LABEL_WIDTH }}
                        >
                          <StatusDot tone={ITEM_STATUS_META[item.status].tone} />
                          <span
                            className={`min-w-0 flex-1 truncate text-sm ${
                              ITEM_STATUS_META[item.status].done
                                ? "text-[var(--muted-foreground)] line-through decoration-[var(--border)]"
                                : "text-[var(--foreground)]"
                            }`}
                          >
                            {item.title}
                          </span>
                          {item.dueDate ? (
                            <span
                              className={`shrink-0 text-xs ${
                                late
                                  ? "font-semibold text-[var(--danger-ink)]"
                                  : "text-[var(--muted-foreground)]"
                              }`}
                            >
                              {itemDueLabel(item, today)}
                            </span>
                          ) : null}
                          {item.assignees[0] ? (
                            <Avatar member={item.assignees[0]} size={20} />
                          ) : (
                            <span
                              title="Unassigned"
                              className="size-5 shrink-0 rounded-full border border-dashed border-[var(--border)]"
                            />
                          )}
                        </button>
                        <div className="relative" style={{ width: trackWidth }}>
                          {renderBar(item)}
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
