"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { isDivision, isDivisionTaskStatus } from "@/lib/division-tasks";
import {
  ITEM_STATUS_META,
  addDays,
  divisionTaskHref,
  isItemDone,
  loadTeamProfiles,
  relativeDueLabel,
  resolveAssignees,
  socialCalendarHref,
  socialItemStatus,
  todayKey,
  type ItemStatus,
  type TeamMember,
} from "@/lib/project-items";
import { supabase } from "@/lib/supabase";
import {
  AvatarStack,
  SegmentedControl,
  StatusDot,
} from "./WorkUi";

type Scope = "mine" | "team";

type Row = {
  id: string;
  title: string;
  clientName: string;
  status: ItemStatus;
  dueDate: string | null;
  href: string;
  assignees: TeamMember[];
};

type Bucket = "overdue" | "today" | "week" | "later" | "undated";

const BUCKETS: Array<{ key: Bucket; label: string }> = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "Next 7 days" },
  { key: "later", label: "Later" },
  { key: "undated", label: "No due date" },
];

function bucketFor(row: Row, today: string): Bucket {
  if (!row.dueDate) return "undated";
  if (row.dueDate < today) return "overdue";
  if (row.dueDate === today) return "today";
  if (row.dueDate <= addDays(today, 7)) return "week";
  return "later";
}

/**
 * The dashboard's first question: what is due, and what is late. "Mine" is
 * everything assigned to the signed-in person; "Team" (owners) is every open
 * item across clients that is late or due within a week.
 */
