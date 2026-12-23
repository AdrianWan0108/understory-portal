"use client";

import Image from "next/image";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import understoryLogo from "@/public/under story logo-purple.png";
import unknownDancecrewLogo from "@/public/unknown-dancecrew-logo.jpeg";
import boardwalkBadge from "@/public/client-badges/boardwalk.png";
import mvpBadge from "@/public/client-badges/mvp.png";
import redHouseBadge from "@/public/client-badges/red-house.png";
import { clientBrandColor, isUnderstoryClient } from "@/lib/client-branding";
import { supabase } from "@/lib/supabase";

type ClientOption = { value: string; label: string };

type ClientSelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: ClientOption[];
  ariaLabel?: string;
  disabled?: boolean;
  tone?: "light" | "dark" | "themed";
  className?: string;
};

/**
 * Square logos that still read at badge size (public/client-badges holds
 * tight crops of wide or padded logos). Clients without one fall back to
 * their uploaded logo, then to an initial on their brand colour.
 */
const BADGE_LOGOS = {
  understory: understoryLogo,
  "unknown-dancecrew": unknownDancecrewLogo,
  boardwalk: boardwalkBadge,
  mvp: mvpBadge,
  "red-house": redHouseBadge,
} as const;

/*
 * Logos uploaded for each client (clients.logo_url), loaded once per page
 * load and shared by every picker.
 */
let clientLogosRequest: Promise<Record<string, string>> | null = null;

function loadClientLogos() {
  clientLogosRequest ??= Promise.resolve(
    supabase.from("clients").select("slug, logo_url").not("logo_url", "is", null),
  ).then(({ data, error }) => {
    if (error) {
      clientLogosRequest = null;
      return {};
    }
    return Object.fromEntries(
      (data ?? [])
        .filter((row) => row.slug && row.logo_url)
        .map((row) => [row.slug as string, row.logo_url as string]),
    );
  });
  return clientLogosRequest;
}

function useClientLogos() {
  const [logos, setLogos] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    void loadClientLogos().then((result) => {
      if (active) setLogos(result);
    });
    return () => {
      active = false;
    };
  }, []);
  return logos;
}

