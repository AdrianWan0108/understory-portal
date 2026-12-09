// The AI Office console: click an agent to see its task and act on it (approve,
// ask for changes, reject, retry, cancel, give it a new task); click Karen,
// Adrian, Gary or Sarah to see everything waiting for them. Every action goes
// through the portal's own /api/ai endpoints with the signed-in person's AI
// Workspace session, so the same owner checks apply. Without a session
// (window.office.api missing or signed out) the console is read-only.
(function () {
  const STATUS_TEXT = {
    queued: "排緊隊", running: "做緊", waiting_for_approval: "等批", waiting_for_input: "等 comment", completed: "完成咗",
    failed: "出錯", cancelled: "取消咗",
  };
  const HUMAN_NAMES = { karen: "Karen", adrian: "Adrian", xiyangcen: "Xiyangcen", gary: "Gary", sarah: "Sarah" };
  let root, body, title, clientsCache = null, current = null;

  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const key = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`) + "-office";
  const canControl = () => Boolean(window.office?.api && window.office.signedIn?.());

  function mount() {
    if (root) return;
    root = el("aside", "console"); root.hidden = true; root.setAttribute("aria-label", "AI 同事控制台");
    const head = el("header", "panel-head");
    title = el("h2", "", "");
    const close = el("button", "close", "×"); close.type = "button"; close.setAttribute("aria-label", "閂"); close.addEventListener("click", hide);
    head.append(title, close);
    body = el("div", "console-body");
    root.append(head, body);
    document.querySelector(".layout")?.append(root) ?? document.body.append(root);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !root.hidden) hide(); });
  }
  function hide() { if (root) root.hidden = true; current = null; window.dispatchEvent(new CustomEvent("office-console-closed")); }
  function show(heading) { mount(); title.textContent = heading; body.replaceChildren(); root.hidden = false; }

  async function api(path, init) {
    const response = await window.office.api(path, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? `出錯 (${response.status})`);
    return data;
  }
  const post = (path, payload) => api(path, { method: "POST", body: JSON.stringify(payload ?? {}) });

  function note(text, kind = "") { const node = el("p", `console-note ${kind}`, text); body.append(node); return node; }
  function section(text) { body.append(el("h3", "console-h", text)); }
  function button(text, kind, action) {
    const node = el("button", `console-btn ${kind}`, text); node.type = "button";
    node.addEventListener("click", async () => {
      const all = [...root.querySelectorAll("button.console-btn")];
      all.forEach((b) => { b.disabled = true; });
      try { await action(); } catch (error) { note(error instanceof Error ? error.message : "出錯", "bad"); all.forEach((b) => { b.disabled = false; }); }
    });
    return node;
  }
  function links(value) {
    const found = new Set();
    JSON.stringify(value ?? {}).replace(/https:\/\/[^"\s\\]+/g, (url) => { found.add(url); return url; });
    return [...found].slice(0, 6);
  }
  function linkRow(urls) {
    if (!urls.length) return;
    const row = el("div", "console-links");
    for (const url of urls) {
      const host = new URL(url).hostname.replace(/^www\./, "");
      const a = el("a", "console-link", host.includes("figma") ? "🎨 開 Figma" : host.includes("google") ? "📁 開 Drive" : `🔗 ${host}`);
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      row.append(a);
    }
    body.append(row);
  }
  function signInNote() {
    note("而家係只讀。用你 AI Workspace 嘅帳戶登入咗，就可以喺度批、要改同派 task。", "muted");
    const go = el("button", "console-btn ghost", "登入"); go.type = "button";
    go.addEventListener("click", () => void window.office.signIn?.());
    body.append(go);
  }

  // ---------- agent ----------
  async function openAgent(info, tasks, taskId) {
    current = { kind: "agent", info, tasks };
    show(`${info.name.replace(/ Agent$/, "")}`);
    const mine = tasks.filter((task) => task.assigned_agent === (info.agentKey ?? info.key));
    const focus = mine.find((task) => task.id === taskId) ?? info.current ?? mine[0] ?? null;
    if (info.enabled === false) note("暫停中，唔會接新 task。", "muted");
    if (focus) await renderTask(info, focus);
    else note("而家冇手頭嘢做。", "muted");
    if (canControl() && info.enabled !== false) renderNewTask(info);
    else if (!canControl()) signInNote();
    const others = mine.filter((task) => task.id !== focus?.id).slice(0, 6);
    if (others.length) {
      section("最近嘅 task");
      const list = el("ul", "console-list");
      for (const task of others) {
        const item = el("li"); const open = el("button", "console-row", ""); open.type = "button";
        open.append(el("span", "", task.title), el("small", `pill ${task.status}`, STATUS_TEXT[task.status] ?? task.status));
        open.addEventListener("click", () => void openAgent(info, tasks, task.id));
        item.append(open); list.append(item);
      }
      body.append(list);
    }
    const back = el("button", "console-btn ghost", "喺後台睇晒資料"); back.type = "button";
    back.addEventListener("click", () => void window.office.open(focus?.portal_deep_link ?? `/team-hub/ai-workspace/tasks?agent=${encodeURIComponent(info.agentKey ?? info.key)}`));
    body.append(back);
  }

  async function renderTask(info, task) {
    section("手頭嘅 task");
    const card = el("div", "console-card");
    const sentBack = task.status === "waiting_for_input" && task.approval_status === "changes_requested";
    card.append(el("strong", "", task.title), el("small", `pill ${task.status}`, sentBack ? "收到你嘅 comment，等開工改" : `${STATUS_TEXT[task.status] ?? task.status}${task.current_stage ? ` · ${task.current_stage.replace(/_/g, " ")}` : ""}`));
    body.append(card);
    if (!canControl()) return;
    const loading = note("讀緊詳情…", "muted");
    let detail;
    try { detail = await api(`/api/ai/tasks/${task.id}`); } catch (error) { loading.textContent = error.message; return; }
    loading.remove();
    const full = detail.task ?? {};
    if (full.objective) { const brief = el("details", "console-brief"); brief.append(el("summary", "", "Brief"), el("p", "", full.objective)); body.append(brief); }
    if (full.output_summary) body.append(el("p", "console-summary", full.output_summary));
    const output = full.structured_output ?? {};
    linkRow(links(output));
    const questions = Array.isArray(output.open_questions) ? output.open_questions : [];
    if (questions.length) { section("佢想你答"); const list = el("ul", "console-qs"); for (const q of questions.slice(0, 6)) list.append(el("li", "", String(q))); body.append(list); }

    const pending = (detail.approvals ?? []).find((approval) => approval.status === "pending");
    const comment = el("textarea", "console-input"); comment.rows = 3;
    comment.placeholder = pending ? "想佢點改？（要改或者唔批時寫低）" : "想佢點改？寫低就會開一個改稿 task 俾佢";
    const actions = el("div", "console-actions");
    if (pending) {
      section("等你批");
      if (pending.requested_action) note(pending.requested_action);
      if (full.input_payload?.session) note("意見直接喺剪片對話度講就得，佢會即刻改；呢度撳「批准」就當呢 round 過咗。", "muted");
      if (pending.output_preview) body.append(el("p", "console-summary", typeof pending.output_preview === "string" ? pending.output_preview : JSON.stringify(pending.output_preview).slice(0, 600)));
      const decide = (decision) => async () => {
        if (decision !== "approved" && !comment.value.trim()) { comment.focus(); throw new Error("寫低原因先，佢先知點改。"); }
        await post(`/api/ai/approvals/${pending.id}/decision`, { decision, comment: comment.value.trim(), idempotency_key: key() });
        done(decision === "approved" ? "批咗 ✅" : decision === "changes_requested" ? "已經叫佢改 ✏️" : "唔批 ✖");
      };
      actions.append(button("✅ 批准", "ok", decide("approved")), button("✏️ 要改", "warn", decide("changes_requested")), button("✖ 唔批", "bad", decide("rejected")));
      body.append(comment, actions);
    } else if (full.status === "waiting_for_input" && full.approval_status === "changes_requested") {
      // Sent back with changes: show the reviewer's comment; the agent revises from it.
      const last = (detail.approvals ?? []).filter((approval) => approval.decision_comment && approval.decided_by && approval.decision_at).sort((a, b) => String(b.decision_at).localeCompare(String(a.decision_at)))[0];
      section("你嘅 comment");
      if (last) body.append(el("p", "console-summary", last.decision_comment));
      note(full.input_payload?.session ? "剪片對話下一次行嘅時候會讀呢個 comment，照住剪下一 round（佢一開工，呢度就會變「剪緊片」），剪好再拎嚟俾你批。" : "佢會照呢個 comment 改，改好會再拎嚟俾你批。", "muted");
    } else if (["completed", "waiting_for_input"].includes(full.status) && info.enabled !== false && !full.input_payload?.session) {
      section("要改？");
      actions.append(button("✏️ 叫佢改", "warn", async () => {
        const feedback = comment.value.trim();
        if (!feedback) { comment.focus(); throw new Error("寫低想點改先。"); }
        const previous = links(output);
        const objective = [`改稿：${full.title}`, "", `意見：${feedback}`, "", full.output_summary ? `上一版：${full.output_summary}` : "", previous.length ? `上一版連結：${previous.join(" ")}` : "", "", "原本 brief：", full.objective ?? ""].filter((line) => line !== null).join("\n").slice(0, 9900);
        await post("/api/ai/tasks", { agent: full.assigned_agent, title: `改：${full.title}`.slice(0, 200), objective, client_id: full.client_id ?? null,
          project_id: full.project_id ?? null, content_item_id: full.content_item_id ?? null, priority: full.priority ?? "normal",
          input_payload: { ...(full.input_payload ?? {}), revision_of: full.id, feedback, previous_links: previous }, idempotency_key: key() });
        done("已經開咗改稿 task，佢會做新一版 ✏️");
      }));
      body.append(comment, actions);
    }
    const more = el("div", "console-actions");
    if (full.status === "failed") more.append(button("🔁 重試", "", async () => { await post(`/api/ai/tasks/${task.id}/retry`, { idempotency_key: key() }); done("已經叫佢重試 🔁"); }));
    if (["queued", "running", "waiting_for_input", "waiting_for_approval", "failed"].includes(full.status)) more.append(button("取消呢個 task", "ghost", async () => {
      if (!window.confirm(`取消「${full.title}」？`)) return;
      await post(`/api/ai/tasks/${task.id}/cancel`); done("取消咗");
    }));
    if (more.childElementCount) body.append(more);
  }

  async function renderNewTask(info) {
    section("派新 task 俾佢");
    const form = el("form", "console-form");
    const name = el("input", "console-input"); name.required = true; name.maxLength = 200; name.placeholder = "要做咩？例如：Boardwalk 聖誕 post";
    const brief = el("textarea", "console-input"); brief.rows = 4; brief.required = true; brief.placeholder = "Brief：講清楚要咩、俾邊個睇、幾時要";
    const client = el("select", "console-input"); client.append(new Option("冇 client（Understory 自己）", ""));
    const priority = el("select", "console-input");
    for (const [value, text] of [["normal", "一般"], ["high", "急"], ["urgent", "好急"], ["low", "唔急"]]) priority.append(new Option(text, value));
    const submit = el("button", "console-btn ok", "派出去"); submit.type = "submit";
    form.append(name, brief, client, priority, submit);
    body.append(form);
    try {
      clientsCache ??= (await api("/api/ai/options")).clients ?? [];
      for (const entry of clientsCache) client.append(new Option(entry.name, entry.id));
    } catch { /* the client list is optional */ }
    form.addEventListener("submit", async (event) => {
      event.preventDefault(); submit.disabled = true;
      try {
        await post("/api/ai/tasks", { agent: info.agentKey ?? info.key, title: name.value.trim(), objective: brief.value.trim(), client_id: client.value || null, priority: priority.value, idempotency_key: key() });
        done(`派咗俾 ${info.name}，佢會行去做 🚶`);
      } catch (error) { note(error.message, "bad"); submit.disabled = false; }
    });
  }

  // ---------- people ----------
  function openHuman(humanKey, office) {
    current = { kind: "human", humanKey };
    const name = humanKey ? HUMANS_LABEL(humanKey) : "大家";
    show(humanKey ? name : "等緊你哋嘅嘢");
    const waiting = office.filter((info) => (humanKey ? info.visiting === humanKey : Boolean(info.visiting)));
    if (!waiting.length) { note(`而家冇嘢等緊 ${name}。`, "muted"); return; }
    note(`${waiting.length} 樣嘢等緊 ${name}：撳入去批或者留 comment。`);
    const list = el("ul", "console-list");
    for (const info of waiting) {
      const item = el("li"); const open = el("button", "console-row", ""); open.type = "button";
      open.append(el("span", "", `${info.name.replace(/ Agent$/, "")}：${info.current?.title ?? ""}`), el("small", `pill ${info.current?.status ?? ""}`, STATUS_TEXT[info.current?.status] ?? ""));
      open.addEventListener("click", () => window.dispatchEvent(new CustomEvent("office-open-agent", { detail: { key: info.key, taskId: info.current?.id } })));
      item.append(open); list.append(item);
    }
    body.append(list);
    if (!canControl()) signInNote();
  }
  const HUMANS_LABEL = (k) => HUMAN_NAMES[k] ?? k;

  function done(text) {
    body.replaceChildren(el("p", "console-done", text));
    window.office.onRefresh?.();
    window.dispatchEvent(new CustomEvent("office-refresh"));
    setTimeout(() => { if (current) hide(); }, 2200);
  }

  function signInPrompt() {
    if (current?.kind === "signin") return;
    current = { kind: "signin" };
    show("登入 AI Office");
    note("用你 AI Workspace 嘅帳戶登入（GitHub 或者 email），之後就可以喺 office 度直接批、要改同派 task。");
    const go = el("button", "console-btn ok", "去登入"); go.type = "button";
    go.addEventListener("click", () => void window.office.signIn?.());
    body.append(go);
  }

  window.OfficeControl = { openAgent, openHuman, hide, canControl, signInPrompt };
})();