export function MyWorkPanel({
  username,
  canSeeTeam,
}: {
  username: string;
  canSeeTeam: boolean;
}) {
  const [scope, setScope] = useState<Scope>("mine");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showLater, setShowLater] = useState(false);
  const today = todayKey();

  useEffect(() => {
    let isActive = true;

    async function load() {
      setRows(null);
      setError(null);
      const horizon = addDays(today, 7);
      try {
        let socialQuery = supabase
          .from("tasks")
          .select(
            "id, client_id, division_task_id, title, status, production_status, publishing_status, due_date, internal_approvals, client_approvals, sent_to_client_at, posted_at, assigned_to, assignee_usernames",
          )
          .is("posted_at", null)
          .limit(400);
        let itemQuery = supabase
          .from("division_task_items")
          .select(
            "id, title, status, due_date, assignee_usernames, division_tasks!inner(id, client_id, division, template_type)",
          )
          .neq("status", "approved")
          .limit(400);
        if (scope === "mine") {
          socialQuery = socialQuery.contains("assignee_usernames", [username]);
          itemQuery = itemQuery.contains("assignee_usernames", [username]);
        } else {
          socialQuery = socialQuery.lte("due_date", horizon);
          itemQuery = itemQuery.lte("due_date", horizon);
        }

        const [clientsResult, socialResult, itemResult, profiles] =
          await Promise.all([
            supabase.from("clients").select("id, name, slug"),
            socialQuery,
            itemQuery,
            loadTeamProfiles(),
          ]);
        if (!isActive) return;
        const firstError =
          clientsResult.error ?? socialResult.error ?? itemResult.error;
        if (firstError) throw new Error(firstError.message);

        const clients = new Map(
          (clientsResult.data ?? []).map((client) => [client.id, client]),
        );
        const next: Row[] = [];

        for (const post of socialResult.data ?? []) {
          const client = clients.get(post.client_id);
          const status = socialItemStatus(post, client?.slug ?? "");
          if (isItemDone(status)) continue;
          next.push({
            id: `post-${post.id}`,
            title: post.title,
            clientName: client?.name ?? "Client",
            status,
            dueDate: post.due_date,
            href: post.division_task_id
              ? socialCalendarHref(post.division_task_id)
              : `/team-hub/projects?client=${client?.slug ?? ""}`,
            assignees: resolveAssignees(
              post.assignee_usernames,
              post.assigned_to,
              profiles,
            ),
          });
        }

        type ItemRow = {
          id: string;
          title: string;
          status: string;
          due_date: string | null;
          assignee_usernames: string[] | null;
          division_tasks: {
            id: string;
            client_id: string;
            division: string;
            template_type: string;
          };
        };
        for (const item of (itemResult.data ?? []) as unknown as ItemRow[]) {
          const parent = item.division_tasks;
          if (
            !parent ||
            parent.template_type === "internal_approval" ||
            !isDivision(parent.division) ||
            !isDivisionTaskStatus(item.status)
          ) {
            continue;
          }
          const client = clients.get(parent.client_id);
          next.push({
            id: `item-${item.id}`,
            title: item.title,
            clientName: client?.name ?? "Client",
            status: item.status,
            dueDate: item.due_date,
            href: divisionTaskHref(parent.id, parent.division, client?.slug ?? ""),
            assignees: resolveAssignees(item.assignee_usernames, null, profiles),
          });
        }

        next.sort((a, b) =>
          (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"),
        );
        setRows(next);
      } catch (caught) {
        if (!isActive) return;
        setError(caught instanceof Error ? caught.message : "Could not load work.");
        setRows([]);
      }
    }

    void load();
    return () => {
      isActive = false;
    };
  }, [scope, today, username]);

  const buckets = useMemo(() => {
    const grouped = new Map<Bucket, Row[]>();
    for (const row of rows ?? []) {
      const key = bucketFor(row, today);
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    return grouped;
  }, [rows, today]);

  const overdue = buckets.get("overdue")?.length ?? 0;
  const dueSoon =
    (buckets.get("today")?.length ?? 0) + (buckets.get("week")?.length ?? 0);

  return (
    <section
      aria-labelledby="my-work-title"
      className="rounded-xl border border-[#E6DFEB] bg-white"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEAF2] px-5 py-3.5">
        <div className="flex items-baseline gap-3">
          <h2 id="my-work-title" className="text-base font-semibold text-[#1C1330]">
            {scope === "mine" ? "My work" : "Team · late or due this week"}
          </h2>
          {rows && (
            <p className="text-sm text-[#6F6A78]">
              {overdue > 0 && (
                <span className="font-semibold text-[var(--danger-ink)]">
                  {overdue} overdue
                </span>
              )}
              {overdue > 0 && dueSoon > 0 && " · "}
              {dueSoon > 0 && `${dueSoon} due in 7 days`}
              {!overdue && !dueSoon && "Nothing due this week"}
            </p>
          )}
        </div>
        {canSeeTeam && (
          <SegmentedControl
            label="Whose work"
            value={scope}
            onChange={setScope}
            options={[
              { value: "mine", label: "Mine" },
              { value: "team", label: "Team" },
            ]}
          />
        )}
      </header>

      {error && (
        <p role="alert" className="px-5 py-3 text-sm text-[var(--danger-ink)]">
          {error}
        </p>
      )}

      {rows === null ? (
        <div className="space-y-2 p-5">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-8 animate-pulse rounded-md bg-[#F4F0F6]" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-[#6F6A78]">
          {scope === "mine"
            ? "Nothing is assigned to you right now."
            : "Nothing is late or due this week."}
        </p>
      ) : (
        <div className="divide-y divide-[#EFEAF2]">
          {BUCKETS.map(({ key, label }) => {
            const bucketRows = buckets.get(key);
            if (!bucketRows?.length) return null;
            const collapsible = key === "later" || key === "undated";
            const visibleRows =
              collapsible && !showLater ? [] : bucketRows;
            return (
              <div key={key}>
                <div className="flex items-center justify-between px-5 pb-1 pt-3">
                  <h3
                    className={`text-xs font-semibold ${
                      key === "overdue" ? "text-[var(--danger-ink)]" : "text-[#6F6A78]"
                    }`}
                  >
                    {label} <span className="font-normal">· {bucketRows.length}</span>
                  </h3>
                  {collapsible && (
                    <button
                      type="button"
                      onClick={() => setShowLater((current) => !current)}
                      className="text-xs text-[#6F6A78] hover:text-[#1C1330] hover:underline"
                    >
                      {showLater ? "Hide" : "Show"}
                    </button>
                  )}
                </div>
                <ul className="pb-2">
                  {visibleRows.map((row) => (
                    <li key={row.id}>
                      <Link
                        href={row.href}
                        className="flex items-center gap-3 px-5 py-1.5 hover:bg-[#FAF8FB]"
                      >
                        <StatusDot tone={ITEM_STATUS_META[row.status].tone} />
                        <span className="min-w-0 flex-1 truncate text-sm text-[#1C1330]">
                          {row.title}
                        </span>
                        <span className="hidden w-40 shrink-0 truncate text-xs text-[#6F6A78] sm:block">
                          {row.clientName}
                        </span>
                        <span className="hidden w-32 shrink-0 truncate text-xs text-[#6F6A78] md:block">
                          {ITEM_STATUS_META[row.status].label}
                        </span>
                        {scope === "team" && (
                          <span className="w-16 shrink-0">
                            <AvatarStack members={row.assignees} size={20} max={2} />
                          </span>
                        )}
                        <span
                          className={`w-24 shrink-0 text-right text-xs tabular-nums ${
                            key === "overdue"
                              ? "font-semibold text-[var(--danger-ink)]"
                              : "text-[#6F6A78]"
                          }`}
                        >
                          {row.dueDate ? relativeDueLabel(row.dueDate, today) : "—"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
