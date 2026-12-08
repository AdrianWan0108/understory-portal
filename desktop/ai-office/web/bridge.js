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
  window.office = {
    async getConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async saveConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async snapshot() {
      if (DEMO) return demoSnapshot();
      try {
        const response = await fetch("/api/ai/office", { credentials: "same-origin", cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (response.status === 401) return { error: "請先登入 Team Hub" };
        if (!response.ok) return { error: body.error ?? `Portal returned ${response.status}` };
        return { data: body };
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Network error" };
      }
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
