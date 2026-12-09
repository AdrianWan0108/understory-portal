// AI Office: an always-available window onto the portal's AI Office, where
// the AI team is run from (status, approvals, comments, new tasks).
const { app, BrowserWindow, Menu, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const configPath = () => path.join(app.getPath("userData"), "office.json");

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), "utf8")); } catch { return {}; }
}
function writeConfig(config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), { mode: 0o600 });
}
let win;
const DEFAULT_PORTAL = "https://understory-portal-wheat.vercel.app";
const portalOrigin = () => readConfig().portalUrl || DEFAULT_PORTAL;
// The office page the window shows: the portal's own copy, so clicking an
// agent can approve, ask for changes and hand out tasks with the person's AI
// Workspace sign-in (kept in this app's own browser storage).
const officeUrl = () => `${portalOrigin()}/ai-office/index.html`;
// Sign-in may pass through GitHub and Supabase; anything else opens in the browser.
function allowedInWindow(target) {
  try {
    const url = new URL(target);
    return url.origin === portalOrigin() || url.hostname === "github.com" || url.hostname.endsWith(".github.com") || url.hostname.endsWith(".supabase.co");
  } catch { return false; }
}
function createWindow() {
  const config = readConfig();
  win = new BrowserWindow({
    width: 1280, height: 780, minWidth: 900, minHeight: 560,
    title: "AI Office", backgroundColor: "#1d1528", alwaysOnTop: Boolean(config.alwaysOnTop),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (allowedInWindow(url)) return;
    event.preventDefault();
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
  win.loadURL(officeUrl());
  buildMenu();
}

function buildMenu() {
  const config = readConfig();
  const login = app.getLoginItemSettings().openAtLogin;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" },
    { label: "Office", submenu: [
      { label: "Always on top", type: "checkbox", checked: Boolean(config.alwaysOnTop), click: (item) => { writeConfig({ ...readConfig(), alwaysOnTop: item.checked }); win?.setAlwaysOnTop(item.checked); } },
      { label: "Open at login", type: "checkbox", checked: login, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
      { type: "separator" },
      { label: "Back to the office", accelerator: "CmdOrCtrl+0", click: () => win?.loadURL(officeUrl()) },
      { label: "Open the AI Workspace backend", click: () => win?.loadURL(`${portalOrigin()}/team-hub/ai-workspace`) },
      { label: "Reload", accelerator: "CmdOrCtrl+R", click: () => win?.webContents.reload() },
    ] },
    { role: "editMenu" },
    { role: "windowMenu" },
  ]));
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
