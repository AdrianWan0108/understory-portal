"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ITEM_STATUS_META,
  canChangeItemStatus,
  canScheduleItem,
  formatSprintRange,
  isOverdue,
  relativeDueLabel,
  type ItemStatus,
  type Sprint,
  type WorkItem,
} from "@/lib/project-items";
import { Avatar, DangerPill, StatusDot } from "@/app/team-hub/_components/WorkUi";
import { projectInputClass } from "@/lib/project-client-theme";

export function ItemDrawer({
  item,
  groupTitle,
  statuses,
  canEdit,
  onClose,
  onSaveStatus,
  onSaveDates,
  sprints = [],
  sprintsAvailable = false,
  onSaveSprint,
}: {
  item: WorkItem | null;
  groupTitle: string;
  statuses: ItemStatus[];
  canEdit: boolean;
  onClose: () => void;
  onSaveStatus: (item: WorkItem, status: ItemStatus) => Promise<void>;
  onSaveDates: (item: WorkItem, start: string | null, due: string | null) => Promise<void>;
  sprints?: Sprint[];
  sprintsAvailable?: boolean;
  onSaveSprint?: (item: WorkItem, sprintId: string | null) => Promise<void>;
}) {
  // The parent keys this component by item id, so drafts start fresh for
  // every item without syncing state in an effect.
  const [startDraft, setStartDraft] = useState(item?.startDate ?? "");
  const [dueDraft, setDueDraft] = useState(item?.dueDate ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;

  const statusEditable = canEdit && canChangeItemStatus(item);
  const datesEditable = canEdit && canScheduleItem(item);
  const datesChanged =
    (startDraft || null) !== item.startDate || (dueDraft || null) !== item.dueDate;

  async function run(action: () => Promise<void>) {
    setIsSaving(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Close item"
        onClick={onClose}
        className="fixed inset-0 z-[90] bg-black/10"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-drawer-title"
        className="fixed inset-y-0 right-0 z-[95] flex w-full max-w-sm flex-col border-l border-[var(--border)] bg-[var(--card)] shadow-xl"
      >
        <header className="flex items-start gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-[var(--muted-foreground)]">{groupTitle}</p>
            <h2
              id="item-drawer-title"
              className="mt-0.5 text-base font-semibold text-[var(--foreground)]"
            >
              {item.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-md text-lg text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
          >
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger-ink)]"
            >
              {error}
            </p>
          )}

          <section>
            <h3 className="text-xs font-medium text-[var(--muted-foreground)]">Status</h3>
            <div className="mt-2 grid gap-1">
              {statuses.map((status) => {
                const meta = ITEM_STATUS_META[status];
                const active = status === item.status;
                const allowed = statusEditable && canChangeItemStatus(item, status);
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={!allowed || active || isSaving}
                    onClick={() => void run(() => onSaveStatus(item, status))}
                    className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition ${
                      active
                        ? "font-semibold text-[var(--foreground)]"
                        : allowed
                          ? "text-[var(--foreground)] hover:bg-[var(--muted)]"
                          : "text-[var(--muted-foreground)] opacity-60"
                    }`}
                    style={active ? { backgroundColor: `var(--status-${meta.tone}-soft)` } : undefined}
                  >
                    <StatusDot tone={meta.tone} />
                    <span className="flex-1">{meta.label}</span>
                    {active && <span className="text-xs">Current</span>}
                  </button>
                );
              })}
            </div>
            {item.source === "tasks" && (
              <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                Scheduling and posting are confirmed in the content calendar.
              </p>
            )}
            {item.source === "website_tasks" && (
              <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                Website tasks are updated in the website workspace.
              </p>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-[var(--muted-foreground)]">Dates</h3>
              {isOverdue(item) && item.dueDate && (
                <DangerPill>{relativeDueLabel(item.dueDate)}</DangerPill>
              )}
            </div>
            {datesEditable ? (
              <form
                className="mt-2 grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (startDraft && dueDraft && startDraft > dueDraft) {
                    setError("The start date must be on or before the due date.");
                    return;
                  }
                  void run(() => onSaveDates(item, startDraft || null, dueDraft || null));
                }}
              >
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-[var(--muted-foreground)]">
                    Start
                    <input
                      type="date"
                      value={startDraft}
                      max={dueDraft || undefined}
                      onChange={(event) => setStartDraft(event.target.value)}
                      className={`mt-1 ${projectInputClass}`}
                    />
                  </label>
                  <label className="text-xs text-[var(--muted-foreground)]">
                    Due
                    <input
                      type="date"
                      value={dueDraft}
                      min={startDraft || undefined}
                      onChange={(event) => setDueDraft(event.target.value)}
                      className={`mt-1 ${projectInputClass}`}
                    />
                  </label>
                </div>
                {datesChanged && (
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="justify-self-start rounded-md bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] disabled:opacity-50"
                  >
                    {isSaving ? "Saving…" : "Save dates"}
                  </button>
                )}
              </form>
            ) : (
              <p className="mt-2 text-sm text-[var(--foreground)]">
                {item.dueDate
                  ? `${item.startDate ? `${item.startDate} → ` : "Due "}${item.dueDate}`
                  : "No dates"}
              </p>
            )}
          </section>

          {sprintsAvailable && onSaveSprint && (
            <section>
              <h3 className="text-xs font-medium text-[var(--muted-foreground)]">Sprint</h3>
              <select
                value={item.sprintId ?? ""}
                disabled={!canEdit || isSaving}
                onChange={(event) =>
                  void run(() => onSaveSprint(item, event.target.value || null))
                }
                aria-label="Sprint"
                className={`mt-2 ${projectInputClass}`}
              >
                <option value="">Backlog (no sprint)</option>
                {sprints.map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.name} · {formatSprintRange(sprint)}
                  </option>
                ))}
              </select>
            </section>
          )}

          <section>
            <h3 className="text-xs font-medium text-[var(--muted-foreground)]">People</h3>
            {item.assignees.length ? (
              <ul className="mt-2 space-y-2">
                {item.assignees.map((member) => (
                  <li key={member.team_username} className="flex items-center gap-2 text-sm">
                    <Avatar member={member} size={24} />
                    {member.full_name}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">Unassigned</p>
            )}
          </section>
        </div>

        <footer className="border-t border-[var(--border)] px-5 py-3">
          <Link
            href={item.href}
            className="text-sm font-medium text-[var(--foreground)] underline-offset-4 hover:underline"
          >
            Open in workspace →
          </Link>
        </footer>
      </aside>
    </>
  );
}
