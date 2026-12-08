// Team Hub version of the desktop preload bridge. The page is served from the
// portal itself, so the snapshot is read with the signed-in team member's
// session cookie and there is no token or connection setting to manage.
(function () {
  window.office = {
    async getConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async saveConfig() { return { portalUrl: location.origin, hasToken: true }; },
    async snapshot() {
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
