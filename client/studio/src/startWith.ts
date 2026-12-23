import type { VideoStyle } from "./types";

/* What the home page hands to New video: words, a file, the microphone or a style. Kept in memory for the one step between the two pages (a file cannot
   travel in an address), and gone after New video has read it, so a reload never starts a recording by itself. */
export interface Start { text?: string; file?: File; record?: boolean; style?: { kind: VideoStyle; theme: string } }
let next: Start | null = null;
export const startWith = (what: Start) => { next = what; };
export const startedWith = () => next;
export const forgetStart = () => { next = null; };
