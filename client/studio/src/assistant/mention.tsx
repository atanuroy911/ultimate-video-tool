/* W10.3: type @ in the Director's or Claude Code's message box to point at a scene or a picture without leaving the keyboard. A menu lists what
   the open video has (Review fills it with setMentionItems); choosing one adds the same pill as Ctrl+L or a drag, and puts its number, [n],
   where the @ was. Up and Down move, Enter or Tab choose, Esc closes. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import { mentionMatches, type MentionItem } from "./mentionMatch";

export { addTo } from "./mentionMatch";
export type { MentionItem };

let items: MentionItem[] = [];
const subs = new Set<() => void>();
export function setMentionItems(next: MentionItem[]): void { items = next; subs.forEach((f) => f()); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

const AT = /(^|\s)@([^\s@[\]]{0,40})$/;

/** `addRef` adds the pill and returns its number. */
export function useMention(draft: string, setDraft: (s: string) => void, addRef: (ref: Record<string, unknown>) => number) {
  const all = useSyncExternalStore(subscribe, () => items);
  const [at, setAt] = useState<{ start: number; query: string } | null>(null);
  const [hi, setHi] = useState(0);
  const found = at ? mentionMatches(all, at.query) : [];
  const caret = useRef<{ el: HTMLTextAreaElement; at: number } | null>(null);
  useLayoutEffect(() => {                                   // the cursor goes after the number as soon as the box shows the new text, before the next key
    const c = caret.current;
    if (!c) return;
    caret.current = null;
    c.el.focus();
    c.el.setSelectionRange(c.at, c.at);
  }, [draft]);

  const read = (el: HTMLTextAreaElement) => {
    const m = AT.exec(el.value.slice(0, el.selectionStart ?? el.value.length));
    setAt(m ? { start: (el.selectionStart ?? 0) - m[2].length - 1, query: m[2] } : null);
    setHi(0);
  };
  const choose = (item: MentionItem, el: HTMLTextAreaElement | null) => {
    if (!at) return;
    const n = addRef(item.ref);
    const put = `[${n}] `;
    const next = draft.slice(0, at.start) + put + draft.slice(at.start + 1 + at.query.length);
    if (el) caret.current = { el, at: at.start + put.length };
    setDraft(next);
    setAt(null);
  };
  /** Call first in the box's onKeyDown; true when the menu used the key. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!at || !found.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); return true; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(found[Math.min(hi, found.length - 1)], e.currentTarget); return true; }
    if (e.key === "Escape") { e.preventDefault(); setAt(null); return true; }
    return false;
  };
  const menu = (box: HTMLTextAreaElement | null) => (at && found.length > 0 ? (
    <ul className="mention-menu" role="listbox" aria-label="Point at">
      {found.map((i, k) => (
        <li key={i.key} role="option" aria-selected={k === hi} className={k === hi ? "on" : ""}
          onMouseDown={(e) => { e.preventDefault(); choose(i, box); }} onMouseEnter={() => setHi(k)}>
          <span className="mention-group">{i.group}</span><span className="mention-label">{i.label}</span>{i.hint && <span className="mention-hint">{i.hint}</span>}
        </li>
      ))}
    </ul>
  ) : null);
  return { read, onKeyDown, menu, open: !!at && found.length > 0, close: () => setAt(null) };
}
