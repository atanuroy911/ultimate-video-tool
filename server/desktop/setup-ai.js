/* The setup window's last step: the AI programs. It picks by the same rules as the editor's own wizard (client/studio SetupWizard.tsx), which keeps
 * the finer choices; here one button installs what fits. setup-ui.js opens it once the engine answers. */
window.SetupAi = (() => {
  const api = window.vtSetup;
  const $ = (id) => document.getElementById(id);
  const NAME = { ollama: "Writing AI", comfy: "Picture AI", basics: "Voices and listening" };
  const ABOUT = { ollama: "Plans each video and writes its script.", comfy: "Draws a picture for every sentence.", basics: "Hears recordings, speaks offline, cuts out pictures." };
  const OFF = { ollama: "Not now. Videos are planned by simple rules, or by Claude or Codex if you connect them.", comfy: "Not now. Each picture becomes a card with the key words." };
  const ICON = { ollama: "M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z", comfy: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM21 15l-5-5L5 21M8.5 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z", basics: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" };
  let o = null, modes = {}, config = {}, plans = null, job = null, checks = {}, leaving = false;

  const gb = (n) => (n >= 100 ? Math.round(n) : Number(n.toFixed(1))) + " GB";
  const plainError = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  const active = () => !!job && ["queued", "running"].includes(job.status);
  const ids = (mode) => o.engines.filter((e) => modes[e.id] === mode).map((e) => e.id);
  const total = () => (plans || []).reduce((a, p) => a + p.total_gb, 0);

  function decide() {
    const m = o.models || { pictures: [], language: [] };
    for (const e of o.engines) {
      if (e.id === "basics") { modes.basics = "local"; continue; }
      const found = (o.existing[e.id] || []).length > 0;
      let mode = found ? "remote" : o.recommended[e.id] || "off";
      if (mode === "remote" && !found) mode = e.id !== "comfy" || m.pictures.some((p) => p.fits) ? "local" : "off";
      mode = o.choices[e.id] || mode;
      modes[e.id] = mode === "local" && !e.installable ? "off" : mode;
    }
    const saved = m.pictures.find((p) => p.id === o.picture_model && p.fits), best = m.pictures.find((p) => p.id === m.picture_default);
    config = {
      bundles: o.bundles.filter((b) => b !== "clips" || (m.clips && m.clips.fits)),
      picture_model: saved && (saved.speed === "fast" || !best || best.speed !== "fast") ? saved.id : m.picture_default || "",
      language_model: m.language.some((x) => x.id === o.language_model) ? o.language_model : m.language_default || "",
    };
  }
  const model = (id) => {
    const m = id === "basics" ? null : o.models;          // the engine's own models have no one name
    const x = m && (id === "comfy" ? m.pictures.find((p) => p.id === config.picture_model) : m.language.find((p) => p.id === config.language_model));
    return x ? x.label : "";
  };
  async function size() {
    const local = ids("local");
    if (!local.length) { plans = []; return; }
    plans = await api.fetch("GET", "/api/setup/plan?" + new URLSearchParams({ engines: local.join(","), bundles: config.bundles.join(","), picture_model: config.picture_model, language_model: config.language_model }));
  }

  function button(id, label, onclick, disabled) {
    const b = $(id);
    b.hidden = !label; b.disabled = !!disabled; b.textContent = label || ""; b.onclick = onclick || null;
  }
  function row(e) {
    const mode = modes[e.id], plan = (plans || []).find((p) => p.engine === e.id), check = checks[e.id];
    const el = document.createElement("div"); el.className = "item ai-row" + (mode === "off" ? " off" : "");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); shape.setAttribute("d", ICON[e.id] || ""); svg.appendChild(shape);
    const text = document.createElement("div"); text.className = "grow";
    const add = (tag, value, cls) => { const n = document.createElement(tag); n.textContent = value; if (cls) n.className = cls; text.appendChild(n); };
    add("strong", NAME[e.id] || e.label);
    add("span", ABOUT[e.id] || e.about, "small muted");
    const state = mode === "off" ? OFF[e.id] || "Not now." : mode === "remote" ? "Uses the one already on this computer" : [model(e.id), plan && !plan.total_gb ? "Installed" : ""].filter(Boolean).join(" · ");
    if (check || state) add("span", check ? check.text : state, "small" + (check ? (check.ok ? " good" : check.ok === false ? " bad" : " muted") : ""));
    el.append(svg, text);
    if (plan && plan.total_gb) { const s = document.createElement("span"); s.className = "small muted"; s.textContent = gb(plan.total_gb); el.appendChild(s); }
    return el;
  }
  function draw() {
    $("ai-engines").replaceChildren(...o.engines.map(row));
    $("ai-engines").hidden = false;
    $("ai-progress").hidden = !active();
    window.SetupShow.wait(active());
    if (!active()) return;
    const pct = Math.round((job.frac || 0) * 100);
    $("ai-title").textContent = "Installing the AI programs";
    $("ai-lead").textContent = "You can open the editor now. The install keeps going while the app is open.";
    $("ai-bar").value = pct;
    $("ai-amount").textContent = (NAME[job.stage] ? NAME[job.stage] + " · " : "") + (job.msg || "Starting…");
    $("ai-percent").textContent = pct + "%";
    button("ai-stop", "Stop", () => api.fetch("POST", "/api/jobs/" + job.id + "/cancel").catch((e) => { $("ai-note").textContent = plainError(e); }));
    button("ai-go", "Open the editor", () => leave(false));
  }
  function offer(title, lead, label) {
    $("ai-title").textContent = title; $("ai-lead").textContent = lead;
    const problems = (plans || []).flatMap((p) => p.problems);
    $("ai-note").textContent = problems.join(" ");
    button("ai-go", label, install, problems.length > 0);
    button("ai-stop", "Not now", () => leave(false));
  }
  function finish(title, lead) {
    $("ai-title").textContent = title; $("ai-lead").textContent = lead;
    button("ai-stop"); button("ai-go", "Start creating", () => leave(true));
  }

  // "done" stops the editor's reminder; leaving early keeps it, so the person can finish there
  async function leave(done) {
    if (leaving) return;
    leaving = true; $("ai-go").disabled = true; $("ai-stop").disabled = true;
    try {
      if (done) await api.fetch("PUT", "/api/setup", { step: "done", done: true });
      await api.continue();
    } catch (e) { $("ai-note").textContent = plainError(e); $("ai-go").disabled = false; $("ai-stop").disabled = false; }
    finally { leaving = false; }
  }
  async function connectFound() {
    for (const id of ids("remote")) {
      const url = (o.existing[id] || [])[0];
      if (!url) continue;                                    // connected earlier, in the editor
      const r = await api.fetch("POST", "/api/engines/" + id + "/test", { mode: "remote", url });
      if (r.ok) await api.fetch("PUT", "/api/engines/" + id, { mode: "remote", url });
    }
  }
  async function verify() {
    const use = o.engines.filter((e) => e.id !== "basics" && modes[e.id] !== "off");
    $("ai-title").textContent = "Checking that it works"; $("ai-lead").textContent = "Each AI program does a tiny piece of work. The first picture can take a minute.";
    button("ai-stop", "Skip the check", () => leave(false)); button("ai-go");
    for (const e of use) checks[e.id] = { text: "Waiting…" };
    for (const e of use) {
      checks[e.id] = { text: "Checking…" }; draw();
      try { const r = await api.fetch("POST", "/api/setup/try/" + e.id); checks[e.id] = { ok: !!r.ok, text: r.ok ? "Works" : r.says }; }
      catch (err) { checks[e.id] = { ok: false, text: plainError(err) }; }
      draw();
    }
    if (use.every((e) => checks[e.id].ok)) finish("Ready", "Everything works. Make your first video.");
    else {
      $("ai-title").textContent = "One part needs a look"; $("ai-lead").textContent = "You can start now and fix it later on the Server page.";
      button("ai-stop", "Check again", verify); button("ai-go", "Open the editor", () => leave(false));
    }
  }
  async function follow() {
    let misses = 0;
    while (active()) {
      draw();
      await new Promise((r) => setTimeout(r, 1500));
      try { job = await api.fetch("GET", "/api/jobs/" + job.id); misses = 0; }
      catch (e) { if (++misses >= 20) throw e; }           // a busy computer answers late; half a minute of silence is a fault
    }
    const ended = job; job = null;
    await size(); draw();
    if (ended.status === "done") return verify();
    offer(ended.status === "cancelled" ? "Stopped" : "The install stopped", ended.status === "cancelled" ? "Finished parts are kept." : ended.error || "Finished parts are kept.", "Try again");
  }
  async function install() {
    $("ai-note").textContent = ""; checks = {};
    $("ai-go").disabled = true; $("ai-stop").disabled = true;
    try {
      await api.fetch("PUT", "/api/setup", { choices: Object.fromEntries(Object.entries(modes).filter(([id]) => id !== "basics")), ...config });
      await connectFound();
      const engines = ids("local");
      if (!engines.length || !total()) return await verify();
      job = await api.fetch("POST", "/api/setup/install", { engines, ...config });
      await follow();
    } catch (e) { job = null; draw(); offer("The install stopped", "Finished parts are kept.", "Try again"); $("ai-note").textContent = plainError(e); }
  }
  async function open() {
    $("ai-title").textContent = "AI programs"; $("ai-lead").textContent = "Looking at what fits this computer…"; $("ai-note").textContent = "";
    $("ai-engines").hidden = true; $("ai-progress").hidden = true; window.SetupShow.wait(false);
    button("ai-go"); button("ai-stop", "Not now", () => leave(false));
    try {
      o = await api.fetch("GET", "/api/setup");
      o.engines.push({ id: "basics", label: NAME.basics, installable: true });      // the engine's own models: always here, nothing to choose
      decide(); await size();
      job = (await api.fetch("GET", "/api/jobs")).find((j) => j.kind === "setup" && ["queued", "running"].includes(j.status)) || null;
      if (job) return await follow();
      draw();
      if (total()) offer("Add the AI programs", "We picked what fits this computer. You can choose others later on the Server page.", "Install · " + gb(total()));
      else offer("Add the AI programs", "They are already on this computer. Video Tool connects them and checks that they work.", "Connect and check");
    } catch (e) {
      $("ai-lead").textContent = "The AI programs could not be read.";
      $("ai-note").textContent = plainError(e);
      button("ai-go", "Try again", open); button("ai-stop", "Not now", () => leave(false));
    }
  }
  return { open };
})();
