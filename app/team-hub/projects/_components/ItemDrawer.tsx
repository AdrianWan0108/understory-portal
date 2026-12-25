"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ITEM_COMMENTS_MIGRATION,
  ITEM_STATUS_META,
  WEBSITE_COLUMNS,
  addItemComment,
  canChangeItemStatus,
  canScheduleItem,
  formatSprintRange,
  isOverdue,
  loadItemComments,
  relativeDueLabel,
  type ItemComment,
  type ItemFieldsPatch,
  type ItemStatus,
  type Sprint,
  type TeamMember,
  type WorkItem,
} from "@/lib/project-items";
import { Avatar, DangerPill } from "@/app/team-hub/_components/WorkUi";

const SOURCE_LABELS: Record<WorkItem["source"], string> = {
  tasks: "Social post",
  division_task_items: "Task item",
  website_tasks: "Website task",
};

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Side panel for one work item. Everything saves as you go: title and notes
 * on blur, status, dates and people on change. Comments sit at the
 * bottom.
 */
export function ItemDrawer({
  item,
  groupTitle,
  statuses,
  canEdit,
  onClose,
  onSaveStatus,
  onSaveDates,
  sprints = [],
  members,
  author,
  onSaveFields,
  onSaveWebsiteColumn,
}: {
  item: WorkItem | null;
  groupTitle: string;
  statuses: ItemStatus[];
  canEdit: boolean;
  onClose: () => void;
  onSaveStatus: (item: WorkItem, status: ItemStatus) => Promise<void>;
  onSaveDates: (item: WorkItem, start: string | null, due: string | null) => Promise<void>;
  sprints?: Sprint[];
  members: TeamMember[];
  /** Name written on new comments. */
  author: string;
  onSaveFields: (item: WorkItem, patch: ItemFieldsPatch) => Promise<void>;
  onSaveWebsiteColumn: (item: WorkItem, column: string) => Promise<void>;
}) {
  // The parent keys this component by item id, so drafts start fresh for
  // every item without syncing state in an effect.
  const [titleDraft, setTitleDraft] = useState(item?.title ?? "");
  const [descriptionDraft, setDescriptionDraft] = useState(item?.description ?? "");
  const [startDraft, setStartDraft] = useState(item?.startDate ?? "");
  const [dueDraft, setDueDraft] = useState(item?.dueDate ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [confirmReedit, setConfirmReedit] = useState(false);

  useEffect(() => {
    if (!item) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !(event.target instanceof HTMLTextAreaElement)) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;
  const current = item;

  const isWebsite = current.source === "website_tasks";
  const websiteColumn = WEBSITE_COLUMNS.find((column) => column.id === current.websiteColumn);
  const tone = isWebsite
    ? (websiteColumn?.tone ?? "idle")
    : ITEM_STATUS_META[current.status].tone;
  const statusLabel = isWebsite
    ? (websiteColumn?.label ?? "No column")
    : ITEM_STATUS_META[current.status].label;
  const datesEditable = canEdit && canScheduleItem(current);
  const hasDescription = current.description !== undefined;
  const late = isOverdue(current) && current.dueDate;
  const sprint = current.sprintId ? sprints.find((entry) => entry.id === current.sprintId) : null;

  async function run(action: () => Promise<void>) {
    setSaveState("saving");
    setError(null);
    try {
      await action();
      setSaveState("saved");
    } catch (caught) {
      setSaveState("error");
      setError(caught instanceof Error ? caught.message : "Could not save.");
    }
  }

  function saveTitle() {
    const next = titleDraft.trim();
    if (!next) {
      setTitleDraft(current.title);
      return;
    }
    if (next !== current.title) void run(() => onSaveFields(current, { title: next }));
  }

  function saveDescription() {
    const next = descriptionDraft.trim();
    if (next !== (current.description ?? "").trim()) {
      void run(() => onSaveFields(current, { description: next || null }));
    }
  }

  function saveDates(start: string, due: string) {
    if (start && due && start > due) {
      setError("The start date must be on or before the due date.");
      return;
    }
    if ((start || null) === current.startDate && (due || null) === current.dueDate) return;
    void run(() => onSaveDates(current, start || null, due || null));
  }

  function toggleAssignee(username: string) {
    const usernames = current.assignees.map((member) => member.team_username);
    const next = usernames.includes(username)
      ? usernames.filter((entry) => entry !== username)
      : [...usernames, username];
    void run(() => onSaveFields(current, { assigneeUsernames: next }));
  }

  return (
    <>
      <button
        type="button"
        aria-label="Close item"
        data-motion="none"
        onClick={onClose}
        className="fixed inset-0 z-[90] bg-[#1E1030]/20 backdrop-blur-[1px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-drawer-title"
        className="fixed inset-y-0 right-0 z-[95] flex w-full max-w-md flex-col bg-[var(--card)] shadow-2xl motion-safe:animate-[drawer-in_220ms_cubic-bezier(.2,.7,.3,1)]"
      >
        {/* Header, tinted with the item's status colour. */}
        <header
          className="px-6 pb-5 pt-4"
          style={{ backgroundColor: `var(--status-${tone}-soft)` }}
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            <span style={{ color: `var(--status-${tone}-ink)` }}>
              {SOURCE_LABELS[current.source]} · {groupTitle}
            </span>
            <SaveIndicator state={saveState} />
            <button
              type="button"
              onClick={onClose}
              className="ml-auto flex size-8 items-center justify-center rounded-full text-lg hover:bg-black/5"
              style={{ color: `var(--status-${tone}-ink)` }}
            >
              <span aria-hidden="true">×</span>
              <span className="sr-only">Close</span>
            </button>
          </div>

          <textarea
            id="item-drawer-title"
            value={titleDraft}
            readOnly={!canEdit}
            rows={1}
            onChange={(event) => setTitleDraft(event.target.value.replace(/\n/g, ""))}
            onBlur={saveTitle}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
              if (event.key === "Escape") {
                setTitleDraft(current.title);
                event.currentTarget.blur();
              }
            }}
            aria-label="Title"
            className="mt-1 field-sizing-content w-full resize-none rounded-lg border border-transparent bg-transparent px-2 py-1 -mx-2 font-[family-name:var(--font-outfit)] text-xl font-semibold leading-snug tracking-tight text-[var(--foreground)] outline-none hover:border-black/10 focus:border-[var(--ring)] focus:bg-white"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-white"
              style={{ backgroundColor: `var(--status-${tone})` }}
            >
              {statusLabel}
            </span>
            {late && current.dueDate ? (
              <DangerPill>{relativeDueLabel(current.dueDate)}</DangerPill>
            ) : current.dueDate ? (
              <Chip>Due {relativeDueLabel(current.dueDate)}</Chip>
            ) : null}
            {sprint && (
              <Chip>
                <span className="inline-flex items-center gap-1" title="Sprint of this task">
                  <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 10a7 7 0 0 1 12-4.9M17 10a7 7 0 0 1-12 4.9" />
                    <path d="M15.5 2.5v3h-3M4.5 17.5v-3h3" />
                  </svg>
                  {sprint.name} · {formatSprintRange(sprint)}
                </span>
              </Chip>
            )}
          </div>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger-ink)]"
            >
              {error}
            </p>
          )}

          <Section icon="status" color="var(--status-review)" title="Status">
            <StatusStepper
              steps={
                isWebsite
                  ? WEBSITE_COLUMNS.map((column) => ({
                      id: column.id,
                      label: column.label,
                      tone: column.tone,
                      allowed: canEdit,
                    }))
                  : statuses.map((status) => ({
                      id: status,
                      label: ITEM_STATUS_META[status].label,
                      tone: ITEM_STATUS_META[status].tone,
                      allowed: canEdit && canChangeItemStatus(current, status),
                    }))
              }
              currentId={isWebsite ? (current.websiteColumn ?? "") : current.status}
              onSelect={(id) =>
                void run(() =>
                  isWebsite
                    ? onSaveWebsiteColumn(current, id)
                    : onSaveStatus(current, id as ItemStatus),
                )
              }
            />
            {current.source === "tasks" && current.status === "posted" && canEdit && (
              <div className="mt-3 rounded-lg border border-[var(--border)] p-3">
                {confirmReedit ? (
                  <>
                    <p className="text-sm text-[var(--foreground)]">
                      Move this post back to In progress to re-cut it? The live post stays
                      on Instagram; schedule the new cut from the content calendar.
                    </p>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmReedit(false);
                          void run(() => onSaveStatus(current, "production"));
                        }}
                        className="rounded-full bg-[var(--primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--primary-foreground)]"
                      >
                        Re-edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReedit(false)}
                        className="rounded-full px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-[var(--muted-foreground)]">
                      Trial didn&apos;t perform? Send it back for a re-cut.
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmReedit(true)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--primary)] hover:bg-[var(--muted)]"
                    >
                      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 10a6 6 0 1 0 2-4.5" />
                        <path d="M4 3v4h4" />
                      </svg>
                      Re-edit
                    </button>
                  </div>
                )}
              </div>
            )}
            {current.source === "tasks" && current.status !== "posted" && (
              <Hint>Scheduled and Posted are confirmed in the content calendar.</Hint>
            )}
          </Section>

          <Section icon="calendar" color="var(--status-active)" title="Dates">
            {datesEditable ? (
              <div className="grid grid-cols-2 gap-3">
                <DateField
                  label="Start"
                  value={startDraft}
                  max={dueDraft || undefined}
                  onChange={(value) => {
                    setStartDraft(value);
                    saveDates(value, dueDraft);
                  }}
                />
                <DateField
                  label="Due"
                  value={dueDraft}
                  min={startDraft || undefined}
                  onChange={(value) => {
                    setDueDraft(value);
                    saveDates(startDraft, value);
                  }}
                />
              </div>
            ) : (
              <Hint>Website tasks have no dates; plan the website task into a sprint instead.</Hint>
            )}
          </Section>

          <Section icon="people" color="var(--status-internal)" title="People">
            <div className="flex flex-wrap items-center gap-2">
              {current.assignees.map((member) => (
                <span
                  key={member.team_username}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--muted)] py-1 pl-1 pr-1.5 text-sm text-[var(--foreground)]"
                >
                  <Avatar member={member} size={22} />
                  {member.full_name}
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Remove ${member.full_name}`}
                      onClick={() => toggleAssignee(member.team_username)}
                      className="flex size-5 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:bg-black/10 hover:text-[var(--foreground)]"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
              {canEdit && (
                <button
                  type="button"
                  aria-expanded={isPicking}
                  onClick={() => setIsPicking((open) => !open)}
                  className="rounded-full border border-dashed border-[var(--input)] px-3 py-1 text-sm font-medium text-[var(--muted-foreground)] hover:border-[var(--ring)] hover:text-[var(--foreground)]"
                >
                  {isPicking ? "Done" : current.assignees.length ? "+ Add" : "+ Assign someone"}
                </button>
              )}
            </div>
            {isPicking && (
              <ul className="mt-2 grid max-h-56 gap-0.5 overflow-y-auto rounded-xl border border-[var(--border)] p-1">
                {members.map((member) => {
                  const chosen = current.assignees.some(
                    (entry) => entry.team_username === member.team_username,
                  );
                  return (
                    <li key={member.team_username}>
                      <button
                        type="button"
                        aria-pressed={chosen}
                        onClick={() => toggleAssignee(member.team_username)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--muted)]"
                      >
                        <Avatar member={member} size={24} />
                        <span className="flex-1">{member.full_name}</span>
                        {chosen && (
                          <span className="text-xs font-semibold text-[var(--status-internal-ink)]">
                            Assigned
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>


          {hasDescription && (
            <Section icon="notes" color="var(--status-changes)" title="Notes">
              <textarea
                value={descriptionDraft}
                readOnly={!canEdit}
                onChange={(event) => setDescriptionDraft(event.target.value)}
                onBlur={saveDescription}
                placeholder="Add details, links or a brief…"
                rows={3}
                className={`${fieldClass} field-sizing-content min-h-20 resize-none leading-relaxed`}
              />
            </Section>
          )}

          <Comments item={current} author={author} members={members} />
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border)] px-6 py-3">
          <span className="text-xs text-[var(--muted-foreground)]">Changes save automatically</span>
          <Link
            href={current.href}
            className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-semibold text-[var(--background)]"
          >
            Open in workspace →
          </Link>
        </footer>
      </aside>
    </>
  );
}

const fieldClass =
  "w-full rounded-xl border border-[var(--input)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus:border-[var(--ring)] focus:ring-2 focus:ring-[var(--muted)]";

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  return (
    <span
      aria-live="polite"
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
        state === "error"
          ? "bg-[var(--danger-soft)] text-[var(--danger-ink)]"
          : "bg-white/70 text-[var(--muted-foreground)]"
      }`}
    >
      {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Not saved"}
    </span>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-medium text-[var(--foreground)]">
      {children}
    </span>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-xs text-[var(--muted-foreground)]">{children}</p>;
}

