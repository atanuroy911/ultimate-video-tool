/* The first-launch setup window: choose what this computer does, then watch the install (setup-view.js draws it). */
const api = window.vtSetup;
const $ = (id) => document.getElementById(id);
const cards = [...document.querySelectorAll(".choice")];
let role = "all", page = "choose", busy = false, facts = null;

function nav() {
  const order = ["choose", "install", "start"], at = order.indexOf(page);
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
  if (page === "choose") $("setup").hidden = true;
  nav();
}
function drawFacts() {
  const box = $("facts");
  box.textContent = "";
  if (!facts) return;
  const pill = (text, warn) => { const s = document.createElement("span"); s.className = "pill" + (warn ? " warn" : ""); s.textContent = text; box.appendChild(s); };
  if (role === "editor") { pill("No large downloads"); return; }
  pill(facts.card ? facts.card : "No NVIDIA graphics card: videos are made with the processor");
  if (facts.installed) { pill("Already installed"); return; }
  pill(`About ${facts.download} GB to download`);
  if (facts.free != null) pill(facts.free >= facts.need ? `${facts.free} GB free` : `Only ${facts.free} GB free, about ${facts.need} GB needed`, facts.free < facts.need);
}
function pick(next) {
  role = next;
  for (const c of cards) { const on = c.dataset.role === role; c.setAttribute("aria-checked", String(on)); c.tabIndex = on ? 0 : -1; }
  $("next").textContent = role === "editor" ? "Choose the computer" : facts && facts.installed ? "Start" : "Install";
  drawFacts();
}
function draw(setup) {
  if (page !== "install") return;
  if (!window.SetupView.render(setup, document)) { $("setup").hidden = false; $("setup-title").textContent = "Starting"; return; }
}
async function go() {
  if (busy) return;
  busy = true; $("next").disabled = true; $("note").textContent = "";
  if (role !== "editor") { show("install"); $("setup").hidden = false; $("setup-title").textContent = "Getting ready"; }
  try {
    await api.choose(role);
    if (role !== "editor") { show("start"); $("setup").hidden = true; }
  } catch (e) {
    const message = e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
    const state = await api.state().catch(() => null);
    if (state && state.setup && (state.setup.failed || state.setup.cancelled)) draw(state.setup);
    else { show("choose"); $("note").textContent = message; }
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
api.onProgress((value) => { if (value.setup) draw(value.setup); });
show("choose");
pick("all");
api.state().then((s) => { facts = s.facts; pick(role); if (s.setup && s.setup.active) { show("install"); draw(s.setup); } });
