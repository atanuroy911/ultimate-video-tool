import { useEffect } from "react";
import { get } from "./api";
import { BACK_EVENT } from "./connection";
import { onChanged, Store, useStore } from "./store";
import type { ProjectSummary } from "./types";

/* Every video, once for the whole app: the sidebar, the home page and the find box read the same list, so opening the home page again shows it at once
   while a fresh one is fetched. Several changes close together ask once. */
interface List { data: ProjectSummary[] | null; error: string | null; loading: boolean }
const store = new Store<List>({ data: null, error: null, loading: true });
let asking: Promise<void> | null = null, again = false, timer: number | undefined, started = false;

export function reloadProjects(): Promise<void> {
  if (asking) { again = true; return asking; }
  asking = get<ProjectSummary[]>("/api/projects")
    .then((data) => store.set({ data, error: null, loading: false }))
    .catch((e) => store.set((s) => ({ ...s, error: e.message || "Failed to load", loading: false })))
    .finally(() => { asking = null; if (again) { again = false; void reloadProjects(); } });
  return asking;
}
const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(reloadProjects, 120); };

export function useProjects() {
  const s = useStore(store);
  useEffect(() => {
    if (!started) { started = true; onChanged(soon); window.addEventListener(BACK_EVENT, soon); }
    void reloadProjects();
  }, []);
  return { ...s, refetch: reloadProjects };
}

const LAST = "vt-last-project";
export const lastProject = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
export const rememberProject = (id: string) => { try { localStorage.setItem(LAST, id); } catch { /* private window */ } };
/** The video is still being made (not just a download being rendered): only then does opening it show progress. A finished video that is exporting opens in the editor. */
export const isBeingMade = (p: ProjectSummary) => ["processing", "interrupted", "cancelled"].includes(p.status) || (!!p.active_job && p.active_job.kind !== "export");
export const projectPath = (p: ProjectSummary) => (isBeingMade(p) ? `/p/${p.id}/progress` : `/p/${p.id}`);
export const newestFirst = (list: ProjectSummary[]) => [...list].sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
