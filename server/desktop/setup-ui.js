/* The first-launch setup window: choose what this computer does, watch the install (setup-view.js draws it), then add the AI programs (setup-ai.js). */
const api = window.vtSetup;
const $ = (id) => document.getElementById(id);
const cards = [...document.querySelectorAll(".choice")];
let role = "all", page = "choose", busy = false, facts = null;

function nav() {
  const order = ["choose", "install", "ai"], at = order.indexOf(page);
  order.forEach((name, i) => {
    const el = $("nav-" + name);
    el.classList.toggle("past", i < at);
    if (i === at) el.setAttribute("aria-current", "step"); else el.removeAttribute("aria-current");
  });
}
function show(next) {
  page = next;
  $("choose").hidden = page !== "choose";
  $("foot").hidden = page !== "choose";
  if (page !== "install") $("setup").hidden = true;
  $("ai").hidden = page !== "ai";
  nav();
}
function drawFacts() {
  const box = $("facts");
  box.textContent = "";
  if (!facts) return;
  const pill = (text, warn) => { const s = document.createElement("span"); s.className = "pill" + (warn ? " warn" : ""); s.textContent = text; box.appendChild(s); };
  if (role === "editor") { pill("No large downloads"); return; }
  pill(facts.card ? facts.card : "No NVIDIA graphics card: videos are made with the processor");
  if (facts.folder) pill("In " + facts.folder);
  if (facts.installed) { pill("Already installed"); return; }
  pill(`About ${facts.download} GB to download`);
  if (facts.free != null) pill(facts.free >= facts.need ? `${facts.free} GB free` : `Only ${facts.free} GB free, about ${facts.need} GB needed`, facts.free < facts.need);
}
function pick(next) {
  role = next;
  for (const c of cards) { const on = c.dataset.role === role; c.setAttribute("aria-checked", String(on)); c.tabIndex = on ? 0 : -1; }
  $("nav-install").hidden = role === "editor"; $("nav-ai").hidden = role !== "all";
  $("next").textContent = role === "editor" ? "Choose the computer" : facts && facts.installed ? "Start" : "Install";
  drawFacts();
}
function draw(setup) {
  if (page !== "install") return;
  if (!window.SetupView.render(setup, document)) { $("setup").hidden = false; $("setup-title").textContent = "Starting"; return; }
}
function waiting(title) { show("install"); $("setup").hidden = false; $("setup-title").textContent = title; }
function openAi() { if (page === "ai") return; show("ai"); window.SetupAi.open(); }
async function failed(message) {
  const state = await api.state().catch(() => null);
  if (state && state.setup && (state.setup.failed || state.setup.cancelled)) { show("install"); draw(state.setup); }
  else { show("choose"); $("note").textContent = message; }
}
async function go() {
  if (busy) return;
  busy = true; $("next").disabled = true; $("note").textContent = "";
  if (role !== "editor") waiting("Getting ready");
  try {
    await api.choose(role);                               // "all" opens the editor, or asks for the AI step (onProgress)
  } catch (e) {
    await failed(e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
  } finally { busy = false; $("next").disabled = false; }
}
cards.forEach((c, i) => {
  c.onclick = () => pick(c.dataset.role);
  c.onkeydown = (e) => {                                  // a radio group: the arrows choose
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = cards[(i + step + cards.length) % cards.length];
    pick(to.dataset.role); to.focus();
  };
});
$("next").onclick = go;
$("setup-again").onclick = go;
$("setup-stop").onclick = () => api.act("cancel");
$("setup-report").onclick = async () => { await api.act("report"); $("setup-report").textContent = "Copied"; setTimeout(() => { $("setup-report").textContent = "Copy report"; }, 1500); };
$("setup-more").onclick = () => {
  const open = $("setup-details").hidden;
  $("setup-details").hidden = !open;
  $("setup-more").setAttribute("aria-expanded", String(open));
  $("setup-more").textContent = open ? "Hide details" : "Show details";
};
api.onProgress((value) => {
  if (value.setup) draw(value.setup);
  if (value.ai) openAi();
  if (value.problem && !busy) failed(value.problem);        // a later launch, where nobody pressed a button here
});
show("choose");
pick("all");
api.state().then((s) => { facts = s.facts; pick(role); if (s.ai) openAi(); else if (s.starting && page === "choose") { waiting("Starting"); if (s.setup) draw(s.setup); } });
