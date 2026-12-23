/* Draws the first-run install (setup-progress.js) in the server's window. */
window.SetupView = {
  render(setup, doc) {
    const $ = (id) => doc.getElementById(id);
    const show = !!setup && (setup.active || !!setup.failed || setup.cancelled);
    const main = doc.querySelector("main");
    $("setup").hidden = !show;
    main.classList.toggle("setting-up", show);
    if (!show) return false;
    const size = (b) => b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + " GB" : b >= 1024 ** 2 ? Math.round(b / 1024 ** 2) + " MB" : Math.round(b / 1024) + " KB";
    const clock = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    $("setup-title").textContent = setup.failed ? "Setup needs you" : setup.cancelled ? "Setup stopped" : "Setting up this computer";
    $("setup-failed").hidden = !setup.failed && !setup.cancelled;
    if (setup.failed) { $("setup-failed-title").textContent = setup.failed.title; $("setup-failed-fix").textContent = setup.failed.fix; }
    else if (setup.cancelled) { $("setup-failed-title").textContent = "Finished parts are kept"; $("setup-failed-fix").textContent = "Try again carries on from here."; }
    const d = setup.download;
    $("setup-download").hidden = !d || !d.total;
    if (d && d.total) {
      $("setup-bar").value = Math.min(100, (d.done / d.total) * 100);
      $("setup-amount").textContent = size(d.done) + " of " + size(d.total) + (d.left ? ` · ${d.left} to go` : "");
      $("setup-speed").textContent = d.rate ? size(d.rate) + "/s" + (d.eta != null ? " · " + clock(d.eta) + " left" : "") : "";
    }
    const now = setup.phases.findIndex((p) => p.state === "doing");
    if ($("setup-now-step") && now >= 0) { $("setup-now-step").textContent = setup.phases[now].label; $("setup-now-count").textContent = `Step ${now + 1} of ${setup.phases.length}`; }
    if ($("setup-activity")) { $("setup-activity").hidden = !setup.active || !!(d && d.total); $("setup-activity").textContent = setup.activity || ""; }   // no bar yet: say what is happening
    if (window.SetupShow) window.SetupShow.wait(!!setup.active);
    const list = $("setup-steps");
    list.textContent = "";
    for (const p of setup.phases) {
      const li = doc.createElement("li");
      const state = setup.failed && p.state === "doing" ? "failed" : setup.cancelled && p.state === "doing" ? "todo" : p.state;
      li.className = "step " + state;
      const mark = doc.createElement("span"); mark.className = "mark"; mark.setAttribute("aria-hidden", "true");
      const text = doc.createElement("div"); text.className = "grow"; text.textContent = p.label;
      const notes = p.id === "check" ? setup.checks.map((c) => (c.ok ? "" : "⚠ ") + c.text) : p.state === "doing" && setup.active && setup.activity ? [setup.activity] : [];
      for (const n of notes) { const small = doc.createElement("small"); small.textContent = n; text.appendChild(small); }
      if (p.state === "doing") li.setAttribute("aria-current", "step");
      li.append(mark, text);
      list.appendChild(li);
    }
    $("setup-log").textContent = setup.log.join("\n") || "Nothing yet.";
    $("setup-time").textContent = setup.active ? clock(Math.max(0, Math.round((Date.now() - setup.started) / 1000))) : "";
    $("setup-stop").hidden = !setup.active;
    $("setup-again").hidden = setup.active;
    $("setup-report").hidden = !setup.failed;
    return true;
  },
};
