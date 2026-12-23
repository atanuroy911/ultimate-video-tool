/* The moving part of the setup window: a wall of films beside the choices, and one film at a time while something installs. Both are decoration:
 * hidden from screen readers, still for people who ask for less motion, and paused when the window is not seen. */
window.SetupShow = (() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let films = [], at = 0, playing = false, front = 0;
  const videos = [...document.querySelectorAll("#film video")], name = document.getElementById("film-name");

  function wall() {
    const box = document.getElementById("wall");
    box.replaceChildren();
    const use = films.slice(0, 14);
    if (use.length < 6) return;
    for (let c = 0; c < 2; c++) {
      const column = document.createElement("div"); column.className = "column";
      const mine = use.filter((_, i) => i % 2 === c);
      for (const film of [...mine, ...mine]) { const img = document.createElement("img"); img.src = film.poster; img.alt = ""; column.appendChild(img); }   // twice, so the loop has no seam
      box.appendChild(column);
    }
  }
  function next() {
    if (!playing) return;
    const film = films[at++ % films.length], back = videos[1 - front], old = videos[front];
    front = 1 - front;
    back.poster = film.poster; back.src = film.loop;
    const swap = () => { back.classList.add("on"); old.classList.remove("on"); name.textContent = film.name; };
    if (still.matches) { back.preload = "none"; swap(); return; }
    back.onended = next;
    back.onerror = () => setTimeout(next, 1000);
    back.play().then(swap, swap);
  }
  function wait(on) {
    const yes = on && films.length > 0;
    document.body.classList.toggle("waiting", yes);
    if (yes === playing) return;
    playing = yes;
    if (yes) next(); else videos.forEach((v) => { v.onended = v.onerror = null; v.pause(); });
  }
  document.addEventListener("visibilitychange", () => { if (!playing || still.matches) return; const v = videos[front]; if (document.hidden) v.pause(); else v.play().catch(() => {}); });
  return { load(list) { if (films.length || !list || !list.length) return; films = list; wall(); document.body.classList.add("has-films"); }, wait };
})();
