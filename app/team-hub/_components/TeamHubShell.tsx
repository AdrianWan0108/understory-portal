"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import understoryLogo from "@/public/under story logo-purple.png";
import {
  TEAM_IDENTITIES,
  TeamIdentityProvider,
  type TeamAccessLevel,
  type TeamIdentity,
  useTeamIdentity,
} from "./TeamIdentity";
import { TEAM_GUEST_DEFAULT_PATH, TEAM_LOGIN_PATH } from "@/lib/team-auth";

type NavIcon =
  | "dashboard"
  | "management"
  | "finance"
  | "sales"
  | "projects"
  | "calendar"
  | "gallery"
  | "clients"
  | "payroll"
  | "documents"
  | "resources"
  | "profile"
  | "ai";

type NavGroup = "work" | "clients" | "ai" | "business" | "team";

const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  work: "Work",
  clients: "Clients",
  ai: "AI",
  business: "Business",
  team: "Team",
};

const NAV_GROUP_ORDER: NavGroup[] = ["work", "clients", "ai", "business", "team"];

const navigation: Array<{
  label: string;
  href: string;
  icon: NavIcon;
  group: NavGroup;
  /** Icon colour, chosen to read on the dark aubergine rail. */
  color: string;
  ownerOnly?: boolean;
  guestAllowed?: boolean;
  guestOnly?: boolean;
}> = [
  {
    label: "Dashboard",
    group: "work",
    href: "/team-hub/dashboard",
    color: "#E9B44C",
    icon: "dashboard",
  },
  {
    label: "Profile",
    group: "team",
    href: "/team-hub/profile",
    color: "#8FB2FF",
    icon: "profile",
  },
  {
    label: "Management",
    group: "business",
    href: "/team-hub/management",
    color: "#5CC2E6",
    icon: "management",
    ownerOnly: true,
  },
  {
    label: "Finance",
    group: "business",
    href: "/team-hub/management/finance",
    color: "#7FD18B",
    icon: "finance",
    ownerOnly: true,
  },
  {
    label: "Sales",
    group: "business",
    href: "/team-hub/sales",
    color: "#F0A04B",
    icon: "sales",
    ownerOnly: true,
  },
  {
    label: "Projects",
    group: "work",
    href: "/team-hub/projects",
    color: "#F2785B",
    icon: "projects",
  },
  {
    label: "AI Office",
    group: "ai",
    href: "/team-hub/ai-office",
    color: "#B48CF2",
    icon: "ai",
  },
  {
    label: "AI Workspace",
    group: "ai",
    href: "/team-hub/ai-workspace",
    color: "#D58CF2",
    icon: "ai",
    ownerOnly: true,
  },
  {
    label: "Social media calendar",
    group: "work",
    href: "/team-hub/social-media-calendar",
    color: "#E879A6",
    icon: "calendar",
    guestAllowed: true,
    guestOnly: true,
  },
  {
    label: "Gallery",
    group: "clients",
    href: "/team-hub/gallery",
    color: "#E879A6",
    icon: "gallery",
  },
  {
    label: "Client info",
    group: "clients",
    href: "/team-hub/client-info",
    color: "#5FD0BD",
    icon: "clients",
  },
  {
    label: "Payroll",
    group: "team",
    href: "/team-hub/payroll",
    color: "#5FD4A8",
    icon: "payroll",
  },
  {
    label: "Documents",
    group: "team",
    href: "/team-hub/documents",
    color: "#C9B8F5",
    icon: "documents",
  },
  {
    label: "Resources",
    group: "team",
    href: "/team-hub/resources",
    color: "#F5D36B",
    icon: "resources",
  },
];

