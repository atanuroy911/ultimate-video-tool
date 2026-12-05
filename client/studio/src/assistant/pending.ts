// What the person pointed at (Ctrl+L, a menu's "Ask the assistant about this") waits here until the chat that takes it is on screen.
// The chats load lazily: an event sent while one was still "Opening the chat…" used to be lost (found 2026-12-05 on a fresh install).
// `point` keeps the reference and rings; a chat takes everything waiting when it mounts and whenever it hears the ring.
export type AskChannel = "vt-ask-director" | "vt-ask-about";

const waiting: Record<AskChannel, unknown[]> = { "vt-ask-director": [], "vt-ask-about": [] };

export function point(channel: AskChannel, ref: unknown): void {
  waiting[channel].push(ref);
  window.dispatchEvent(new CustomEvent(channel));
}

export function takeWaiting(channel: AskChannel): unknown[] {
  const out = waiting[channel];
  waiting[channel] = [];
  return out;
}

/** Call `add` for each waiting reference now and every time one arrives; returns the cleanup for a useEffect. */
export function listen(channel: AskChannel, add: (ref: unknown) => void): () => void {
  const drain = () => takeWaiting(channel).forEach(add);
  drain();
  window.addEventListener(channel, drain);
  return () => window.removeEventListener(channel, drain);
}
