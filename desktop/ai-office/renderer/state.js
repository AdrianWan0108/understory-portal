// Turns a portal /api/ai/office snapshot into one desk state per agent.
// Loaded as a classic script in the window and with require() in tests.
(function (root) {
  const STATES = {
    working: { label: "做緊嘢", color: "#5fd38a" },
    waiting: { label: "等你批", color: "#f2c14e" },
    queued: { label: "排緊隊", color: "#7fa7ff" },
    failed: { label: "出錯", color: "#ff6b6b" },
    paused: { label: "暫停", color: "#9a8aa8" },
    planned: { label: "未上線", color: "#d8d2dc" },
    idle: { label: "得閒", color: "#c9b8d8" },
  };

  // The office has one zone per brand. A task goes to the zone of its client;
  // without a client it is matched on the brand name in its title, and
  // anything else is Understory's own work in HQ.
  const ZONES = [
    { key: "hq", name: "Understory HQ", color: "#5b3a82" },
    { key: "boardwalk", name: "Boardwalk", color: "#3a6b8a" },
    { key: "mvp", name: "MVP", color: "#4f9a74" },
  ];
  function zoneFor(item) {
    const slug = String(item?.client_slug ?? "").toLowerCase();
    if (slug === "mvp" || slug === "boardwalk") return slug;
    const title = String(item?.title ?? "");
    if (/\bmvp\b/i.test(title)) return "mvp";
    if (/boardwalk/i.test(title)) return "boardwalk";
    return "hq";
  }

  // Roles decide the station and the pose. Every brand zone has the five
  // client roles; finance, sales and ops only sit in HQ.
  const ROLES = {
    pm: { label: "PM", doing: "指揮緊", icon: "📋" },
    designer: { label: "Designer", doing: "畫緊", icon: "🖍" },
    strategist: { label: "Strategist", doing: "度緊策略", icon: "🧠" },
    video: { label: "Video Editor", doing: "剪緊片", icon: "🎬" },
    media: { label: "Media Buyer", doing: "睇緊廣告數", icon: "📈" },
    ops: { label: "Ops", doing: "跟緊進度", icon: "🗂" },
    finance: { label: "Ops & Finance", doing: "計緊數", icon: "🧮" },
    sales: { label: "Sales", doing: "打緊電話", icon: "📞" },
  };
  const CLIENT_ROLES = ["strategist", "designer", "video", "media", "pm"];
  const HQ_ONLY_ROLES = ["ops", "finance", "sales"];
  const AGENT_ROLES = {
    pm: "pm", events: "pm", creative: "designer", designer: "designer", research: "strategist", strategist: "strategist",
    content: "strategist", growth: "media", media_buyer: "media", media: "media", video: "video", video_editor: "video",
    operations: "ops", ops: "ops", ops_finance: "finance", finance: "finance", sales: "sales",
  };
  const roleFor = (agent) => AGENT_ROLES[agent?.key] ?? AGENT_ROLES[agent?.visual_key] ?? "ops";
  // Roles in the plan that have no agent yet are shown at their HQ station as
  // not set up, so the office already has the full team.
  const PLANNED = [];

  // Stages that mean the agent is reading or gathering material, so it stands
  // at the brand's library (brand guide, past reports, briefs, assets).
  const FETCH_STAGE = /context|brief|brand|guide|asset|reference|report|gather|load|fetch|read|library/i;

  function deriveAgents(snapshot, now = new Date()) {
    const tasks = snapshot?.tasks ?? [];
    const events = snapshot?.events ?? [];
    const pending = new Set(snapshot?.pending_approvals ?? []);
    const today = now.toDateString();
    return (snapshot?.agents ?? []).map((agent) => {
      // Tasks arrive newest first.
      const mine = tasks.filter((task) => task.assigned_agent === agent.key);
      // A task the reviewer sent back with changes is the agent's work again:
      // it goes back to its desk to revise, not to anyone's desk.
      const revising = (task) => task.status === "waiting_for_input" && task.approval_status === "changes_requested";
      const running = mine.find((task) => task.status === "running" || revising(task));
      const waiting = mine.find((task) => !revising(task) && (task.status === "waiting_for_approval" || task.status === "waiting_for_input" || pending.has(task.id) && task.status !== "completed"));
      const queued = mine.filter((task) => task.status === "queued");
      const latest = mine[0];
      const state = agent.enabled === false ? "paused"
        : running ? "working"
        : waiting ? "waiting"
        : queued.length ? "queued"
        : latest?.status === "failed" ? "failed"
        : "idle";
      // The oldest queued task is the one that will be picked up next.
      const current = running ?? waiting ?? queued[queued.length - 1] ?? (state === "failed" ? latest : null);
      const ids = new Set(mine.map((task) => task.id));
      const lastEvent = events.find((event) => ids.has(event.task_id)) ?? null;
      const doneToday = mine.filter((task) => task.status === "completed" && task.completed_at && new Date(task.completed_at).toDateString() === today).length;
      const role = roleFor(agent);
      const zone = !current || HQ_ONLY_ROLES.includes(role) ? "hq" : zoneFor(current);
      const fetching = Boolean(running && FETCH_STAGE.test(String(running.current_stage ?? "")));
      const main = { ...agent, role, zone, brand: current ? zoneFor(current) : null, state, current, fetching, queued: queued.length, lastEvent, doneToday };
      // An agent juggling several tasks (two edits, one cutting and one
      // waiting for review) gets a second figure for each extra task in
      // progress, so a round waiting for review is never hidden.
      const extras = mine.filter((task) => task !== current && (task.status === "running" || task.status === "waiting_for_approval" || task.status === "waiting_for_input"))
        .slice(0, 3).map((task) => {
          const extraState = task.status === "running" || revising(task) ? "working" : "waiting";
          return { ...agent, key: `${agent.key}~${task.id}`, agentKey: agent.key, visual_key: agent.visual_key ?? agent.key, extra: true, role,
            zone: HQ_ONLY_ROLES.includes(role) ? "hq" : zoneFor(task), brand: zoneFor(task), state: extraState, current: task, fetching: false,
            queued: 0, lastEvent: null, doneToday: 0 };
        });
      return agent.enabled === false ? [main] : [main, ...extras];
    }).flat();
  }

  // deriveAgents plus a placeholder for each planned role nobody fills yet.
  function deriveOffice(snapshot, now = new Date()) {
    const agents = deriveAgents(snapshot, now);
    const filled = new Set(agents.map((agent) => agent.role));
    const planned = PLANNED.filter((entry) => !filled.has(entry.role)).map((entry) => ({
      key: `planned-${entry.key}`, name: entry.name, visual_key: entry.key, role: entry.role, zone: "hq", brand: null,
      state: "planned", planned: true, current: null, queued: 0, lastEvent: null, doneToday: 0, enabled: false,
    }));
    return [...agents, ...planned];
  }

  // How many agents are busy in each zone, for the zone signs.
  function zoneCounts(agents) {
    return Object.fromEntries(ZONES.map((zone) => {
      const here = agents.filter((agent) => !agent.planned && agent.zone === zone.key && agent.state !== "idle" && agent.state !== "paused");
      return [zone.key, { busy: here.filter((agent) => agent.state === "working").length, waiting: here.filter((agent) => agent.state === "waiting").length, total: here.length }];
    }));
  }

  function ago(value, now = Date.now()) {
    const minutes = Math.max(0, Math.round((now - new Date(value).getTime()) / 60000));
    if (minutes < 1) return "啱啱";
    if (minutes < 60) return `${minutes} 分鐘前`;
    const hours = Math.round(minutes / 60);
    return hours < 24 ? `${hours} 小時前` : `${Math.round(hours / 24)} 日前`;
  }

  const label = (value) => String(value ?? "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

  // Event board cards for the side panel. Counts and dates come from the
  // portal; this only picks the wording and what to show first.
  function shortDate(value) {
    return value ? `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}` : "";
  }
  function countdownText(board) {
    if (board.stage === "live") return "活動進行中";
    if (board.stage === "after") return "活動完咗，記得 follow up";
    if (board.days_to_start === 0) return "今日開始";
    return `仲有 ${board.days_to_start} 日`;
  }
  function itemText(item, extra) {
    return [item.title, [shortDate(item.due_date), item.owner, extra].filter(Boolean).join(" · ")];
  }
  function deriveEventBoards(snapshot) {
    return (snapshot?.event_boards ?? []).map((board) => ({
      id: board.plan_id,
      title: board.title,
      zone: zoneFor(board),
      counts: { blocked: board.blocked?.length ?? 0, overdue: board.overdue?.length ?? 0, due_soon: board.due_soon?.length ?? 0, waiting: board.waiting?.length ?? 0 },
      countdown: countdownText(board),
      percent: board.progress?.percent ?? 0,
      progressText: `${board.progress?.done ?? 0}/${board.progress?.total ?? 0} 完成`,
      sections: [
        { key: "blocked", title: "🔴 卡住", items: (board.blocked ?? []).map((item) => itemText(item, item.blocker)) },
        { key: "overdue", title: "⚠️ 過咗期", items: (board.overdue ?? []).map((item) => itemText(item)) },
        { key: "due_soon", title: "⏰ 3 日內到期", items: (board.due_soon ?? []).map((item) => itemText(item)) },
        { key: "waiting", title: "⏳ 等緊人", items: (board.waiting ?? []).map((item) => itemText(item, item.waiting_on && `等 ${item.waiting_on}`)) },
      ].filter((section) => section.items.length),
      owners: (board.owners ?? []).map((entry) => ({ owner: entry.owner, open: entry.open, next: entry.next?.[0]?.title ?? "" })),
    }));
  }

  // The Project Manager works without tasks: a 15-minute tick sends the
  // morning lists and meeting prep. While that tick is running a free PM is
  // shown on duty at its station, with what it did today.
  function clock(value, timeZone) {
    try { return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(value)); }
    catch { return ""; }
  }
  function pmDutyLines(duty) {
    if (!duty) return [];
    const zone = duty.time_zone || "America/Toronto";
    const lines = [];
    if (duty.last_tick_at) lines.push(`${clock(duty.last_tick_at, zone)} 巡查咗`);
    lines.push(`今日發咗 ${duty.lists_today ?? 0} 張清單`);
    if (duty.next_meeting) lines.push(`下個會：${duty.next_meeting.title} ${shortDate(new Date(duty.next_meeting.starts_at).toLocaleDateString("en-CA", { timeZone: zone }))} ${clock(duty.next_meeting.starts_at, zone)}`);
    return lines;
  }
  function applyPmDuty(office, snapshot) {
    const duty = snapshot?.pm_duty;
    if (!duty?.on_duty) return office;
    for (const info of office) {
      if (info.key === "pm" && !info.extra && !info.planned && info.state === "idle") { info.state = "working"; info.pmDuty = duty; }
    }
    return office;
  }

  const api = { STATES, pmDutyLines, applyPmDuty, ZONES, ROLES, CLIENT_ROLES, HQ_ONLY_ROLES, zoneFor, roleFor, deriveAgents, deriveOffice, zoneCounts, deriveEventBoards, ago, label };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OfficeState = api;
})(typeof window !== "undefined" ? window : globalThis);
