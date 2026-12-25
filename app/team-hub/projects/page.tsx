"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ClientSelect } from "@/app/_components/ClientSelect";
import {
  TEAM_IDENTITIES,
  TEAM_MEMBER_PROFILES,
  useTeamIdentity,
} from "@/app/team-hub/_components/TeamIdentity";
import {
  DIVISIONS,
  DIVISION_LABELS,
  DIVISION_TASK_STATUSES,
  DIVISION_TASK_STATUS_DETAILS,
  EMPTY_CONTENT_BRIEF_DATA,
  normalizeContentBriefData,
  specializedDivisionHref,
  type Division,
  type DivisionTaskStatus,
  type DivisionTaskTemplate,
} from "@/lib/division-tasks";
import { supabase } from "@/lib/supabase";
import { DEFAULT_TASK_WATCHER_USERNAMES } from "@/lib/team-assignments";
import { projectInputClass } from "@/lib/project-client-theme";
import { TeamButton, TeamModal } from "../_components/TeamHubUi";
import {
  ITEM_STATUS_META,
  SPRINTS_MIGRATION,
  createSprint,
  deleteSprint,
  formatSprintRange,
  itemStatusesFor,
  loadSprintTasks,
  withTaskSprints,
  loadSprints,
  nextSprintDraft,
  saveTaskSprint,
  updateSprint,
  loadDivisionCounts,
  loadDivisionItems,
  loadTeamProfiles,
  saveItemFields,
  saveWebsiteColumn,
  websiteItemStatus,
  type ItemFieldsPatch,
  saveItemDates,
  saveItemStatus,
  summarizeItems,
  type ItemGroup,
  type ItemStatus,
  type Sprint,
  type SprintTask,
  type SprintDraft,
  type WorkItem,
} from "@/lib/project-items";
import { ProjectBoard } from "./_components/ProjectBoard";
import { ProjectSprints } from "./_components/ProjectSprints";
import { SectionArt } from "./_components/SectionArt";
import {
  EmptyState,
  PageHeader,
  SegmentedControl,
} from "../_components/WorkUi";
import { ItemDrawer } from "./_components/ItemDrawer";
import {
  ProjectTimeline,
  type TimelineHandle,
  type TimelineScale,
} from "./_components/ProjectTimeline";
import {
  CardMenu,
  EMPTY_FILTERS,
  AttentionLine,
  TaskCard,
  filterGroups,
  hasActiveFilters,
  sortCardTasks,
  type CardTask,
  type ItemFilters,
  type QuickFilter,
} from "./_components/ProjectWorkViews";
import { useProjectTheme } from "./_components/ProjectThemeProvider";
import { BrandBackdrop } from "./_components/BrandBackdrop";
import {
  TaskMentionInput,
  TaskMentionTextarea,
  extractMentionedUsernames,
} from "./_components/TaskMentionTextarea";

type DivisionTask = {
  id: string;
  client_id: string;
  division: Division;
  title: string;
  description: string | null;
  status: DivisionTaskStatus;
  template_type: DivisionTaskTemplate;
  content_brief_data: unknown;
  filming_card_data: unknown;
  research_entries: unknown;
  figjam_embed_url: string | null;
  assignee_usernames: string[];
  watcher_usernames: string[];
  mentioned_usernames: string[];
  start_date: string | null;
  due_date: string | null;
  created_at: string;
};

type TeamMember = {
  team_username: string;
  full_name: string;
  avatar_url: string | null;
};

type ProjectClient = {
  id: string;
  name: string;
  slug: string;
};

type ProjectView = "cards" | "board" | "timeline";

const PROJECT_VIEWS: ProjectView[] = ["cards", "board", "timeline"];
/** Every status a cross-division list can show, in workflow order. */
const ALL_ITEM_STATUSES = Array.from(
  new Set([...itemStatusesFor("social-media"), ...itemStatusesFor("website")]),
).sort((a, b) => ITEM_STATUS_META[a].stage - ITEM_STATUS_META[b].stage);

type Toast = { text: string; tone?: "error"; undo?: () => void };

const VIEW_STORAGE_KEY = "understory.projects.view";

type TemplateOption = {
  id: DivisionTaskTemplate;
  label: string;
  description: string;
  defaultTitle: string;
};

const socialMediaTemplates: TemplateOption[] = [
  {
    id: "content_brief",
    label: "Content brief",
    description:
      "Define the campaign goal, audience, key messages, themes, and due date.",
    defaultTitle: "Content brief",
  },
  {
    id: "content_calendar",
    label: "Social Content Calendar",
    description:
      "Plan, produce, approve, schedule, and archive social content in one workspace.",
    defaultTitle: "Social Content Calendar",
  },
  {
    id: "analytics_results_hub",
    label: "Social media content research",
    description:
      "Log reference links, formats, hooks, storytelling approaches, and trending audio.",
    defaultTitle: "Social media content research",
  },
];

function taskDisplayTitle(task: DivisionTask) {
  if (task.template_type === "content_calendar") {
    return "Social Content Calendar";
  }
  return task.title;
}

const genericTemplate: TemplateOption = {
  id: "generic",
  label: "Blank task",
  description: "Start with a title, description, and status.",
  defaultTitle: "",
};

