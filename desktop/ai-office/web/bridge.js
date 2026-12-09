// Team Hub version of the desktop preload bridge. The page is served from the
// portal itself, so the snapshot is read with the signed-in team member's
// session cookie and there is no token or connection setting to manage.
(function () {
  // ?demo shows made-up sample data so the layout can be reviewed without a
  // signed-in session. It never calls the portal API.
  const DEMO = new URLSearchParams(location.search).has("demo");
  let demoPolls = 0;
  async function demoSnapshot() {
    const response = await fetch("demo.json", { cache: "no-store" });
    const data = await response.json();
    const now = Date.now();
    data.generated_at = new Date(now).toISOString();
    data.tasks.forEach((task, index) => {
      const at = new Date(now - (index + 1) * 7 * 60000).toISOString();
      Object.assign(task, { priority: "normal", requested_at: at, started_at: at, updated_at: new Date(now - 60000).toISOString(), completed_at: task.status === "completed" ? at : null, portal_deep_link: null });
    });
    // Every half minute the designer starts another MVP task, so the walk to
    // the library and back to the drafting table can be seen.
    demoPolls += 1;
    if (Math.floor(demoPolls / 3) % 2) Object.assign(data.tasks[0], { id: "d1b", title: "MVP Anniversary 感謝 post 設計" });
    data.events.forEach((event, index) => { event.created_at = new Date(now - (index * 9 + 2) * 60000).toISOString(); });
    return { data };
  }
  // The AI Workspace stores its Supabase session in this origin's
  // localStorage. Inside the Team Hub page the parent keeps it fresh; on its
  // own (the desktop app) the office refreshes it with the public anon key.
  const AUTH = window.OFFICE_AUTH ?? {};
  const SESSION_KEY = AUTH.url ? `sb-${new URL(AUTH.url).hostname.split(".")[0]}-auth-token` : null;
  function storedSession() {
    if (!SESSION_KEY) return null;
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null"); } catch { return null; }
  }
  let refreshing = null;
  async function accessToken() {
    try { const parentToken = window.parent !== window ? await window.parent.__officeAccessToken?.() : null; if (parentToken) return parentToken; } catch { /* not the Team Hub page */ }
    const session = storedSession();
    if (!session?.access_token) return null;
    if ((session.expires_at ?? 0) * 1000 > Date.now() + 60000) return session.access_token;
    if (!session.refresh_token || !AUTH.anonKey) return null;
    refreshing ??= fetch(`${AUTH.url}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: { apikey: AUTH.anonKey, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token }) })
      .then(async (response) => {
        if (!response.ok) { localStorage.removeItem(SESSION_KEY); return null; }
        const next = await response.json();
        localStorage.setItem(SESSION_KEY, JSON.stringify({ ...next, expires_at: next.expires_at ?? Math.floor(Date.now() / 1000) + next.expires_in }));
        return next.access_token;
      })
      .catch(() => null)
      .finally(() => { refreshing = null; });
    return refreshing;
  }
  // Demo actions answer from sample data and change nothing.
  async function demoApi(path, init) {
    const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (init.method === "POST") return ok({ ok: true });
    if (path === "/api/ai/options") return ok({ clients: [{ id: "c1", name: "Boardwalk Eye Care" }, { id: "c2", name: "MVP" }] });
    const id = path.split("/").pop();
    const data = await (await fetch("demo.json", { cache: "no-store" })).json();
    const task = data.tasks.find((item) => item.id === id) ?? data.tasks[0];
    const approvals = task.status === "waiting_for_approval" ? [{ id: "a1", status: "pending", requested_action: "MVP Meta ads 每日預算由 $25 加到 $40", output_preview: "過去 7 日 CPL $6.10，加預算預計多 8-10 個 lead。" }] : [];
    return ok({ task: { ...task, objective: "示範 brief：做一套 4 張 IG carousel。", output_summary: "做好咗 v1，喺 Figma。", structured_output: { figma_url: "https://www.figma.com/design/demo", open_questions: task.status === "waiting_for_input" ? ["第 3 張用邊張相？", "要唔要加價錢？"] : [] } }, approvals });
  }
  window.office = {
    async getConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async saveConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async snapshot() {
      if (DEMO) return demoSnapshot();
      try {
        const token = await accessToken();
        const response = await fetch("/api/ai/office", { credentials: "same-origin", cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const body = await response.json().catch(() => ({}));
        if (response.status === 401) return { error: "signed_out" };
        if (!response.ok) return { error: body.error ?? `Portal returned ${response.status}` };
        return { data: body };
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Network error" };
      }
    },
    // The signed-in person's AI Workspace session drives every action, so the
    // portal applies the same owner checks as the AI Workspace pages.
    async api(path, init = {}) {
      if (DEMO) return demoApi(path, init);
      const token = await accessToken();
      if (!token) return new Response(JSON.stringify({ error: "請先登入" }), { status: 401 });
      return fetch(path, { ...init, cache: "no-store", headers: { ...init.headers, Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
    },
    signedIn() { return DEMO || Boolean(storedSession()?.access_token); },
    signIn() {
      const here = `${location.pathname}${location.search}`;
      const back = window.top !== window ? "/team-hub/ai-office" : here;
      (window.top ?? window).location.assign(`/team-hub/ai-workspace?next=${encodeURIComponent(back)}`);
    },
    // Only links inside the portal are followed, in the whole tab rather than the frame.
    async open(link) {
      if (typeof link !== "string") return;
      const url = new URL(link, location.origin);
      if (url.origin === location.origin) (window.top ?? window).location.assign(url.toString());
    },
    onShowSettings() {},
    onRefresh() {},
  };
})();
