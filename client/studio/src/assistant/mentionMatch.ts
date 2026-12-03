/* The @ menu's matching and the pill list (mention.tsx), apart so the unit tests can run them. */
export interface MentionItem { key: string; group: string; label: string; hint?: string; ref: Record<string, unknown> }

export function mentionMatches(all: MentionItem[], query: string): MentionItem[] {
  const q = query.toLowerCase();
  const n = /^\d+$/.test(q) ? q : "";
  return all.filter((i) => !q || i.label.toLowerCase().includes(q) || (i.hint ?? "").toLowerCase().includes(q) || (n && i.label === `Scene ${n}`)).slice(0, 8);
}

/** Add a reference to a pill list (no repeats, at most 8) and return its number. */
export function addTo<T>(refs: T[], setRefs: (f: (all: T[]) => T[]) => void, ref: T): number {
  const same = refs.findIndex((x) => JSON.stringify(x) === JSON.stringify(ref));
  if (same >= 0) return same + 1;
  setRefs((all) => [...all, ref].slice(-8));
  return Math.min(refs.length + 1, 8);
}
