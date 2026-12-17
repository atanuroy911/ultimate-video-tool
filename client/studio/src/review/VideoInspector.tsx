import { useEffect, useRef, useState } from "react";
import { Swatches, Wells } from "../components/ColourWells";
import RedoModal from "../components/RedoModal";
import { tileFor, useStyleTiles } from "../components/StyleChoices";
import { Panel, Segmented } from "../ds";
import { useFetch } from "../hooks";
import { useThemes } from "../hooks";
import { post } from "../api";
import { toast } from "../store";
import type { MediaItem, ProjectSummary, Theme, VideoStyle } from "../types";
import type { Review } from "./useReview";
import ContextPanel from "./ContextPanel";

/** The Inspector when nothing is selected: settings of the whole video. */
export default function VideoInspector({ r, p, useCases, onRedirect, onRepace }: { r: Review; p: ProjectSummary; useCases: { id: string; label: string }[]; onRedirect: () => void; onRepace: (pace: string, from: string) => void }) {
  const { data: themes } = useThemes();
  const { tiles } = useStyleTiles();
  const look = p.options?.look as string | undefined;
  const tile = tileFor(tiles, { kind: (look === "reel" || look === "story" ? look : p.video_kind ?? "explainer") as VideoStyle, theme: p.theme });
  const [restyle, setRestyle] = useState(false);
  const theme = (themes || []).find((t) => t.name === p.theme);
  const media = useFetch<MediaItem[]>(`/api/projects/${p.id}/media`);
  const speaker = (media.data ?? []).find((m) => m.role === "a_roll");
  return (
    <div>
      <RedoModal id={p.id} title={p.title} open={restyle} onClose={() => setRestyle(false)} />
      <div style={{ padding: "12px 14px 4px" }}>
        <h2>Video</h2>
        <span className="small muted">Choose the style, captions and shape for the whole video. Return to selection to keep editing an individual item.</span>
      </div>
      <Panel title="Style">
        <div className="col" style={{ gap: 6 }}>
          <div className="row"><strong className="grow">{tile.name}</strong><button className="btn sm" onClick={() => setRestyle(true)}>Change style…</button></div>
          {p.style_choice?.slug && p.theme === `style-${p.style_choice.slug}` && <span className="small muted">The director chose it: {p.style_choice.why}</span>}
        </div>
        {!tile.theme && <label className="field"><span>Colours</span>
          <select value={p.theme} onChange={(e) => r.patchProject({ theme: e.target.value })}>
            {(themes || []).filter((t) => t.name === p.theme || !/^(auto|style)-/.test(t.name)).map((t) => <option key={t.name} value={t.name}>{t.name.startsWith("auto-") ? "Designed for this video" : t.label || t.name}</option>)}
          </select>
        </label>}
        {theme && <VideoColours p={p} theme={theme} onPatch={(colours) => r.patchProject({ colours })} />}
        <label className="field"><span>Purpose</span>
          <select value={p.usecase ?? "auto"} onChange={(e) => r.patchProject({ usecase: e.target.value }).then(() => toast("Changed. Use AI → Direct the whole video again to apply.", "ok", 4000))}>
            {useCases.map((u) => <option key={u.id} value={u.id}>{u.id === "auto" && p.usecase_used ? `Auto (${p.usecase_used.profile})` : u.label}</option>)}
          </select>
        </label>
      </Panel>
      {speaker && (
        <Panel title="The speaker's picture">
          <span className="small muted">This video was made from a video, so the speaker's own picture is kept (cut like the voice). The speaker is shown where the words need no picture of their own, and always at the start.</span>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => post(`/api/projects/${p.id}/aroll/apply`).then((x: any) => { r.reloadAll(); toast(`The speaker is on ${x.scenes} scene${x.scenes === 1 ? "" : "s"}`, "ok", 3000); }).catch((e: any) => toast(e.errors?.[0] || e.message, "err"))}>Show the speaker where it fits</button>
            <button className="btn sm ghost" onClick={() => post(`/api/projects/${p.id}/aroll/apply?on=false`).then(() => { r.reloadAll(); toast("Graphics only", "ok", 2500); }).catch((e: any) => toast(e.errors?.[0] || e.message, "err"))}>Graphics only</button>
          </div>
        </Panel>
      )}
      <ContextPanel id={p.id} />
      <Panel title="Pace and shape">
        <div className="col" style={{ gap: 5 }}>
          <span className="small muted" style={{ fontWeight: 600 }}>How tightly pauses are cut</span>
          <Segmented value={p.pace} label="Pace" onChange={(v) => r.patchProject({ pace: v }).then((res: any) => res?.needs_reprocess_from && onRepace(v, res.needs_reprocess_from))} options={[{ value: "calm", label: "Calm" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }]} />
        </div>
        <div className="col" style={{ gap: 5 }}>
          <span className="small muted" style={{ fontWeight: 600 }}>Shape</span>
          <Segmented value={p.aspect} label="Shape" onChange={(v) => r.patchProject({ aspect: v })} options={[{ value: "9:16", label: "9:16" }, { value: "1:1", label: "1:1" }, { value: "16:9", label: "16:9" }]} />
        </div>
      </Panel>
      <Panel title="Facts" defaultOpen={false}>
        <div className="small muted">
          {r.plan?.scenes.length ?? 0} scenes · {r.words.length} words · planner: {r.plan?.planner}
          {p.ai_brief?.topic ? <div>Topic: {p.ai_brief.topic}</div> : null}
          {p.ai_brief?.summary ? <div>{p.ai_brief.summary}</div> : null}
        </div>
      </Panel>
    </div>
  );
}

const MAIN: [string, string][] = [["bg", "Background"], ["ink", "Text"], ["accent", "Accent"], ["accent2", "Accent 2"]];

/** This video's colours: the style's own, changed here for this video only (the style itself stays as it is). */
function VideoColours({ p, theme, onPatch }: { p: ProjectSummary; theme: Theme; onPatch: (colours: Record<string, any>) => void }) {
  const [mine, setMine] = useState<Record<string, any>>(p.colours ?? {});
  const saved = JSON.stringify(p.colours ?? {});
  useEffect(() => setMine(JSON.parse(saved)), [saved]);
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const change = (next: Record<string, any>) => {               // dragging in the colour picker sends one change when it settles
    setMine(next);
    clearTimeout(wait.current);
    wait.current = setTimeout(() => onPatch(next), 400);
  };
  const val = (k: string) => mine[k] ?? theme.color[k];
  const extra: string[] = mine.extra ?? theme.color.extra ?? [], inks: string[] = mine.inks ?? theme.color.inks ?? [];
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row"><span className="small muted grow" style={{ fontWeight: 600 }}>Colours</span>
        {Object.keys(mine).length > 0 && <button className="btn sm ghost" onClick={() => { setMine({}); onPatch({}); }}>Use the style's colours</button>}
      </div>
      <Wells items={MAIN.map(([k, l]) => [k, l, val(k)])} onChange={(k, v) => change({ ...mine, [k]: v })} />
      {(extra.length > 0 || inks.length > 0) && (
        <details className="more-colours">
          <summary>More colours</summary>
          {extra.length > 0 && <Swatches label="This style's own details" hint="Frames, shapes and shadows the style draws." list={extra} onChange={(l) => change({ ...mine, extra: l })} />}
          {inks.length > 0 && <Swatches label="Picture colours" hint="The inks this style prints pictures and video in." list={inks} onChange={(l) => change({ ...mine, inks: l })} />}
        </details>
      )}
    </div>
  );
}