export function ClientBadge({
  slug,
  label,
  logoUrl,
  size = 24,
}: {
  slug: string;
  label: string;
  /** Uploaded logo (clients.logo_url); bundled logos take precedence. */
  logoUrl?: string | null;
  size?: number;
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = isUnderstoryClient(slug, label)
    ? BADGE_LOGOS.understory
    : BADGE_LOGOS[slug as keyof typeof BADGE_LOGOS];

  if (!logo && logoUrl && !logoFailed) {
    return (
      // Uploaded logos live in Supabase storage, which next/image is not set up for.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt=""
        aria-hidden="true"
        onError={() => setLogoFailed(true)}
        className="shrink-0 rounded-md bg-white object-contain ring-1 ring-black/5"
        style={{ width: size, height: size }}
      />
    );
  }

  if (logo) {
    return (
      <Image
        src={logo}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        className="shrink-0 rounded-md bg-white object-cover ring-1 ring-black/5"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.46),
        backgroundColor: clientBrandColor(slug),
      }}
    >
      {label.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/**
 * Client picker. Understory is always pinned first, the rest follow
 * alphabetically. Works like a native select from the keyboard: arrows,
 * Home/End, Enter, Escape and type-to-jump.
 */
export function ClientSelect({
  value,
  onChange,
  options,
  ariaLabel = "Select client",
  disabled = false,
  tone = "light",
  className = "",
}: ClientSelectProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const logos = useClientLogos();

  const { pinned, others, ordered } = useMemo(() => {
    const pinnedOptions = options.filter((option) =>
      isUnderstoryClient(option.value, option.label),
    );
    const otherOptions = options
      .filter((option) => !isUnderstoryClient(option.value, option.label))
      .sort((a, b) => a.label.localeCompare(b.label));
    return {
      pinned: pinnedOptions,
      others: otherOptions,
      ordered: [...pinnedOptions, ...otherOptions],
    };
  }, [options]);

  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    if (disabled || !ordered.length) return;
    setActiveIndex(Math.max(0, ordered.findIndex((option) => option.value === value)));
    setOpen(true);
  }

  function choose(option: ClientOption | undefined) {
    setOpen(false);
    buttonRef.current?.focus();
    if (option && option.value !== value) onChange(option.value);
  }

  function onListKeyDown(event: React.KeyboardEvent) {
    const last = ordered.length - 1;
    if (event.key === "ArrowDown") setActiveIndex((index) => Math.min(last, index + 1));
    else if (event.key === "ArrowUp") setActiveIndex((index) => Math.max(0, index - 1));
    else if (event.key === "Home") setActiveIndex(0);
    else if (event.key === "End") setActiveIndex(last);
    else if (event.key === "Enter" || event.key === " ") choose(ordered[activeIndex]);
    else if (event.key === "Escape") {
      setOpen(false);
      buttonRef.current?.focus();
    } else if (event.key === "Tab") setOpen(false);
    else if (event.key.length === 1 && /\S/.test(event.key)) {
      const letter = event.key.toLowerCase();
      const start = activeIndex + 1;
      const match = [...ordered.slice(start), ...ordered.slice(0, start)].find((option) =>
        option.label.toLowerCase().startsWith(letter),
      );
      if (match) setActiveIndex(ordered.indexOf(match));
    } else return;
    event.preventDefault();
  }

  const triggerTones = {
    light:
      "border-[#CDBAD9] bg-white text-[#341F60] hover:border-[#A984BC] focus-visible:border-[#7D4698] focus-visible:ring-[#EEE3FA]",
    dark: "border-white/25 bg-white/10 text-white hover:bg-white/15 focus-visible:border-[#F4CE45] focus-visible:ring-white/15",
    themed:
      "border-[var(--input)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:ring-[var(--muted)]",
  };

  // Themed pickers follow the client theme; the others use Understory purple.
  const panel =
    tone === "themed"
      ? {
          list: "border-[var(--border)] bg-[var(--card)]",
          active: "bg-[var(--muted)]",
          selected: "font-semibold text-[var(--foreground)]",
          idle: "text-[var(--foreground)]",
          check: "text-[var(--primary)]",
          divider: "border-[var(--border)]",
        }
      : {
          list: "border-[#E4DCEB] bg-white",
          active: "bg-[#F3EEF7]",
          selected: "font-semibold text-[#28154F]",
          idle: "text-[#3A3245]",
          check: "text-[#7D4698]",
          divider: "border-[#ECE6F1]",
        };

  function renderOption(option: ClientOption) {
    const index = ordered.indexOf(option);
    const isSelected = option.value === value;
    const isActive = index === activeIndex;
    return (
      <li
        key={option.value}
        id={`${id}-option-${index}`}
        data-index={index}
        role="option"
        aria-selected={isSelected}
        onPointerMove={() => setActiveIndex(index)}
        onClick={() => choose(option)}
        className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm ${
          isActive ? panel.active : ""
        } ${isSelected ? panel.selected : panel.idle}`}
      >
        <ClientBadge
          slug={option.value}
          label={option.label}
          logoUrl={logos[option.value]}
          size={26}
        />
        <span className="min-w-0 flex-1 truncate">{option.label}</span>
        {isSelected && (
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            className={`size-4 shrink-0 ${panel.check}`}
          >
            <path
              d="m5 10.5 3.2 3L15 7"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </li>
    );
  }

  return (
    <div ref={rootRef} className={`relative inline-flex min-w-44 sm:min-w-56 ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            openList();
          }
        }}
        className={`flex w-full items-center gap-2.5 rounded-xl border py-1.5 pl-1.5 pr-9 text-left text-sm font-semibold outline-none transition focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${triggerTones[tone]}`}
      >
        {selected ? (
          <ClientBadge
            slug={selected.value}
            label={selected.label}
            logoUrl={logos[selected.value]}
            size={26}
          />
        ) : (
          <span className="size-[26px] shrink-0 rounded-md bg-current opacity-10" />
        )}
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? "Select client"}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          className={`pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        >
          <path
            d="m6 8 4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label={ariaLabel}
          aria-activedescendant={`${id}-option-${activeIndex}`}
          onKeyDown={onListKeyDown}
          className={`absolute right-0 top-full z-[120] mt-1.5 max-h-80 w-full min-w-64 overflow-y-auto rounded-xl border p-1.5 shadow-lg outline-none ${panel.list}`}
        >
          {pinned.map(renderOption)}
          {pinned.length > 0 && others.length > 0 && (
            <li role="presentation" className={`mx-2 my-1.5 border-t ${panel.divider}`} />
          )}
          {others.map(renderOption)}
        </ul>
      )}
    </div>
  );
}
