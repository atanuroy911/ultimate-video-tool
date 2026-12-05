/* W10.3: the message box's attach button and its height. A file attached here goes into the video's media bin first (the same upload as the
   bin's), then the message points at it as a media pill; the director and Claude Code use it like any other picture of the video. */
import { Paperclip } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { toast } from "../store";
import { Spinner } from "../ui";
import type { VideoRef } from "./refs";

export type MediaRef = VideoRef & { kind: "media"; media: string; label: string };

export function AttachButton({ projectId, onAdded, disabled }: { projectId: string; onAdded: (ref: MediaRef) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (files: File[]) => {
    setBusy(true);
    for (const f of files) {
      const fd = new FormData();
      fd.append("file", f);
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/media`, { method: "POST", body: fd });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.id) throw new Error(body.detail || `Could not add ${f.name}`);
        onAdded({ kind: "media", media: body.id, label: String(body.caption || f.name).slice(0, 120) });
      } catch (e: any) {
        toast(e.message, "err", 6000);
      }
    }
    setBusy(false);
  };
  return (
    <>
      <button type="button" className="btn sm ghost" disabled={busy || disabled} onClick={() => input.current?.click()}
        aria-label="Attach a picture or clip" title="Attach a picture or clip: it goes into the media bin and the message points at it">
        {busy ? <Spinner /> : <Paperclip size={14} />}
      </button>
      <input ref={input} type="file" multiple hidden accept="image/*,video/*,.gif" aria-label="Attach a file"
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void upload(files); }} />
    </>
  );
}

/** The box grows with what is typed, up to `lines` lines, then scrolls. */
export function useGrow(box: RefObject<HTMLTextAreaElement | null>, text: string, lines = 8): void {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 || 20;
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    el.style.height = "auto";
    const max = line * lines + pad;
    el.style.height = `${Math.min(el.scrollHeight + (cs.boxSizing === "border-box" ? parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) : 0), max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [box, text, lines]);
}
