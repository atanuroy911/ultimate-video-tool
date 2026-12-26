/* What makes the desktop app a window of its own system and not a page in a frame (the other half: client/desktop/window.js). In a browser nothing
   here does anything, and the page looks the same without the window's bar. */
import { useEffect, useState } from "react";
import { Store } from "./store";
import type { JobInfo } from "./types";

interface NativeWindow {
  platform: string; material: boolean; starting?: boolean;
  theme: (choice: "light" | "dark") => void;
  menu: (x: number, y: number) => void;
  progress: (part: number) => void;
  finished: (o: { title: string; body: string; path: string }) => void;
  onGo: (cb: (to: string) => void) => () => void;
}
export const nativeWindow: NativeWindow | undefined = (window as any).vtDesktop?.window;

/* The window is there before its server is (every start of the app): what the page asks waits behind one question to the app. Sending everything at once would
   fill the browser's six connections with waiting questions, and no other page could load until the server answered. */
export const startingStore = new Store(false);
function waitForServer() {
  const real = window.fetch.bind(window);
  startingStore.set(true);
  const up = real("/__client/ready").catch(() => undefined).then(() => { window.fetch = real; startingStore.set(false); });
  window.fetch = (what, how) => (/^\/(api|media|bundled|\.well-known)\//.test(typeof what === "string" ? what : "") ? up.then(() => real(what, how)) : real(what, how));
}

/** Before the first paint: the styles for a window without a frame (shell.css) hang on these. */
export function markNative() {
  const root = document.documentElement;
  if (!nativeWindow) return;
  root.dataset.desktop = nativeWindow.platform;
  if (nativeWindow.material) root.dataset.material = "";
  if (nativeWindow.starting) waitForServer();
  document.addEventListener("dragstart", (e) => {                       // pictures and links do not come off the page like in a browser
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("img, a") && !t.closest("[draggable='true']")) e.preventDefault();
  });
}

const VIDEO_JOBS = new Set(["pipeline", "director", "export", "scene-video", "shapes"]);
let known = new Map<string, JobInfo["status"]>();

/** The taskbar shows how far the video is; a finished or failed one is said by the system when the person is elsewhere. */
export function useNativeJobs(jobs: Record<string, JobInfo>) {
  useEffect(() => {
    if (!nativeWindow) return;
    const mine = Object.values(jobs).filter((j) => VIDEO_JOBS.has(j.kind));
    const running = mine.filter((j) => j.status === "running");
    nativeWindow.progress(running.length ? Math.max(0.02, Math.min(...running.map((j) => j.frac || 0))) : -1);
    for (const j of mine) {
      const before = known.get(j.id);
      if ((before === "running" || before === "queued") && j.project && (j.status === "done" || j.status === "error"))
        nativeWindow.finished({ title: j.status === "done" ? (j.kind === "export" ? "Your video is exported" : j.kind === "shapes" ? "The scenes are drawn" : "Your video is ready") : "The video stopped", body: j.label || "", path: j.status === "done" ? `/p/${j.project}` : `/p/${j.project}/progress` });
    }
    known = new Map(mine.map((j) => [j.id, j.status]));
  }, [jobs]);
}

/** Back and forward inside the app. The router numbers its history entries (history.state.idx). */
export function useHistoryEnds(key: string) {
  const [ends, set] = useState({ back: false, forward: false });
  useEffect(() => {
    const at = Number(window.history.state?.idx ?? 0);
    const nav = (window as any).navigation;                              // the browser engine knows whether there is something to go forward to
    set({ back: at > 0, forward: !!nav?.canGoForward });
  }, [key]);
  return ends;
}