function TeamIcon({
  name,
  className = "size-5",
}: {
  name: NavIcon | "menu" | "close" | "collapse" | "expand";
  className?: string;
}) {
  const paths = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    management: (
      <>
        <circle cx="12" cy="8" r="3" />
        <path d="M5 21v-2a7 7 0 0 1 14 0v2M18 5l1-1M6 5 5 4" />
      </>
    ),
    finance: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M7 9h10M7 13h4M15 13h2M7 16h10" />
      </>
    ),
    sales: (
      <>
        <path d="M3 3h7.5L21 13.5a2 2 0 0 1 0 2.83l-4.67 4.67a2 2 0 0 1-2.83 0L3 10.5V3Z" />
        <circle cx="8" cy="8" r="1.6" />
      </>
    ),
    projects: (
      <>
        <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H10l2 2h5.5A2.5 2.5 0 0 1 20 9.5v8A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5Z" />
        <path d="M4 10h16" />
      </>
    ),
    ai: (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 7v10M7 12h10M8 8l8 8M16 8l-8 8" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4M17 3v4M3 10h18" />
        <path d="M7 14h2M11 14h2M15 14h2M7 18h2M11 18h2" />
      </>
    ),
    gallery: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="8.5" cy="9" r="1.5" />
        <path d="m4 17 5-5 3.5 3.5 2-2L20 19" />
      </>
    ),
    clients: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-2a6 6 0 0 1 12 0v2M17 11a3 3 0 1 0 0-6M16 14a5 5 0 0 1 5 5v1" />
      </>
    ),
    payroll: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M7 9h5M7 13h3M16 10v4M14 12h4" />
      </>
    ),
    documents: (
      <>
        <path d="M6 3h9l3 3v15H6Z" />
        <path d="M15 3v4h4M9 12h6M9 16h6" />
      </>
    ),
    resources: (
      <>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z" />
        <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8 7h8M8 11h5" />
      </>
    ),
    profile: (
      <>
        <circle cx="12" cy="8" r="3.2" />
        <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    close: <path d="M18 6 6 18M6 6l12 12" />,
    collapse: <path d="m15 18-6-6 6-6" />,
    expand: <path d="m9 18 6-6-6-6" />,
  };

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Image
        src={understoryLogo}
        alt="Understory"
        className="size-9 rounded-lg"
        priority
      />
      <span>
        <span
          className={`block font-[family-name:var(--font-outfit)] text-[15px] font-semibold tracking-tight ${
            dark ? "text-[#F6F1E7]" : "text-[#1C1330]"
          }`}
        >
          Understory
        </span>
        <span className={`block text-xs ${dark ? "text-[#B9B0C8]" : "text-[#6F6A78]"}`}>
          Team portal
        </span>
      </span>
    </div>
  );
}