/** Division icon on its division colour (see --division-* in globals.css). */
function DivisionBadge({
  division,
  size = "md",
  solid = false,
  labelled = false,
}: {
  division: Division;
  size?: "xs" | "sm" | "md";
  /** Filled with the division colour (the selected tab). */
  solid?: boolean;
  /** Names the division for hover and screen readers (outside the tabs). */
  labelled?: boolean;
}) {
  return (
    <span
      aria-hidden={labelled ? undefined : "true"}
      aria-label={labelled ? DIVISION_LABELS[division] : undefined}
      role={labelled ? "img" : undefined}
      title={labelled ? DIVISION_LABELS[division] : undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg transition-[transform,background-color,color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/tab:-rotate-8 group-hover/tab:scale-115 motion-reduce:transition-none ${
        size === "xs"
          ? "size-6 rounded-md [&>svg]:size-3.5"
          : size === "sm"
            ? "size-7 [&>svg]:size-4"
            : "size-8 [&>svg]:size-[18px]"
      }`}
      style={{
        backgroundColor: solid
          ? `var(--division-${division})`
          : `var(--division-${division}-soft)`,
        color: solid ? "#ffffff" : `var(--division-${division})`,
      }}
    >
      <DivisionIcon division={division} />
    </span>
  );
}

/**
 * One large tile in the section row (Sprints, then each division). The
 * selected tile is filled with its colour. On hover the tile lifts and its
 * illustration animates.
 */
function SectionTile({
  label,
  colour,
  soft,
  art,
  detail,
  late = 0,
  active,
  onSelect,
}: {
  label: string;
  colour: string;
  soft: string;
  /** Colour illustration, top right (SectionArt). */
  art: ReactNode;
  detail: string;
  late?: number;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      data-motion="none"
      onClick={onSelect}
      className="section-tile group/tile relative flex min-h-[136px] flex-col items-start overflow-hidden rounded-2xl border p-4 text-left transition-[transform,box-shadow,background-color,border-color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] hover:-translate-y-1 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      style={{
        backgroundColor: active ? colour : "var(--card)",
        borderColor: active ? colour : "var(--border)",
        color: active ? "#ffffff" : "var(--foreground)",
        boxShadow: active
          ? `0 10px 24px -10px ${colour}`
          : "0 1px 2px rgb(0 0 0 / 0.04)",
      }}
    >
      {/* Soft wash in the tile colour that fades in on hover. */}
      {!active && (
        <span
          aria-hidden="true"
          className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/tile:opacity-100"
          style={{
            background: `radial-gradient(130% 120% at 0% 0%, ${soft}, transparent 70%)`,
          }}
        />
      )}
      {/* Colour illustration that comes alive on hover. */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-3 top-3 size-[68px] transition-[filter,opacity] duration-300 ${
          active
            ? "drop-shadow-sm"
            : "opacity-60 grayscale group-hover/tile:opacity-100 group-hover/tile:drop-shadow-sm group-hover/tile:grayscale-0 group-focus-visible/tile:opacity-100 group-focus-visible/tile:grayscale-0"
        }`}
      >
        {art}
      </span>
      <span
        aria-hidden="true"
        className={`relative mb-auto h-1.5 w-8 rounded-full transition-[background-color,width] duration-300 ${
          active
            ? "bg-white/70"
            : "bg-[var(--border)] group-hover/tile:w-12 group-hover/tile:bg-[var(--tile)]"
        }`}
        style={{ "--tile": colour } as React.CSSProperties}
      />
      <span className="relative mt-auto block pt-3 text-base font-semibold leading-tight">
        {label}
      </span>
      <span
        className="relative mt-0.5 flex items-center gap-1.5 text-sm"
        style={{ color: active ? "rgb(255 255 255 / 0.85)" : "var(--muted-foreground)" }}
      >
        {detail}
        {late > 0 && (
          <span
            className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${
              active ? "bg-white/25 text-white" : "bg-[var(--danger-soft)] text-[var(--danger-ink)]"
            }`}
          >
            {late} late
          </span>
        )}
      </span>
    </button>
  );
}

function DivisionIcon({ division }: { division: Division }) {
  const paths = {
    "social-media": (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <path d="M17.5 6.5h.01" />
      </>
    ),
    website: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M7 6.5h.01M10 6.5h.01" />
      </>
    ),
    ads: (
      <>
        <path d="m4 13 12-5v10L4 13Z" />
        <path d="M16 10h2a3 3 0 0 1 0 6h-2M6 14l1 6h4l-2-7" />
      </>
    ),
    branding: (
      <>
        <path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h3.5A5.5 5.5 0 0 0 21 7.5C21 5 17 3 12 3Z" />
        <circle cx="8" cy="9" r="1" fill="currentColor" stroke="none" />
        <circle cx="11" cy="6.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="15" cy="7" r="1" fill="currentColor" stroke="none" />
      </>
    ),
    event: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4M17 3v4M3 10h18" />
        <path d="m9 16 2 2 4-5" />
      </>
    ),
    strategy: (
      <>
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none" />
        <path d="m15 9 5-5M17 4h3v3" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[division]}
    </svg>
  );
}

function MemberAvatar({
  member,
  size = "small",
}: {
  member: TeamMember;
  size?: "small" | "large";
}) {
  const sizeClass = size === "large" ? "size-10" : "size-7";
  const textClass = size === "large" ? "text-sm" : "text-xs";

  return member.avatar_url ? (
    <Image
      src={member.avatar_url}
      alt=""
      width={size === "large" ? 40 : 28}
      height={size === "large" ? 40 : 28}
      className={`${sizeClass} shrink-0 rounded-full object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-[var(--primary)] font-bold text-[var(--primary-foreground)] ${textClass}`}
    >
      {member.full_name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

const fallbackTeamMembers: TeamMember[] = TEAM_MEMBER_PROFILES.map(
  (member) => ({
    team_username: member.username,
    full_name: member.name,
    avatar_url: null,
  }),
);

export default function TeamHubProjectsPage() {
  const {
    accessLevel,
    identity,
    displayName,
    isReady: isIdentityReady,
  } = useTeamIdentity();
  const commentAuthor =
    displayName || (identity ? TEAM_IDENTITIES[identity].name : "Team");
  const isOwner = isIdentityReady && accessLevel === "owner";
  const [division, setDivision] = useState<Division>("social-media");
  const { client, isReady: isClientReady, setClient } = useProjectTheme();
  const [clients, setClients] = useState<ProjectClient[]>([]);
  const [areClientsLoading, setAreClientsLoading] = useState(true);
  const [clientId, setClientId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<DivisionTask[]>([]);
  const [teamMembers, setTeamMembers] =
    useState<TeamMember[]>(fallbackTeamMembers);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isChoosingTemplate, setIsChoosingTemplate] = useState(false);
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [selectedTemplate, setSelectedTemplate] =
    useState<DivisionTaskTemplate>("generic");
  const [isSaving, setIsSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<DivisionTaskStatus>("planning");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [taskToDelete, setTaskToDelete] = useState<DivisionTask | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [taskToAssign, setTaskToAssign] = useState<DivisionTask | null>(null);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [isSavingAssignees, setIsSavingAssignees] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [taskToSchedule, setTaskToSchedule] = useState<DivisionTask | null>(
    null,
  );
  const [startDateDraft, setStartDateDraft] = useState("");
  const [deadlineDraft, setDeadlineDraft] = useState("");
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);
  const [deadlineError, setDeadlineError] = useState<string | null>(null);
  // Team Hub pages only render after the identity check on the client, so
  // reading localStorage during the first render cannot cause a mismatch.
  const [view, setViewState] = useState<ProjectView>(() => {
    if (typeof window === "undefined") return "cards";
    const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
    // "list" was an older view; the board covers it now. "sprints" is its
    // own section now (see showSprints).
    if (stored === "list") return "board";
    if (stored === "sprints") return "board";
    return PROJECT_VIEWS.includes(stored as ProjectView)
      ? (stored as ProjectView)
      : "cards";
  });
  // Sprints span every division, so they are a section of their own above
  // the division tabs rather than a view inside one division.
  const [showSprints, setShowSprints] = useState(() =>
    typeof window === "undefined"
      ? false
      : window.localStorage.getItem(VIEW_STORAGE_KEY) === "sprints",
  );
  const [reeditRequest, setReeditRequest] = useState<{
    item: WorkItem;
    status: ItemStatus;
  } | null>(null);
  const [isReediting, setIsReediting] = useState(false);
  const [sprintTasks, setSprintTasks] = useState<SprintTask[]>([]);
  const [sprintTasksAvailable, setSprintTasksAvailable] = useState(false);
  const [itemDivisions, setItemDivisions] = useState<Map<string, Division>>(
    () => new Map(),
  );
  const [scale, setScale] = useState<TimelineScale>("day");
  const [filters, setFilters] = useState<ItemFilters>(EMPTY_FILTERS);
  const [groups, setGroups] = useState<ItemGroup[] | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [itemsRevision, setItemsRevision] = useState(0);
  const [divisionCounts, setDivisionCounts] = useState<Awaited<
    ReturnType<typeof loadDivisionCounts>
  > | null>(null);
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [sprintsAvailable, setSprintsAvailable] = useState(false);
  const [sprintEditor, setSprintEditor] = useState<{
    sprint: Sprint | null;
    draft: SprintDraft;
  } | null>(null);
  const [sprintToDelete, setSprintToDelete] = useState<Sprint | null>(null);
  const [isSavingSprint, setIsSavingSprint] = useState(false);
  const [sprintError, setSprintError] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const timelineRef = useRef<TimelineHandle>(null);
  const profilesRef = useRef<Awaited<
    ReturnType<typeof loadTeamProfiles>
  > | null>(null);
  const loadedItemsKeyRef = useRef<string | null>(null);

  const setView = useCallback((next: ProjectView) => {
    setViewState(next);
    window.localStorage.setItem(VIEW_STORAGE_KEY, next);
  }, []);
  const openSection = useCallback(
    (next: Division | "sprints") => {
      if (next === "sprints") {
        setShowSprints(true);
        window.localStorage.setItem(VIEW_STORAGE_KEY, "sprints");
      } else {
        setShowSprints(false);
        setDivision(next);
        window.localStorage.setItem(VIEW_STORAGE_KEY, view);
      }
      setFilters(EMPTY_FILTERS);
      setOpenItemId(null);
    },
    [view],
  );
  const closeItemDrawer = useCallback(() => setOpenItemId(null), []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Work items for the selected client and division. Realtime changes and
  // saves bump itemsRevision; only a client/division switch shows a skeleton.
  useEffect(() => {
    if (!clientId) return;
    let isActive = true;
    const key = `${clientId}:${showSprints ? "sprints" : division}`;
    if (loadedItemsKeyRef.current !== key) setGroups(null);

    async function loadItems() {
      try {
        profilesRef.current ??= await loadTeamProfiles();
        const sprintResult = await loadSprints(clientId!);
        const scope = showSprints ? DIVISIONS : [division];
        const perDivision = await Promise.all(
          scope.map((entry) =>
            loadDivisionItems({
              clientId: clientId!,
              clientSlug: client,
              division: entry,
              profiles: profilesRef.current!,
              withSprints: sprintResult.available,
            }),
          ),
        );
        if (!isActive) return;
        const divisionsById = new Map<string, Division>();
        perDivision.forEach((entryGroups, index) => {
          for (const group of entryGroups) {
            for (const item of group.items) {
              divisionsById.set(item.id, scope[index]);
            }
          }
        });
        const nextGroups = sprintResult.available
          ? await withTaskSprints(clientId!, perDivision.flat())
          : perDivision.flat();
        const sprintTaskResult = showSprints
          ? await loadSprintTasks({
              clientId: clientId!,
              clientSlug: client,
              profiles: profilesRef.current!,
              groups: nextGroups,
            })
          : null;
        if (!isActive) return;
        loadedItemsKeyRef.current = key;
        setItemDivisions(divisionsById);
        if (sprintTaskResult) {
          setSprintTasks(sprintTaskResult.tasks);
          setSprintTasksAvailable(sprintTaskResult.available);
        }
        setSprints(sprintResult.sprints);
        setSprintsAvailable(sprintResult.available);
        setGroups(nextGroups);
        setItemsError(null);
      } catch (caught) {
        if (!isActive) return;
        setGroups([]);
        setItemsError(
          `Could not load work items: ${
            caught instanceof Error ? caught.message : "Unknown error"
          }`,
        );
      }
    }

    void loadItems();
    return () => {
      isActive = false;
    };
  }, [client, clientId, division, itemsRevision, showSprints]);

  useEffect(() => {
    if (!clientId) return;
    const tables = showSprints
      ? ["division_tasks", "tasks", "division_task_items", "website_tasks"]
      : [division === "social-media" ? "tasks" : "division_task_items"];
    let timer = 0;
    const refresh = () => {
      // Coalesce bursts (one save can touch several rows).
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => setItemsRevision((current) => current + 1),
        400,
      );
    };
    let channel = supabase.channel(
      `project-items-${clientId}-${showSprints ? "sprints" : division}`,
    );
    for (const table of tables) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        refresh,
      );
    }
    if (sprintsAvailable) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_sprints" },
        refresh,
      );
    }
    channel.subscribe();
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [clientId, division, showSprints, sprintsAvailable]);

  useEffect(() => {
    if (!clientId) return;
    let isActive = true;
    loadDivisionCounts(clientId)
      .then((counts) => {
        if (isActive) setDivisionCounts(counts);
      })
      .catch(() => {
        if (isActive) setDivisionCounts(null);
      });
    return () => {
      isActive = false;
    };
  }, [clientId, itemsRevision, tasks.length]);

  const clientOptions = clients.map((option) => ({
    value: option.slug,
    label: option.name,
  }));
  const clientName =
    clients.find((option) => option.slug === client)?.name ?? client;
  const availableSocialMediaTemplates = socialMediaTemplates.filter(
    (template) =>
      template.id !== "content_calendar" ||
      !tasks.some((task) => task.template_type === "content_calendar"),
  );

  useEffect(() => {
    let isActive = true;

    async function loadClients() {
      setAreClientsLoading(true);
      const { data, error: clientsError } = await supabase
        .from("clients")
        .select("id, name, slug")
        .order("name", { ascending: true });

      if (!isActive) return;
      if (clientsError) {
        setError(`Could not load clients: ${clientsError.message}`);
        setAreClientsLoading(false);
        return;
      }

      const nextClients = (data ?? []) as ProjectClient[];
      setClients(nextClients);
      if (
        nextClients.length > 0 &&
        !nextClients.some((option) => option.slug === client)
      ) {
        setClient(nextClients[0].slug);
      }
      setAreClientsLoading(false);
    }

    void loadClients();
    return () => {
      isActive = false;
    };
  }, [client, setClient]);

  useEffect(() => {
    let isActive = true;

    async function loadTeamMembers() {
      const { data, error: directoryError } = await supabase
        .from("team_profile_directory")
        .select("team_username, full_name, avatar_url")
        .order("full_name", { ascending: true });

      if (!isActive || directoryError || !data?.length) return;
      setTeamMembers(data as TeamMember[]);
    }

    void loadTeamMembers();
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!isClientReady) return;
    let isActive = true;

    async function loadTasks() {
      setIsLoading(true);
      setError(null);
      setClientId(null);

      const { data: clientRecord, error: clientError } = await supabase
        .from("clients")
        .select("id")
        .eq("slug", client)
        .single();

      if (!isActive) return;
      if (clientError || !clientRecord) {
        setTasks([]);
        setError(
          `Could not load ${clientName}: ${
            clientError?.message ?? "Client not found."
          }`,
        );
        setIsLoading(false);
        return;
      }

      setClientId(clientRecord.id);
      const { data, error: taskError } = await supabase
        .from("division_tasks")
        .select(
          "id, client_id, division, title, description, status, template_type, content_brief_data, filming_card_data, research_entries, figjam_embed_url, assignee_usernames, watcher_usernames, mentioned_usernames, start_date, due_date, created_at",
        )
        .eq("client_id", clientRecord.id)
        .eq("division", division)
        .order("created_at", { ascending: false });

      if (!isActive) return;
      if (taskError) {
        setTasks([]);
        setError(`Could not load division tasks: ${taskError.message}`);
      } else {
        setTasks(
          ((data ?? []) as DivisionTask[]).filter(
            (task) => task.template_type !== "internal_approval",
          ),
        );
      }
      setIsLoading(false);
    }

    void loadTasks();
    return () => {
      isActive = false;
    };
  }, [client, clientName, division, isClientReady]);

  function selectClient(value: string) {
    setClient(value);
  }

  function closeTaskModal() {
    if (isSaving) return;
    setIsAddingTask(false);
    setTitle("");
    setDescription("");
    setStatus("planning");
    setStartDate("");
    setDueDate("");
    setSelectedTemplate("generic");
  }

  function chooseTemplate(template: TemplateOption) {
    setSelectedTemplate(template.id);
    setTitle(template.defaultTitle);
    setDescription("");
    setStatus("planning");
    setStartDate("");
    setDueDate("");
    setIsChoosingTemplate(false);
    setIsAddingTask(true);
  }

  async function addTask() {
    if (!clientId || !title.trim() || isSaving) return;
    if (startDate && dueDate && startDate > dueDate) {
      setError("The project start date must be on or before its deadline.");
      return;
    }

    setIsSaving(true);
    setError(null);
    const mentionedUsernames = extractMentionedUsernames(
      `${title}\n${description}`,
      teamMembers,
    );
    const { data, error: insertError } = await supabase
      .from("division_tasks")
      .insert({
        client_id: clientId,
        division,
        title: title.trim(),
        description: description.trim() || null,
        status,
        start_date: startDate || null,
        due_date: dueDate || null,
        template_type: selectedTemplate,
        content_brief_data:
          selectedTemplate === "content_brief"
            ? { ...EMPTY_CONTENT_BRIEF_DATA, due_date: dueDate }
            : null,
        filming_card_data: null,
        research_entries: [],
        mentioned_usernames: mentionedUsernames,
        watcher_usernames: Array.from(
          new Set([...DEFAULT_TASK_WATCHER_USERNAMES, ...mentionedUsernames]),
        ),
      })
      .select(
        "id, client_id, division, title, description, status, template_type, content_brief_data, filming_card_data, research_entries, figjam_embed_url, assignee_usernames, watcher_usernames, mentioned_usernames, start_date, due_date, created_at",
      )
      .single();
    setIsSaving(false);

    if (insertError || !data) {
      setError(
        insertError &&
          /division.*check|check constraint/i.test(insertError.message) &&
          division === "strategy"
          ? `The Strategy division needs a database update first: apply ${SPRINTS_MIGRATION} in Supabase.`
          : `Could not add the task: ${insertError?.message ?? "No task returned."}`,
      );
      return;
    }

    setTasks((current) => [data as DivisionTask, ...current]);
    closeTaskModal();
  }

  async function deleteTask() {
    if (!isOwner || !taskToDelete || isDeleting) return;

    setIsDeleting(true);
    setError(null);
    const { error: deleteError } = await supabase
      .from("division_tasks")
      .delete()
      .eq("id", taskToDelete.id);
    setIsDeleting(false);

    if (deleteError) {
      setError(`Could not delete the task: ${deleteError.message}`);
      return;
    }

    setTasks((current) =>
      current.filter((task) => task.id !== taskToDelete.id),
    );
    setTaskToDelete(null);
  }

  function openPeoplePicker(task: DivisionTask) {
    if (!isOwner) return;
    setTaskToAssign(task);
    setSelectedAssignees(task.assignee_usernames ?? []);
    setAssignmentError(null);
  }

  function closePeoplePicker() {
    if (isSavingAssignees) return;
    setTaskToAssign(null);
    setSelectedAssignees([]);
    setAssignmentError(null);
  }

  function toggleAssignee(username: string) {
    setSelectedAssignees((current) =>
      current.includes(username)
        ? current.filter((candidate) => candidate !== username)
        : [...current, username],
    );
    setAssignmentError(null);
  }

  async function saveAssignees() {
    if (!isOwner || !taskToAssign || isSavingAssignees) return;

    setIsSavingAssignees(true);
    setAssignmentError(null);
    const { error: updateError } = await supabase
      .from("division_tasks")
      .update({ assignee_usernames: selectedAssignees })
      .eq("id", taskToAssign.id);
    setIsSavingAssignees(false);

    if (updateError) {
      setAssignmentError(
        `Could not save people on this task: ${updateError.message}`,
      );
      return;
    }

    setTasks((current) =>
      current.map((task) =>
        task.id === taskToAssign.id
          ? { ...task, assignee_usernames: selectedAssignees }
          : task,
      ),
    );
    closePeoplePicker();
  }

  function openDeadlineEditor(task: DivisionTask) {
    if (!isOwner) return;
    setTaskToSchedule(task);
    setStartDateDraft(task.start_date ?? "");
    setDeadlineDraft(task.due_date ?? "");
    setDeadlineError(null);
  }

  function closeDeadlineEditor() {
    if (isSavingDeadline) return;
    setTaskToSchedule(null);
    setStartDateDraft("");
    setDeadlineDraft("");
    setDeadlineError(null);
  }

  async function saveDeadline() {
    if (!isOwner || !taskToSchedule || isSavingDeadline) return;
    if (startDateDraft && deadlineDraft && startDateDraft > deadlineDraft) {
      setDeadlineError("The start date must be on or before the deadline.");
      return;
    }
    const nextStartDate = startDateDraft || null;
    const nextDueDate = deadlineDraft || null;
    setIsSavingDeadline(true);
    setDeadlineError(null);

    const update: {
      start_date: string | null;
      due_date: string | null;
      content_brief_data?: typeof EMPTY_CONTENT_BRIEF_DATA;
    } = { start_date: nextStartDate, due_date: nextDueDate };
    if (taskToSchedule.template_type === "content_brief") {
      update.content_brief_data = {
        ...normalizeContentBriefData(taskToSchedule.content_brief_data),
        due_date: deadlineDraft,
      };
    }

    const { error: updateError } = await supabase
      .from("division_tasks")
      .update(update)
      .eq("id", taskToSchedule.id);
    setIsSavingDeadline(false);

    if (updateError) {
      setDeadlineError(`Could not save the deadline: ${updateError.message}`);
      return;
    }

    setTasks((current) =>
      current.map((task) =>
        task.id === taskToSchedule.id
          ? {
              ...task,
              start_date: nextStartDate,
              due_date: nextDueDate,
              ...(update.content_brief_data
                ? { content_brief_data: update.content_brief_data }
                : {}),
            }
          : task,
      ),
    );
    closeDeadlineEditor();
  }

  const statuses = showSprints ? ALL_ITEM_STATUSES : itemStatusesFor(division);
  const allItems = useMemo(
    () => (groups ?? []).flatMap((group) => group.items),
    [groups],
  );
  const summary = useMemo(() => summarizeItems(allItems), [allItems]);
  // Board and Sprints show finished work (Done lane, sprint progress); the
  // timeline and task cards leave it out.
  const groupsWithDone = useMemo(
    () => filterGroups(groups ?? [], { ...filters, hideDone: false }),
    [filters, groups],
  );
  const filteredGroups = useMemo(
    () => filterGroups(groups ?? [], filters),
    [filters, groups],
  );
  const assigneeOptions = useMemo(() => {
    const members = new Map<string, string>();
    for (const item of allItems) {
      for (const member of item.assignees) {
        members.set(member.team_username, member.full_name);
      }
    }
    return Array.from(members, ([value, label]) => ({ value, label })).sort(
      (a, b) => a.label.localeCompare(b.label),
    );
  }, [allItems]);
  const openItem = openItemId
    ? (allItems.find((item) => item.id === openItemId) ?? null)
    : null;
  const openItemGroupTitle = openItem
    ? (groups?.find((group) => group.taskId === openItem.groupId)?.taskTitle ??
      "")
    : "";

  const cardTasks = useMemo(() => {
    const groupsById = new Map(
      (groups ?? []).map((group) => [group.taskId, group]),
    );
    const websiteGroup =
      division === "website" && tasks.length === 1 ? groups?.[0] : undefined;
    const search = filters.search.trim().toLocaleLowerCase();
    return sortCardTasks(
      tasks
        .filter(
          (task) =>
            !search ||
            taskDisplayTitle(task).toLocaleLowerCase().includes(search),
        )
        .map((task): CardTask => {
          const specializedHref = specializedDivisionHref(
            task.division,
            client,
            task.id,
            task.template_type,
          );
          return {
            id: task.id,
            title: taskDisplayTitle(task),
            href: specializedHref ?? `/team-hub/projects/${task.id}`,
            isResearchLog: task.template_type === "analytics_results_hub",
            description: task.description,
            manualStatus: task.status,
            dueDate: task.due_date,
            assignees: (task.assignee_usernames ?? [])
              .map((username) =>
                teamMembers.find((member) => member.team_username === username),
              )
              .filter((member): member is TeamMember => Boolean(member)),
            items: (websiteGroup ?? groupsById.get(task.id))?.items ?? [],
          };
        }),
    );
  }, [client, division, filters.search, groups, tasks, teamMembers]);

  function updateItemLocally(id: string, patch: Partial<WorkItem>) {
    setGroups((current) =>
      current
        ? current.map((group) => ({
            ...group,
            items: group.items.map((item) =>
              item.id === id ? { ...item, ...patch } : item,
            ),
          }))
        : current,
    );
  }

  function showToast(next: Toast) {
    setToast(next);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 6000);
  }

  async function moveItem(item: WorkItem, startDate: string, dueDate: string) {
    const previous = { startDate: item.startDate, dueDate: item.dueDate };
    updateItemLocally(item.id, { startDate, dueDate });
    try {
      await saveItemDates(item, startDate, dueDate);
      showToast({
        text: `Moved “${item.title}” to ${
          startDate === dueDate ? dueDate : `${startDate} → ${dueDate}`
        }`,
        undo: () => {
          updateItemLocally(item.id, previous);
          setToast(null);
          void saveItemDates(item, previous.startDate, previous.dueDate).catch(
            (caught: Error) =>
              showToast({ text: caught.message, tone: "error" }),
          );
        },
      });
    } catch (caught) {
      updateItemLocally(item.id, previous);
      showToast({
        text:
          caught instanceof Error ? caught.message : "Could not save dates.",
        tone: "error",
      });
    }
  }

  async function changeItemStatus(item: WorkItem, nextStatus: ItemStatus) {
    await saveItemStatus(item, nextStatus);
    updateItemLocally(item.id, { status: nextStatus });
  }

  async function changeItemDates(
    item: WorkItem,
    startDate: string | null,
    dueDate: string | null,
  ) {
    await saveItemDates(item, startDate, dueDate);
    updateItemLocally(item.id, { startDate, dueDate });
  }

  async function moveItemStatus(item: WorkItem, nextStatus: ItemStatus) {
    // A posted post going back for a re-edit cannot be undone, so ask first.
    if (item.status === "posted") {
      setReeditRequest({ item, status: nextStatus });
      return;
    }
    const previous = item.status;
    updateItemLocally(item.id, { status: nextStatus });
    try {
      await saveItemStatus(item, nextStatus);
      showToast({
        text: `“${item.title}” → ${ITEM_STATUS_META[nextStatus].label}`,
        undo: () => {
          updateItemLocally(item.id, { status: previous });
          setToast(null);
          void saveItemStatus({ ...item, status: nextStatus }, previous).catch(
            (caught: Error) =>
              showToast({ text: caught.message, tone: "error" }),
          );
        },
      });
    } catch (caught) {
      updateItemLocally(item.id, { status: previous });
      showToast({
        text:
          caught instanceof Error ? caught.message : "Could not save status.",
        tone: "error",
      });
    }
  }



  async function changeItemFields(item: WorkItem, patch: ItemFieldsPatch) {
    await saveItemFields(item, patch);
    const local: Partial<WorkItem> = {};
    if (patch.title !== undefined) local.title = patch.title.trim();
    if (patch.description !== undefined) local.description = patch.description?.trim() || null;
    if (patch.assigneeUsernames !== undefined) {
      local.assignees = patch.assigneeUsernames.map(
        (username) =>
          teamMembers.find((member) => member.team_username === username) ??
          profilesRef.current?.get(username) ?? {
            team_username: username,
            full_name: username,
            avatar_url: null,
          },
      );
    }
    updateItemLocally(item.id, local);
  }

  async function changeWebsiteColumn(item: WorkItem, column: string) {
    await saveWebsiteColumn(item, column);
    updateItemLocally(item.id, {
      websiteColumn: column,
      status: websiteItemStatus(column),
    });
  }

  async function confirmReedit() {
    if (!reeditRequest) return;
    const { item, status: nextStatus } = reeditRequest;
    setIsReediting(true);
    try {
      await saveItemStatus(item, nextStatus);
      updateItemLocally(item.id, { status: nextStatus });
      setReeditRequest(null);
      showToast({ text: `“${item.title}” is back in progress for a re-edit` });
    } catch (caught) {
      showToast({
        text:
          caught instanceof Error ? caught.message : "Could not save status.",
        tone: "error",
      });
    } finally {
      setIsReediting(false);
    }
  }

  const visibleSprintTasks = useMemo(() => {
    const search = filters.search.trim().toLocaleLowerCase();
    return sprintTasks.filter(
      (task) =>
        (!search || task.title.toLocaleLowerCase().includes(search)) &&
        (!filters.assignee ||
          task.assignees.some((member) => member.team_username === filters.assignee) ||
          task.items.some((item) =>
            item.assignees.some((member) => member.team_username === filters.assignee),
          )),
    );
  }, [filters.assignee, filters.search, sprintTasks]);

  async function moveTasksToSprint(
    moving: SprintTask[],
    sprintId: string | null,
  ) {
    const previous = moving.map((task) => ({ id: task.id, sprintId: task.sprintId }));
    const setLocal = (entries: { id: string; sprintId: string | null }[]) =>
      setSprintTasks((current) =>
        current.map((task) => {
          const entry = entries.find((candidate) => candidate.id === task.id);
          return entry ? { ...task, sprintId: entry.sprintId } : task;
        }),
      );
    setLocal(moving.map((task) => ({ id: task.id, sprintId })));
    try {
      await Promise.all(moving.map((task) => saveTaskSprint(task.id, sprintId)));
      const target = sprintId
        ? (sprints.find((sprint) => sprint.id === sprintId)?.name ?? "sprint")
        : "Backlog";
      showToast({
        text:
          moving.length === 1
            ? `Moved “${moving[0].title}” to ${target}`
            : `Moved ${moving.length} tasks to ${target}`,
        undo: () => {
          setToast(null);
          setLocal(previous);
          void Promise.all(
            previous.map((entry) => saveTaskSprint(entry.id, entry.sprintId)),
          ).catch((caught: Error) =>
            showToast({ text: caught.message, tone: "error" }),
          );
        },
      });
    } catch (caught) {
      setLocal(previous);
      showToast({
        text:
          caught instanceof Error ? caught.message : "Could not move the task.",
        tone: "error",
      });
    }
  }



  function openSprintEditor(sprint: Sprint | null) {
    setSprintError(null);
    setSprintEditor({
      sprint,
      draft: sprint
        ? {
            name: sprint.name,
            goal: sprint.goal ?? "",
            startDate: sprint.startDate,
            endDate: sprint.endDate,
          }
        : nextSprintDraft(sprints),
    });
  }

  async function saveSprintEditor() {
    if (!sprintEditor || !clientId || isSavingSprint) return;
    const { draft, sprint } = sprintEditor;
    if (!draft.name.trim()) {
      setSprintError("Give the sprint a name.");
      return;
    }
    if (!draft.startDate || !draft.endDate || draft.startDate > draft.endDate) {
      setSprintError("The sprint must start on or before its end date.");
      return;
    }
    setIsSavingSprint(true);
    setSprintError(null);
    try {
      if (sprint) await updateSprint(sprint.id, draft);
      else await createSprint(clientId, draft);
      setSprintEditor(null);
      setItemsRevision((current) => current + 1);
    } catch (caught) {
      setSprintError(
        caught instanceof Error ? caught.message : "Could not save the sprint.",
      );
    } finally {
      setIsSavingSprint(false);
    }
  }

  async function confirmDeleteSprint() {
    if (!sprintToDelete || isSavingSprint) return;
    setIsSavingSprint(true);
    try {
      await deleteSprint(sprintToDelete.id);
      setSprintToDelete(null);
      setItemsRevision((current) => current + 1);
    } catch (caught) {
      showToast({
        text:
          caught instanceof Error
            ? caught.message
            : "Could not delete the sprint.",
        tone: "error",
      });
    } finally {
      setIsSavingSprint(false);
    }
  }

  function selectQuickFilter(quick: QuickFilter | null) {
    setFilters((current) => ({ ...current, quick }));
    if (quick && view === "cards") setView("board");
  }

  const isItemsLoading = groups === null;

  return (
    <main className="px-5 py-8 sm:px-8 lg:px-10">
      <div className="mx-auto max-w-7xl">
        <PageHeader
          title="Projects"
          actions={
            <>
              <ClientSelect
                value={client}
                onChange={selectClient}
                options={clientOptions}
                ariaLabel="Select project client"
                tone="themed"
                disabled={areClientsLoading || clientOptions.length === 0}
              />
              {showSprints ? (
                <TeamButton
                  type="button"
                  themed
                  disabled={!clientId || !sprintsAvailable}
                  onClick={() => openSprintEditor(null)}
                >
                  + New sprint
                </TeamButton>
              ) : (
                <TeamButton
                  type="button"
                  themed
                  disabled={!clientId || isLoading}
                  onClick={() => setIsChoosingTemplate(true)}
                >
                  + Add task
                </TeamButton>
              )}
            </>
          }
        />

        <nav
          aria-label="Project divisions"
          className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7"
        >
          <SectionTile
            label="Sprints"
            colour="var(--primary)"
            soft="color-mix(in srgb, var(--primary) 14%, var(--card))"
            art={<SectionArt kind="sprints" />}
            detail={
              sprintsAvailable && sprints.length
                ? `${sprints.length} sprint${sprints.length === 1 ? "" : "s"}`
                : "All divisions"
            }
            active={showSprints}
            onSelect={() => openSection("sprints")}
          />
          {DIVISIONS.map((item) => {
            const counts = divisionCounts?.[item];
            return (
              <SectionTile
                key={item}
                label={DIVISION_LABELS[item]}
                colour={`var(--division-${item})`}
                soft={`var(--division-${item}-soft)`}
                art={<SectionArt kind={item} />}
                detail={
                  counts
                    ? `${counts.tasks} task${counts.tasks === 1 ? "" : "s"}`
                    : "\u00a0"
                }
                late={counts?.overdue ?? 0}
                active={!showSprints && item === division}
                onSelect={() => openSection(item)}
              />
            );
          })}
        </nav>

        {(error || itemsError) && (
          <p
            role="alert"
            className="mt-5 rounded-lg bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-ink)]"
          >
            {error ?? itemsError}
          </p>
        )}

        {!isItemsLoading && allItems.length > 0 && (
          <div className="mt-5">
            <AttentionLine
              summary={summary}
              active={filters.quick}
              onSelect={selectQuickFilter}
            />
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {!showSprints && (
            <SegmentedControl
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: "cards", label: "Tasks" },
                { value: "board", label: "Board" },
                { value: "timeline", label: "Timeline" },
              ]}
            />
          )}
          <input
            type="search"
            value={filters.search}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                search: event.target.value,
              }))
            }
            placeholder={
              view === "cards" || showSprints ? "Search tasks" : "Search items"
            }
            aria-label="Search"
            className="h-8 w-44 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--ring)] focus:outline-none"
          />
          {(view !== "cards" || showSprints) && (
            <>
              <select
                value={filters.assignee}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    assignee: event.target.value,
                  }))
                }
                aria-label="Filter by person"
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-sm text-[var(--foreground)]"
              >
                <option value="">Everyone</option>
                {assigneeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {hasActiveFilters(filters) && (
                <button
                  type="button"
                  onClick={() => setFilters(EMPTY_FILTERS)}
                  className="h-8 px-2 text-sm text-[var(--muted-foreground)] underline-offset-4 hover:text-[var(--foreground)] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </>
          )}
          {view === "timeline" && !showSprints && (
            <div className="ml-auto flex items-center gap-2">
              <SegmentedControl
                label="Timeline scale"
                value={scale}
                onChange={setScale}
                options={[
                  { value: "day", label: "Day" },
                  { value: "week", label: "Week" },
                  { value: "month", label: "Month" },
                ]}
              />
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--card)] p-0.5">
                <button
                  type="button"
                  aria-label="Earlier"
                  onClick={() => timelineRef.current?.shift(-1)}
                  className="rounded-md px-2 py-1 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => timelineRef.current?.scrollToToday()}
                  className="rounded-md px-2.5 py-1 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label="Later"
                  onClick={() => timelineRef.current?.shift(1)}
                  className="rounded-md px-2 py-1 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  →
                </button>
              </div>
            </div>
          )}
        </div>

        <section className="mt-4" aria-live="polite">
          <BrandBackdrop client={client}>
            {showSprints ? (
              isItemsLoading ? (
                <div className="h-72 animate-pulse rounded-xl bg-[var(--muted)]" />
              ) : (
                <ProjectSprints
                  available={sprintsAvailable}
                  tasksAvailable={sprintTasksAvailable}
                  sprints={sprints}
                  tasks={visibleSprintTasks}
                  statuses={statuses}
                  leading={(task) => (
                    <DivisionBadge division={task.division} size="sm" labelled />
                  )}
                  canEdit
                  onMoveToSprint={(moving, sprintId) =>
                    void moveTasksToSprint(moving, sprintId)
                  }
                  onCreateSprint={() => openSprintEditor(null)}
                  onEditSprint={openSprintEditor}
                  onDeleteSprint={setSprintToDelete}
                />
              )
            ) : view === "cards" ? (
              isLoading ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className="h-40 animate-pulse rounded-xl bg-[var(--muted)]"
                    />
                  ))}
                </div>
              ) : cardTasks.length ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {cardTasks.map(({ task, summary: taskSummary }) => {
                    const source = tasks.find(
                      (candidate) => candidate.id === task.id,
                    )!;
                    return (
                      <TaskCard
                        key={task.id}
                        task={task}
                        summary={taskSummary}
                        statuses={statuses}
                        leading={<DivisionBadge division={division} />}
                        menu={
                          isOwner ? (
                            <CardMenu
                              label={`Actions for ${task.title}`}
                              actions={[
                                {
                                  label: "People…",
                                  onSelect: () => openPeoplePicker(source),
                                },
                                {
                                  label: "Task dates…",
                                  onSelect: () => openDeadlineEditor(source),
                                },
                                {
                                  label: "Delete task…",
                                  danger: true,
                                  onSelect: () => setTaskToDelete(source),
                                },
                              ]}
                            />
                          ) : undefined
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  title={
                    filters.search
                      ? "No tasks match your search."
                      : `No ${DIVISION_LABELS[division].toLowerCase()} tasks for ${clientName} yet.`
                  }
                  action={
                    !filters.search ? (
                      <TeamButton
                        type="button"
                        themed
                        tone="secondary"
                        disabled={!clientId}
                        onClick={() => setIsChoosingTemplate(true)}
                      >
                        + Add task
                      </TeamButton>
                    ) : undefined
                  }
                />
              )
            ) : isItemsLoading ? (
              <div className="h-72 animate-pulse rounded-xl bg-[var(--muted)]" />
            ) : !allItems.length ? (
              <EmptyState title="No work items yet.">
                Items you add inside a task appear here with their dates and
                status.
              </EmptyState>
            ) : !filteredGroups.some((group) => group.items.length) &&
              hasActiveFilters(filters) ? (
              <EmptyState
                title="Nothing matches these filters."
                action={
                  <button
                    type="button"
                    onClick={() => setFilters(EMPTY_FILTERS)}
                    className="text-sm font-medium text-[var(--foreground)] underline underline-offset-4"
                  >
                    Clear filters
                  </button>
                }
              />
            ) : view === "board" ? (
              <ProjectBoard
                groups={groupsWithDone}
                statuses={statuses}
                sprints={sprints}
                canEdit
                onMoveStatus={(item, nextStatus) =>
                  void moveItemStatus(item, nextStatus)
                }
                onOpenItem={(item) => setOpenItemId(item.id)}
              />
            ) : (
              <ProjectTimeline
                ref={timelineRef}
                sprints={sprints}
                groups={filteredGroups}
                scale={scale}
                canEdit
                onMoveItem={(item, start, due) =>
                  void moveItem(item, start, due)
                }
                onOpenItem={(item) => setOpenItemId(item.id)}
              />
            )}
          </BrandBackdrop>
        </section>
      </div>

      <ItemDrawer
        key={openItem?.id ?? "closed"}
        item={openItem}
        groupTitle={openItemGroupTitle}
        statuses={
          openItem && itemDivisions.get(openItem.id)
            ? itemStatusesFor(itemDivisions.get(openItem.id)!)
            : itemStatusesFor(division)
        }
        canEdit
        onClose={closeItemDrawer}
        onSaveStatus={changeItemStatus}
        onSaveDates={changeItemDates}
        sprints={sprints}
        members={teamMembers}
        author={commentAuthor}
        onSaveFields={changeItemFields}
        onSaveWebsiteColumn={changeWebsiteColumn}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 left-1/2 z-[110] flex -translate-x-1/2 items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-lg ${
            toast.tone === "error"
              ? "bg-[var(--danger)] text-white"
              : "bg-[var(--foreground)] text-[var(--background)]"
          }`}
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={toast.undo}
              className="font-semibold underline underline-offset-4"
            >
              Undo
            </button>
          )}
        </div>
      )}
      <TeamModal
        open={Boolean(sprintEditor)}
        title={
          sprintEditor?.sprint
            ? `Edit ${sprintEditor.sprint.name}`
            : "New sprint"
        }
        description={`Sprints are shared by every division of ${clientName}.`}
        submitLabel={sprintEditor?.sprint ? "Save sprint" : "Create sprint"}
        isSaving={isSavingSprint}
        themed
        onClose={() => {
          if (!isSavingSprint) setSprintEditor(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void saveSprintEditor();
        }}
      >
        {sprintEditor && (
          <div className="grid gap-4">
            {sprintError && (
              <p
                role="alert"
                className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger-ink)]"
              >
                {sprintError}
              </p>
            )}
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Name
              <input
                autoFocus
                value={sprintEditor.draft.name}
                onChange={(event) =>
                  setSprintEditor(
                    (current) =>
                      current && {
                        ...current,
                        draft: { ...current.draft, name: event.target.value },
                      },
                  )
                }
                className={`mt-2 ${projectInputClass}`}
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[var(--foreground)]">
                Start
                <input
                  type="date"
                  value={sprintEditor.draft.startDate}
                  max={sprintEditor.draft.endDate || undefined}
                  onChange={(event) =>
                    setSprintEditor(
                      (current) =>
                        current && {
                          ...current,
                          draft: {
                            ...current.draft,
                            startDate: event.target.value,
                          },
                        },
                    )
                  }
                  className={`mt-2 ${projectInputClass}`}
                />
              </label>
              <label className="text-xs font-semibold text-[var(--foreground)]">
                End
                <input
                  type="date"
                  value={sprintEditor.draft.endDate}
                  min={sprintEditor.draft.startDate || undefined}
                  onChange={(event) =>
                    setSprintEditor(
                      (current) =>
                        current && {
                          ...current,
                          draft: {
                            ...current.draft,
                            endDate: event.target.value,
                          },
                        },
                    )
                  }
                  className={`mt-2 ${projectInputClass}`}
                />
              </label>
            </div>
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Goal
              <textarea
                rows={2}
                value={sprintEditor.draft.goal ?? ""}
                placeholder="What should be true when this sprint ends?"
                onChange={(event) =>
                  setSprintEditor(
                    (current) =>
                      current && {
                        ...current,
                        draft: { ...current.draft, goal: event.target.value },
                      },
                  )
                }
                className={`mt-2 resize-y ${projectInputClass}`}
              />
            </label>
          </div>
        )}
      </TeamModal>

      <TeamModal
        open={Boolean(reeditRequest)}
        title="Re-edit this post?"
        description={
          reeditRequest
            ? `“${reeditRequest.item.title}” moves back to In progress so the team can re-cut it, for example after a trial reel that did not perform.`
            : undefined
        }
        submitLabel="Move back to In progress"
        isSaving={isReediting}
        themed
        onClose={() => {
          if (!isReediting) setReeditRequest(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void confirmReedit();
        }}
      >
        <p className="text-sm text-[var(--muted-foreground)]">
          The live post stays on Instagram. When the new cut is approved,
          schedule it again from the content calendar.
        </p>
      </TeamModal>

      <TeamModal
        open={Boolean(sprintToDelete)}
        title="Delete sprint?"
        description={
          sprintToDelete
            ? `${sprintToDelete.name} (${formatSprintRange(sprintToDelete)}) will be deleted. Its items move back to the backlog; nothing else is deleted.`
            : undefined
        }
        submitLabel="Delete sprint"
        isSaving={isSavingSprint}
        themed
        onClose={() => {
          if (!isSavingSprint) setSprintToDelete(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void confirmDeleteSprint();
        }}
      >
        <p className="text-sm text-[var(--muted-foreground)]">
          This cannot be undone.
        </p>
      </TeamModal>

      <TeamModal
        open={isChoosingTemplate}
        title={`Choose a ${DIVISION_LABELS[division]} template`}
        description="Select the starting structure for this task."
        themed
        hideSubmit
        onClose={() => setIsChoosingTemplate(false)}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="grid gap-3">
          {(division === "social-media"
            ? availableSocialMediaTemplates
            : [genericTemplate]
          ).map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => chooseTemplate(template)}
              className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-left transition hover:border-[var(--primary)] hover:bg-[var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            >
              <span className="block text-sm font-semibold text-[var(--foreground)]">
                {template.label}
              </span>
              <span className="mt-1.5 block text-xs leading-5 text-[var(--muted-foreground)]">
                {template.description}
              </span>
            </button>
          ))}
        </div>
      </TeamModal>

      <TeamModal
        open={isAddingTask}
        title={`Add ${
          (division === "social-media"
            ? socialMediaTemplates
            : [genericTemplate]
          ).find((template) => template.id === selectedTemplate)?.label ??
          DIVISION_LABELS[division]
        }`}
        description={`Create this task for ${clientName}.`}
        submitLabel="Add task"
        isSaving={isSaving}
        submitDisabled={!title.trim()}
        themed
        onClose={closeTaskModal}
        onSubmit={(event) => {
          event.preventDefault();
          void addTask();
        }}
      >
        <div className="grid gap-4">
          <label className="text-xs font-semibold text-[var(--foreground)]">
            Task title
            <TaskMentionInput
              autoFocus
              value={title}
              onChange={setTitle}
              members={teamMembers}
              className={`mt-2 ${projectInputClass}`}
              placeholder="Task title — type @ to mention someone"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--foreground)]">
            Description
            <TaskMentionTextarea
              rows={4}
              value={description}
              onChange={setDescription}
              members={teamMembers}
              className={`mt-2 resize-y ${projectInputClass}`}
              placeholder="What does this task cover? Type @ to mention someone."
            />
          </label>
          {selectedTemplate !== "analytics_results_hub" && (
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Initial status
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as DivisionTaskStatus)
                }
                className={`mt-2 ${projectInputClass}`}
              >
                {DIVISION_TASK_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {DIVISION_TASK_STATUS_DETAILS[option].label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Start date
              <input
                type="date"
                value={startDate}
                max={dueDate || undefined}
                onChange={(event) => setStartDate(event.target.value)}
                className={`mt-2 ${projectInputClass}`}
              />
            </label>
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Deadline
              <input
                type="date"
                value={dueDate}
                min={startDate || undefined}
                onChange={(event) => setDueDate(event.target.value)}
                className={`mt-2 ${projectInputClass}`}
              />
            </label>
            <span className="text-xs font-normal leading-4 text-[var(--muted-foreground)] sm:col-span-2">
              Optional. Complete date ranges appear as true spans in the
              Projects timeline.
            </span>
          </div>
        </div>
      </TeamModal>

      <TeamModal
        open={Boolean(taskToSchedule)}
        title="Set project dates"
        description={
          taskToSchedule
            ? `Set the working span for “${taskToSchedule.title}”, or leave either date empty while the schedule is still being planned.`
            : undefined
        }
        submitLabel="Save dates"
        isSaving={isSavingDeadline}
        themed
        onClose={closeDeadlineEditor}
        onSubmit={(event) => {
          event.preventDefault();
          void saveDeadline();
        }}
      >
        <div className="grid gap-4">
          {deadlineError && (
            <p
              role="alert"
              className="rounded-xl border border-[#E4B9B9] bg-[#FFF0F0] px-4 py-3 text-sm text-[#8B3E3E]"
            >
              {deadlineError}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Start date
              <input
                type="date"
                autoFocus
                value={startDateDraft}
                max={deadlineDraft || undefined}
                onChange={(event) => {
                  setStartDateDraft(event.target.value);
                  setDeadlineError(null);
                }}
                className={`mt-2 ${projectInputClass}`}
              />
            </label>
            <label className="text-xs font-semibold text-[var(--foreground)]">
              Deadline
              <input
                type="date"
                value={deadlineDraft}
                min={startDateDraft || undefined}
                onChange={(event) => {
                  setDeadlineDraft(event.target.value);
                  setDeadlineError(null);
                }}
                className={`mt-2 ${projectInputClass}`}
              />
            </label>
          </div>
        </div>
      </TeamModal>

      <TeamModal
        open={Boolean(taskToAssign)}
        title="Assign or tag people"
        description={
          taskToAssign
            ? `Choose everyone who should be tagged on “${taskToAssign.title}”.`
            : undefined
        }
        submitLabel="Save people"
        isSaving={isSavingAssignees}
        themed
        onClose={closePeoplePicker}
        onSubmit={(event) => {
          event.preventDefault();
          void saveAssignees();
        }}
      >
        <div className="grid gap-3">
          {assignmentError && (
            <p
              role="alert"
              className="rounded-xl border border-[#E4B9B9] bg-[#FFF0F0] px-4 py-3 text-sm text-[#8B3E3E]"
            >
              {assignmentError}
            </p>
          )}
          {teamMembers.map((member) => {
            const isSelected = selectedAssignees.includes(member.team_username);
            return (
              <label
                key={member.team_username}
                className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 transition ${
                  isSelected
                    ? "border-[var(--primary)] bg-[var(--muted)]"
                    : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]"
                }`}
              >
                <MemberAvatar member={member} size="large" />
                <span className="min-w-0 flex-1 text-sm font-semibold text-[var(--foreground)]">
                  {member.full_name}
                </span>
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleAssignee(member.team_username)}
                  className="size-4 accent-[var(--primary)]"
                />
              </label>
            );
          })}
          <p className="text-xs leading-5 text-[var(--muted-foreground)]">
            Leave everyone unchecked to keep this task unassigned.
          </p>
        </div>
      </TeamModal>

      <TeamModal
        open={Boolean(taskToDelete)}
        title="Delete task?"
        description={
          taskToDelete
            ? `This will permanently delete “${taskToDelete.title}” and its linked task data.`
            : undefined
        }
        submitLabel="Delete task"
        isSaving={isDeleting}
        themed
        onClose={() => {
          if (!isDeleting) setTaskToDelete(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void deleteTask();
        }}
      >
        <p className="rounded-xl border border-[#E4B9B9] bg-[#FFF0F0] px-4 py-3 text-sm leading-6 text-[#8B3E3E]">
          This action cannot be undone. Staff members do not have access to this
          control.
        </p>
      </TeamModal>
    </main>
  );
}
