"use client";

import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import {
  ITEM_STATUS_META,
  type ItemStatus,
  type TeamMember,
} from "@/lib/project-items";

/*
 * Small, plain building blocks for work views. Colours come from the
 * --status-* and theme tokens in globals.css; nothing here hardcodes hex.
 */

export function toneStyle(tone: string, variant: "soft" | "solid" = "soft"): CSSProperties {
  return variant === "solid"
    ? { backgroundColor: `var(--status-${tone})`, color: "#fff" }
    : {
        backgroundColor: `var(--status-${tone}-soft)`,
        color: `var(--status-${tone}-ink)`,
      };
}

export function StatusDot({ tone, className = "" }: { tone: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-2 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: `var(--status-${tone})` }}
    />
  );
}

export function TonePill({
  tone,
  children,
  className = "",
}: {
  tone: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${className}`}
      style={toneStyle(tone)}
    >
      <StatusDot tone={tone} />
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: ItemStatus }) {
  const meta = ITEM_STATUS_META[status];
  return <TonePill tone={meta.tone}>{meta.label}</TonePill>;
}

export function DangerPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--danger-ink)]">
      {children}
    </span>
  );
}

/** One bar split by status, ordered from finished to not started. */
export function StatusProgressBar({
  counts,
  total,
  statuses,
  className = "",
}: {
  counts: Partial<Record<ItemStatus, number>>;
  total: number;
  statuses: ItemStatus[];
  className?: string;
}) {
  const ordered = [...statuses].sort(
    (a, b) => ITEM_STATUS_META[b].stage - ITEM_STATUS_META[a].stage,
  );
  return (
    <div
      className={`flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--status-idle-soft)] ${className}`}
      role="img"
      aria-label={ordered
        .filter((status) => counts[status])
        .map((status) => `${counts[status]} ${ITEM_STATUS_META[status].label}`)
        .join(", ")}
    >
      {total > 0 &&
        ordered.map((status) =>
          // Not-started work stays as empty track so the bar shows progress.
          counts[status] && status !== "planning" ? (
            <span
              key={status}
              className="h-full"
              style={{
                width: `${((counts[status] ?? 0) / total) * 100}%`,
                backgroundColor: `var(--status-${ITEM_STATUS_META[status].tone})`,
              }}
            />
          ) : null,
        )}
    </div>
  );
}

export function Avatar({ member, size = 24 }: { member: TeamMember; size?: number }) {
  const initial = member.full_name.trim().charAt(0).toUpperCase() || "?";
  return member.avatar_url ? (
    <Image
      src={member.avatar_url}
      alt=""
      width={size}
      height={size}
      title={member.full_name}
      className="shrink-0 rounded-full object-cover ring-2 ring-[var(--card)]"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      title={member.full_name}
      className="flex shrink-0 items-center justify-center rounded-full bg-[var(--muted)] font-semibold text-[var(--foreground)] ring-2 ring-[var(--card)]"
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.42) }}
    >
      {initial}
    </span>
  );
}

export function AvatarStack({
  members,
  max = 3,
  size = 24,
}: {
  members: TeamMember[];
  max?: number;
  size?: number;
}) {
  if (!members.length) return null;
  const visible = members.slice(0, max);
  return (
    <span
      className="flex -space-x-1.5"
      aria-label={members.map((member) => member.full_name).join(", ")}
    >
      {visible.map((member) => (
        <Avatar key={member.team_username} member={member} size={size} />
      ))}
      {members.length > max && (
        <span
          className="flex items-center justify-center rounded-full bg-[var(--muted)] text-[11px] font-semibold text-[var(--muted-foreground)] ring-2 ring-[var(--card)]"
          style={{ width: size, height: size }}
        >
          +{members.length - max}
        </span>
      )}
    </span>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--card)] p-0.5"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-motion="none"
            onClick={() => onChange(option.value)}
            className={`rounded-md px-3 py-1 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] ${
              active
                ? "bg-[var(--foreground)] text-[var(--background)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function PageHeader({
  title,
  meta,
  actions,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
          {title}
        </h1>
        {meta && (
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{meta}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border)] px-6 py-10 text-center">
      <p className="text-sm font-medium text-[var(--foreground)]">{title}</p>
      {children && (
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{children}</p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