function IdentityIndicator({
  identity,
  variant = "full",
  dark = false,
}: {
  identity: TeamIdentity;
  variant?: "full" | "avatar";
  dark?: boolean;
}) {
  const { avatarUrl, displayName, openIdentityPicker } = useTeamIdentity();
  const profile = TEAM_IDENTITIES[identity];
  const name = displayName || profile.name;
  const avatar = avatarUrl ? (
    <Image
      src={avatarUrl}
      alt=""
      width={28}
      height={28}
      className="size-7 shrink-0 rounded-full object-cover"
    />
  ) : (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
        dark ? "bg-[#E9B44C] text-[#1E1030]" : "bg-[#1C1330] text-white"
      }`}
    >
      {profile.initials}
    </span>
  );

  if (variant === "avatar") {
    return (
      <button
        type="button"
        onClick={openIdentityPicker}
        aria-label={`Signed in as ${name}. Switch person`}
        data-motion={dark ? "none" : undefined}
        className={`relative flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 ${
          dark ? "group/rail focus-visible:outline-[#E9B44C]" : "focus-visible:outline-[#7D4698]"
        }`}
      >
        <span className="transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/rail:scale-110 motion-reduce:transition-none">
          {avatar}
        </span>
        {dark && (
          <RailFlyout>
            {name}
            <span className="font-normal text-[#B9B0C8]">· Switch person</span>
          </RailFlyout>
        )}
      </button>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {avatar}
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-sm font-medium ${
            dark ? "text-[#F6F1E7]" : "text-[#1C1330]"
          }`}
        >
          {name}
        </span>
        <span
          className={`block truncate text-xs ${dark ? "text-[#B9B0C8]" : "text-[#6F6A78]"}`}
        >
          {profile.title}
        </span>
      </span>
      <button
        type="button"
        onClick={openIdentityPicker}
        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E9B44C] ${
          dark
            ? "text-[#F6F1E7] hover:bg-white/10"
            : "text-[#5F3378] hover:bg-[#F1ECF5]"
        }`}
      >
        Switch
      </button>
    </div>
  );
}

function visibleNavigation(accessLevel: TeamAccessLevel, pathname: string) {
  const visible = navigation.filter((item) => {
    if (accessLevel === "guest") return item.guestAllowed;
    if (item.guestOnly) return false;
    return accessLevel === "owner" || !item.ownerOnly;
  });
  // The longest matching href wins so /management/finance does not also
  // highlight /management.
  const activeHref = visible
    .filter(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return { visible, activeHref };
}

/**
 * Label that slides out of the dark rail when its trigger (a `group/rail`
 * element) is hovered or focused.
 */
function RailFlyout({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      role="presentation"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 flex -translate-y-1/2 -translate-x-1 scale-95 items-center gap-2 whitespace-nowrap rounded-full bg-[#1E1030] px-3 py-1.5 text-sm font-semibold text-[#F6F1E7] opacity-0 shadow-lg ring-1 ring-white/10 transition duration-150 ease-out group-hover/rail:translate-x-0 group-hover/rail:scale-100 group-hover/rail:opacity-100 group-focus-visible/rail:translate-x-0 group-focus-visible/rail:scale-100 group-focus-visible/rail:opacity-100 motion-reduce:transition-none"
    >
      {color && (
        <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: color }} />
      )}
      {children}
    </span>
  );
}

/** Desktop: a narrow rail of coloured icons; names appear on hover. */
function TeamRail({
  pathname,
  accessLevel,
}: {
  pathname: string;
  accessLevel: TeamAccessLevel;
}) {
  const { visible, activeHref } = visibleNavigation(accessLevel, pathname);

  return (
    <nav aria-label="Team Hub navigation">
      {NAV_GROUP_ORDER.map((group, groupIndex) => {
        const items = visible.filter((item) => item.group === group);
        if (!items.length) return null;
        return (
          <div key={group}>
            {groupIndex > 0 && (
              <div aria-hidden="true" className="mx-auto my-2 h-px w-6 bg-white/10" />
            )}
            <ul className="flex flex-col items-center gap-1">
              {items.map((item) => {
                const isActive = item.href === activeHref;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={item.label}
                      data-motion="none"
                      className="group/rail relative flex size-11 items-center justify-center rounded-xl outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[#E9B44C]"
                      style={{
                        backgroundColor: isActive
                          ? `color-mix(in srgb, ${item.color} 24%, transparent)`
                          : undefined,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 rounded-xl opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100"
                        style={{
                          backgroundColor: `color-mix(in srgb, ${item.color} 16%, transparent)`,
                        }}
                      />
                      <span
                        className="relative transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/rail:-rotate-6 group-hover/rail:scale-[1.18] motion-reduce:transition-none"
                        style={{ color: item.color }}
                      >
                        <TeamIcon
                          name={item.icon}
                          className={`size-5 ${isActive ? "stroke-[2.2]" : ""}`}
                        />
                      </span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                      )}
                      <RailFlyout color={item.color}>{item.label}</RailFlyout>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** Mobile menu: full labels with the same colour per item. */
function TeamNavigation({
  pathname,
  accessLevel,
  onNavigate,
}: {
  pathname: string;
  accessLevel: TeamAccessLevel;
  onNavigate?: () => void;
}) {
  const { visible, activeHref } = visibleNavigation(accessLevel, pathname);

  return (
    <nav aria-label="Team Hub navigation" className="space-y-4">
      {NAV_GROUP_ORDER.map((group) => {
        const items = visible.filter((item) => item.group === group);
        if (!items.length) return null;
        return (
          <div key={group}>
            <p className="mb-1 px-3 text-xs font-medium text-[#8A8494]">
              {NAV_GROUP_LABELS[group]}
            </p>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const isActive = item.href === activeHref;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-full px-3 py-2 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7D4698] ${
                        isActive
                          ? "bg-[#F1ECF5] font-semibold text-[#1C1330]"
                          : "text-[#5C4E66] hover:bg-[#F7F4F9] hover:text-[#1C1330]"
                      }`}
                    >
                      <span
                        className="flex size-7 items-center justify-center rounded-lg"
                        style={{
                          color: `color-mix(in srgb, ${item.color} 75%, #1E1030)`,
                          backgroundColor: `color-mix(in srgb, ${item.color} 18%, white)`,
                        }}
                      >
                        <TeamIcon name={item.icon} className="size-4" />
                      </span>
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function TeamHubShellContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAiWorkspacePath = pathname === "/team-hub/ai-workspace" || pathname.startsWith("/team-hub/ai-workspace/");
  const router = useRouter();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const {
    identity,
    accessLevel,
    isReady,
    isPickerOpen,
  } = useTeamIdentity();

  useEffect(() => {
    if (isAiWorkspacePath) return;
    if (isReady && (!identity || !accessLevel || isPickerOpen)) {
      const returnTo = `${pathname}${window.location.search}`;
      router.replace(
        `${TEAM_LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`,
      );
      return;
    }

    if (isReady && identity && pathname === "/team-hub") {
      router.replace(
        accessLevel === "guest"
          ? TEAM_GUEST_DEFAULT_PATH
          : "/team-hub/dashboard",
      );
    }
  }, [accessLevel, identity, isPickerOpen, isReady, isAiWorkspacePath, pathname, router]);

  if (isAiWorkspacePath) {
    return <div className="client-portal-theme min-h-screen bg-[#F3F1F7] text-[#1C1330]">{children}</div>;
  }

  if (!isReady) {
    return <div className="min-h-screen bg-[#F3F1F7]" />;
  }

  if (!identity || !accessLevel || isPickerOpen) {
    return <div className="min-h-screen bg-[#F3F1F7]" />;
  }

  return (
    <div className="client-portal-theme min-h-screen bg-[#F3F1F7] text-[#1C1330]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[68px] flex-col items-center bg-[#1E1030] py-4 md:flex">
        <Link
          href="/team-hub/dashboard"
          aria-label="Understory team portal"
          data-motion="none"
          className="group/rail relative rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#E9B44C]"
        >
          <Image
            src={understoryLogo}
            alt=""
            className="size-10 rounded-xl transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/rail:scale-110 motion-reduce:transition-none"
            priority
          />
          <RailFlyout>Understory team portal</RailFlyout>
        </Link>
        <div className="mt-5 flex-1">
          <TeamRail pathname={pathname} accessLevel={accessLevel} />
        </div>
        <div className="mt-3 border-t border-white/10 pt-3">
          <IdentityIndicator identity={identity} variant="avatar" dark />
        </div>
      </aside>

      <header className="sticky top-0 z-50 border-b border-[#E4DEF0] bg-white/95 px-4 py-2.5 backdrop-blur md:hidden">
        <div className="flex items-center justify-between gap-3">
          <Brand />
          <div className="flex items-center gap-2">
            <IdentityIndicator identity={identity} variant="avatar" />
            <button
              type="button"
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-team-navigation"
              onClick={() => setIsMobileMenuOpen((current) => !current)}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#E2DAE8] bg-white text-[#5F3378] transition hover:bg-[#F7F4F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7D4698]"
            >
              <TeamIcon
                name={isMobileMenuOpen ? "close" : "menu"}
                className="size-5"
              />
              <span className="sr-only">
                {isMobileMenuOpen ? "Close navigation" : "Open navigation"}
              </span>
            </button>
          </div>
        </div>

        {isMobileMenuOpen && (
          <div
            id="mobile-team-navigation"
            className="absolute inset-x-0 top-full max-h-[80vh] overflow-y-auto border-b border-[#E4DEF0] bg-white px-4 py-4 shadow-lg"
          >
            <TeamNavigation
              pathname={pathname}
              accessLevel={accessLevel}
              onNavigate={() => setIsMobileMenuOpen(false)}
            />
          </div>
        )}
      </header>

      <div
        className="min-h-screen md:pl-[68px]"
      >
        {children}
      </div>
    </div>
  );
}

export function TeamHubShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (pathname === TEAM_LOGIN_PATH) {
    return children;
  }

  return (
    <TeamIdentityProvider>
      <TeamHubShellContent>{children}</TeamHubShellContent>
    </TeamIdentityProvider>
  );
}
