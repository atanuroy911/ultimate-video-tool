// What the person can point the assistant at (docs/plans/PLAN-WORKBENCH.MD W13.1): the one list of reference kinds in the Studio.
// The same kinds are checked by the desktop app (client/desktop/acp-validate.js REF_KINDS) and written into the prompt by the server
// (server/vt/assistant_refs.py KINDS); tests/assistant-refs.test.mjs keeps the three lists equal. OpenChatCut's
// occ/src/agent/selection-refs.ts is its own agent's frame-based picks inside the timeline; it is not this wire format.
export const REF_KINDS = ["scene", "time", "range", "element", "word", "region", "layer", "media"] as const;
export type RefKind = (typeof REF_KINDS)[number];

/** A part of the frame, in video pixels (e.g. of 1080x1920). */
export type Box = { x: number; y: number; w: number; h: number };

/** One reference as it is sent: only the fields its kind uses are set. */
export interface VideoRef {
  kind: RefKind;
  scene?: string;
  element?: string;
  layer?: string;
  word?: string;
  media?: string;
  index?: number;
  t?: number;
  from?: number;
  to?: number;
  label?: string;
  box?: Box;
}

export const isRef = (v: unknown): v is VideoRef =>
  !!v && typeof v === "object" && (REF_KINDS as readonly string[]).includes((v as { kind?: unknown }).kind as string);