const SECTION_ICONS = {
  status: <path d="M12 3a9 9 0 1 0 9 9M12 7v5l3 2" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4M17 3v4M3 10h18" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20v-1a6 6 0 0 1 12 0v1M17 11a3 3 0 1 0 0-6M16 14a5 5 0 0 1 5 5v1" />
    </>
  ),
  sprint: <path d="M4 17 9 12l4 4 7-8M15 8h5v5" />,
  notes: <path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3" />,
  comments: <path d="M4 5h16v11H9l-5 4Z" />,
} as const;

function Section({
  icon,
  color,
  title,
  aside,
  children,
}: {
  icon: keyof typeof SECTION_ICONS;
  color: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-md"
          style={{
            color,
            backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-3.5"
          >
            {SECTION_ICONS[icon]}
          </svg>
        </span>
        <h3 className="text-sm font-semibold text-[var(--foreground)]">{title}</h3>
        {aside && <span className="ml-auto">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

type StatusStep = { id: string; label: string; tone: string; allowed: boolean };

/**
 * The current status with the one before it above and the one after it
 * below, both faded. The arrows (or a click on a faded row) move one step.
 */
function StatusStepper({
  steps,
  currentId,
  onSelect,
}: {
  steps: StatusStep[];
  currentId: string;
  onSelect: (id: string) => void;
}) {
  const index = steps.findIndex((step) => step.id === currentId);
  const current = index >= 0 ? steps[index] : null;
  const previous = index > 0 ? steps[index - 1] : null;
  const next = index >= 0 ? (steps[index + 1] ?? null) : (steps[0] ?? null);
  const canBack = Boolean(previous?.allowed && current?.allowed !== false);
  const canForward = Boolean(next?.allowed && (current ? current.allowed : true));

  return (
    <div className="flex items-stretch gap-2">
      <div className="min-w-0 flex-1">
        <NeighbourStep
          step={previous}
          enabled={canBack}
          direction="back"
          onSelect={onSelect}
        />
        <div
          key={currentId}
          className="my-1 flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-base font-semibold text-white shadow-sm [animation:status-step_.28s_cubic-bezier(.34,1.56,.64,1)] motion-reduce:animate-none"
          style={{
            backgroundColor: current ? `var(--status-${current.tone})` : "var(--muted-foreground)",
          }}
        >
          <span aria-hidden="true" className="size-2.5 rounded-full bg-white" />
          <span className="min-w-0 flex-1 truncate">{current?.label ?? "No status"}</span>
          {index >= 0 && (
            <span className="shrink-0 text-sm font-medium tabular-nums text-white/80">
              {index + 1} of {steps.length}
            </span>
          )}
        </div>
        <NeighbourStep
          step={next}
          enabled={canForward}
          direction="forward"
          onSelect={onSelect}
        />
      </div>
      <div className="flex shrink-0 flex-col justify-center gap-0.5">
        <StepArrow
          direction="back"
          label={previous ? `Back to ${previous.label}` : "Already at the first status"}
          disabled={!canBack}
          onClick={() => previous && onSelect(previous.id)}
        />
        <StepArrow
          direction="forward"
          label={next ? `Move to ${next.label}` : "Already at the last status"}
          disabled={!canForward}
          onClick={() => next && onSelect(next.id)}
        />
      </div>
    </div>
  );
}

function NeighbourStep({
  step,
  enabled,
  direction,
  onSelect,
}: {
  step: StatusStep | null;
  enabled: boolean;
  direction: "back" | "forward";
  onSelect: (id: string) => void;
}) {
  if (!step) {
    return (
      <p className="px-3.5 py-1.5 text-sm text-[var(--muted-foreground)]/60">
        {direction === "back" ? "First status" : "Last status"}
      </p>
    );
  }
  return (
    <button
      type="button"
      disabled={!enabled}
      onClick={() => onSelect(step.id)}
      title={enabled ? undefined : "Changed from the content calendar"}
      className="flex w-full items-center gap-2.5 rounded-lg px-3.5 py-1.5 text-left text-sm font-medium opacity-55 transition-opacity hover:opacity-100 disabled:cursor-default disabled:opacity-30"
      style={{ color: `var(--status-${step.tone}-ink)` }}
    >
      <span
        aria-hidden="true"
        className="size-2 rounded-full"
        style={{ backgroundColor: `var(--status-${step.tone})` }}
      />
      {step.label}
    </button>
  );
}

function StepArrow({
  direction,
  label,
  disabled,
  onClick,
}: {
  direction: "back" | "forward";
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-motion="none"
      className="flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:cursor-default disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-[var(--muted-foreground)]"
    >
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {direction === "back" ? <path d="m4 10 4-4 4 4" /> : <path d="m4 6 4 4 4-4" />}
      </svg>
    </button>
  );
}

function DateField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-xs font-medium text-[var(--muted-foreground)]">
      {label}
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className={`mt-1 ${fieldClass}`}
      />
    </label>
  );
}

function timeAgo(value: string) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function Comments({
  item,
  author,
  members,
}: {
  item: WorkItem;
  author: string;
  members: TeamMember[];
}) {
  const [state, setState] = useState<{
    available: boolean;
    comments: ItemComment[];
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const endRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    let active = true;
    loadItemComments(item)
      .then((result) => {
        if (active) setState(result);
      })
      .catch((caught: Error) => {
        if (active) setLoadError(caught.message);
      });
    return () => {
      active = false;
    };
  }, [item]);

  function memberFor(name: string): TeamMember {
    const lower = name.trim().toLowerCase();
    return (
      members.find(
        (member) =>
          member.full_name.toLowerCase() === lower ||
          member.full_name.toLowerCase().split(" ")[0] === lower ||
          member.team_username.toLowerCase() === lower,
      ) ?? { team_username: name, full_name: name, avatar_url: null }
    );
  }

  async function post() {
    const body = draft.trim();
    if (!body || isPosting) return;
    setIsPosting(true);
    setPostError(null);
    try {
      const comment = await addItemComment(item, author, body);
      setState((current) =>
        current ? { ...current, comments: [...current.comments, comment] } : current,
      );
      setDraft("");
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth" }));
    } catch (caught) {
      setPostError(caught instanceof Error ? caught.message : "Could not post the comment.");
    } finally {
      setIsPosting(false);
    }
  }

  const count = state?.comments.length ?? 0;

  return (
    <Section
      icon="comments"
      color="var(--primary)"
      title="Comments"
      aside={
        count > 0 ? (
          <span className="text-xs font-medium text-[var(--muted-foreground)]">{count}</span>
        ) : undefined
      }
    >
      {loadError ? (
        <Hint>{loadError}</Hint>
      ) : !state ? (
        <div className="h-16 animate-pulse rounded-xl bg-[var(--muted)]" />
      ) : !state.available ? (
        <Hint>
          Comments on this item need the database update in{" "}
          <code className="break-all text-xs">{ITEM_COMMENTS_MIGRATION}</code>.
        </Hint>
      ) : (
        <>
          {state.comments.length > 0 && (
            <ul className="mb-3 space-y-3">
              {state.comments.map((comment) => {
                const member = memberFor(comment.author);
                const mine = comment.author === author;
                return (
                  <li key={comment.id} className="flex gap-2.5">
                    <Avatar member={member} size={28} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[var(--muted-foreground)]">
                        <span className="font-semibold text-[var(--foreground)]">
                          {member.full_name}
                        </span>{" "}
                        · {timeAgo(comment.createdAt)}
                      </p>
                      <p
                        className={`mt-1 whitespace-pre-wrap rounded-2xl rounded-tl-md px-3 py-2 text-sm leading-relaxed text-[var(--foreground)] ${
                          mine ? "bg-[color-mix(in_srgb,var(--primary)_12%,white)]" : "bg-[var(--muted)]"
                        }`}
                      >
                        {comment.body}
                      </p>
                    </div>
                  </li>
                );
              })}
              <li ref={endRef} aria-hidden="true" />
            </ul>
          )}
          <div className="rounded-2xl border border-[var(--input)] bg-[var(--card)] p-2 transition focus-within:border-[var(--ring)] focus-within:ring-2 focus-within:ring-[var(--muted)]">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void post();
                }
              }}
              placeholder={state.comments.length ? "Reply…" : "Write the first comment…"}
              rows={2}
              aria-label="Comment"
              className="field-sizing-content max-h-48 min-h-12 w-full resize-none bg-transparent px-1.5 py-1 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]"
            />
            <div className="flex items-center justify-between gap-2 pl-1.5">
              <span className="text-xs text-[var(--muted-foreground)]">⌘ Enter to send</span>
              <button
                type="button"
                disabled={!draft.trim() || isPosting}
                onClick={() => void post()}
                className="rounded-full bg-[var(--primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--primary-foreground)] disabled:opacity-40"
              >
                {isPosting ? "Posting…" : "Comment"}
              </button>
            </div>
          </div>
          {postError && <Hint>{postError}</Hint>}
        </>
      )}
    </Section>
  );
}
