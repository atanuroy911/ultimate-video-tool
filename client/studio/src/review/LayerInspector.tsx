import { Copy, Scissors, Sparkles, Trash2 } from "lucide-react";
import { Panel } from "../ds";
import type { LClip, MediaItem } from "../types";
import * as Ops from "./layerOps";
import type { Layers } from "./useLayers";
import { timeStore } from "./timeStore";
import MotionEditor from "./MotionEditor";
import { useEffect, useState } from "react";
import { get } from "../api";
import { repositionMotion } from "./motionMath";
import TransformControls from "./TransformControls";
import { saveOwn, together, useEffects, type FxItem } from "../workbench/effects";
import MovePicker from "../workbench/MovePicker";
import { toast } from "../store";
import { Check2, Modal } from "../ui";

/** A range input that shows the change at once and saves when it is let go. */
function Num({ label, value, min, max, step, unit, layers, onSet, fmt }: { label: string; value: number; min: number; max: number; step: number; unit?: string; layers: Layers; onSet: (v: number) => void; fmt?: (v: number) => string }) {
  const save = () => layers.commit();
  return (
    <label className="field"><span>{label} <em className="muted" style={{ fontStyle: "normal" }}>{fmt ? fmt(value) : `${value}${unit ?? ""}`}</em></span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onSet(+e.target.value)} onPointerUp={save} onBlur={save} onKeyUp={(e) => (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") && save()} />
    </label>
  );
}

/** A choice out of the effects library, in its groups. */
function Pick({ label, value, items, none, onPick }: { label: string; value?: string; items: FxItem[]; none: string; onPick: (id: string | undefined) => void }) {
  const groups = [...new Set(items.map((i) => i.group))];
  return <label className="field"><span>{label}</span>
    <select value={value ?? ""} aria-label={label} onChange={(e) => onPick(e.target.value || undefined)}>
      <option value="">{none}</option>
      {groups.map((g) => <optgroup key={g} label={g}>{items.filter((i) => i.group === g).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>)}
    </select></label>;
}

/** Keep this layer, with its colours and motion, as an effect to use in any video. */
function SaveToEffects({ layers, clip, name: first, project }: { layers: Layers; clip: LClip; name: string; project: string }) {
  const [open, setOpen] = useState(false), [name, setName] = useState(""), [all, setAll] = useState(true), [busy, setBusy] = useState(false);
  const group = open ? together(layers.doc, clip) : [], others = group.filter((c) => c.id !== clip.id).length;
  const save = async () => {
    setBusy(true);
    try { const made = await saveOwn(project, name.trim() || first, all ? group : [clip]); setOpen(false); toast(`“${made.name}” is in Effects, Ready-made, under Yours.`, "ok"); }
    catch (e: any) { toast(e.message, "err"); }
    finally { setBusy(false); }
  };
  return <>
    <button type="button" className="btn sm ghost" onClick={() => { setName(first); setAll(true); setOpen(true); }}><Sparkles size={13} /> Save to Effects</button>
    {open && <Modal title="Save to Effects" onClose={() => setOpen(false)} footer={<><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <form className="col" onSubmit={(e) => { e.preventDefault(); if (!busy) save(); }}>
        <label className="field"><span>Name</span><input autoFocus value={name} maxLength={40} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></label>
        {others > 0 && <Check2 checked={all} onChange={setAll}>With the {others === 1 ? "other layer" : `${others} other layers`} shown at the same time</Check2>}
        <p className="small muted">Words, colours, place and motion are kept. Use it in any video from Effects, Ready-made. Pictures and your own sounds stay with this video.</p>
      </form></Modal>}
  </>;
}

/** The inspector for a clip on an extra track: what it says or shows, where, how big, how long it fades, how loud. */
export default function LayerInspector({ project, layers, clip, media, total, onSelect, seek, time }: { project: string; layers: Layers; clip: LClip; media: Map<string, MediaItem>; total: number; onSelect: (id: string | null) => void; seek: (t: number) => void; time: number }) {
  const m = clip.media ? media.get(clip.media) : undefined;
  const set = (patch: Partial<LClip>) => layers.setLocal(Ops.patchClip(layers.doc, clip.id, repositionMotion(clip,patch)));
  const commitNow = (patch: Partial<LClip>) => layers.commit(Ops.patchClip(layers.doc, clip.id, repositionMotion(clip,patch)));
  const visual = clip.type !== "audio";
  const { data: fx } = useEffects();
  const preset = clip.type === "graphic" ? [...(fx?.graphics ?? []), ...(fx?.effects ?? [])].find((g) => g.id === clip.preset) : undefined;
  const wholePicture = !!fx?.effects.some((e) => e.id === clip.preset);            // an effect on the whole picture has no place, words or colours of its own
  const colour = (key: "color" | "color2" | "ink", label: string) => <label className="field"><span>{label}</span><input type="color" value={clip.style?.[key] ?? "#ffffff"} aria-label={label} onChange={(e) => set({ style: { [key]: e.target.value } as any })} onBlur={() => layers.commit()} /></label>;
  const [section,setSection]=useState("content");
  const active=visual&&!wholePicture?section:(section==="timing"?"timing":"content");
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const canSplit = time > clip.start + Ops.MIN && time < clip.start + clip.dur - Ops.MIN;
  const track = layers.doc.tracks.find((t) => t.id === clip.track);
  const sourceLimit = m && (m.kind === "video" || m.kind === "audio") ? m.duration || null : null;

  return (
    <div>
      <div style={{ padding: "12px 14px 4px" }}>
        <h2>{clip.type === "text" ? "Text layer" : clip.type === "graphic" ? preset?.name ?? "Graphic" : clip.type === "audio" ? "Sound layer" : "Picture / video layer"}</h2>
        <span className="small muted">{track?.name} · {clip.start.toFixed(2)}–{(clip.start + clip.dur).toFixed(2)} s{m ? ` · ${m.caption || m.id}` : ""}</span>
        {(clip.type === "text" || clip.type === "graphic") && <div><SaveToEffects layers={layers} clip={clip} name={(clip.type === "text" ? clip.text ?? "" : preset?.name ?? "").split("\n")[0].slice(0, 40)} project={project} /></div>}
      </div>
      {track?.locked && <p className="banner">This track is locked. Unlock it from its timeline menu to edit.</p>}
      <div className="inspector-section-tabs" role="tablist" aria-label="Layer controls">
        {(wholePicture?[['content','Effect'],['timing','Timing']]:visual?[['content','Content'],['position','Position'],['motion','Motion'],['timing','Timing']]:[['content','Sound'],['timing','Timing']]).map(([id,label])=><button key={id} role="tab" aria-selected={active===id} className={`btn sm ${active===id?'primary':'ghost'}`} onClick={()=>setSection(id)}>{label}</button>)}
      </div>
      <fieldset disabled={track?.locked} style={{border:0,padding:0,margin:0,minWidth:0}}>
      {active==="timing"&&<Panel title="Timing & trimming">
        <p className="small muted">Set exactly when this clip appears and disappears. Trimming a video also trims its source footage.</p>
        <div className="ed-time-fields">
          {(["start","end"] as const).map(side => <label key={side}>{side === "start" ? "Start" : "End"} (seconds)
            <input key={`${clip.id}-${clip.start}-${clip.dur}-${side}`} type="number" min={0} max={total} step={0.01} aria-label={`Clip ${side} in seconds`} defaultValue={(side === "start" ? clip.start : clip.start + clip.dur).toFixed(3)} onKeyDown={e => {if(e.key === "Enter") e.currentTarget.blur();}} onBlur={e => {
              const n = Number(e.target.value);
              if(e.target.value.trim() && Number.isFinite(n)) {
                const next = Ops.trim(layers.doc, clip.id, side, n, total, sourceLimit);
                const trimmed = next.clips.find(c => c.id === clip.id)!;
                e.target.value = (side === "start" ? trimmed.start : trimmed.start + trimmed.dur).toFixed(3);
                layers.commit(next);
              }
              else e.target.value = (side === "start" ? clip.start : clip.start + clip.dur).toFixed(3);
            }} /></label>)}
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn sm" disabled={!canSplit} onClick={() => { const r = Ops.split(layers.doc, clip.id, timeStore.t); if (r) { layers.commit(r.doc); onSelect(r.ids[1]); } }} title="Split at the playhead"><Scissors size={13} /> Split here</button>
          <button className="btn sm" onClick={() => { const r = Ops.duplicate(layers.doc, clip.id, total); if (r) { layers.commit(r.doc); onSelect(r.id); } }}><Copy size={13} /> Duplicate</button>
          <button className="btn sm danger" onClick={() => { layers.commit(Ops.remove(layers.doc, clip.id)); onSelect(null); }}><Trash2 size={13} /> Delete</button>
          <button className="btn sm ghost" onClick={() => seek(clip.start)}>Go to start</button>
        </div>
        <Num label="Fade in" value={clip.fade_in} min={0} max={Math.min(5, clip.dur / 2)} step={0.05} unit=" s" layers={layers} onSet={(v) => set({ fade_in: v })} />
        <Num label="Fade out" value={clip.fade_out} min={0} max={Math.min(5, clip.dur / 2)} step={0.05} unit=" s" layers={layers} onSet={(v) => set({ fade_out: v })} />
      </Panel>}

      {active==="content" && clip.type === "text" && (
        <Panel title="Text">
          <label className="field"><span>What it says</span>
            <textarea rows={3} className="bn" value={clip.text ?? ""} aria-label="Text of the layer" onChange={(e) => set({ text: e.target.value })} onBlur={(e) => e.target.value.trim() ? layers.commit() : layers.commit(Ops.patchClip(layers.doc, clip.id, { text: "Your text" }))} />
          </label>
          {fx && <div className="row" style={{ gap: 12 }}>
            <Pick label="Look" value={clip.look} items={fx.looks} none="Plain" onPick={(look) => { const l = fx.looks.find((x) => x.id === look); commitNow({ look, ...(l ? { style: { color: l.color ?? clip.style!.color, color2: l.color2, bg: null } as any } : {}) }); }} />
            <label className="field"><span>Typeface</span><select value={clip.style?.font ?? ""} aria-label="Typeface" onChange={(e) => commitNow({ style: { font: e.target.value || undefined } as any })}><option value="">{clip.look ? "The look's own" : "The video's own"}</option>{fx.fonts.map((f) => <option key={f}>{f}</option>)}</select></label>
          </div>}
          <Num label="Size" value={clip.style?.size ?? 0.06} min={0.02} max={0.2} step={0.005} layers={layers} onSet={(v) => set({ style: { size: v } as any })} fmt={(v) => `${Math.round(v * 100)}`} />
          <div className="row" style={{ gap: 12 }}>
            <label className="field"><span>Colour</span><input type="color" value={clip.style?.color ?? "#ffffff"} aria-label="Text colour" onChange={(e) => set({ style: { color: e.target.value } as any })} onBlur={() => layers.commit()} /></label>
            {clip.style?.color2 && colour("color2", "Second colour")}
            <label className="field"><span>Plate</span>
              <span className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={!!clip.style?.bg} aria-label="Plate behind the text" onChange={(e) => commitNow({ style: { bg: e.target.checked ? "#111111" : null } as any })} />
                {clip.style?.bg && <input type="color" value={clip.style.bg} aria-label="Plate colour" onChange={(e) => set({ style: { bg: e.target.value } as any })} onBlur={() => layers.commit()} />}
              </span>
            </label>
          </div>
          <div className="row" style={{ gap: 6 }} role="group" aria-label="Alignment">
            {(["left", "center", "right"] as const).map((a) => <button key={a} className={`btn sm ${clip.style?.align === a ? "primary" : ""}`} aria-pressed={clip.style?.align === a} onClick={() => commitNow({ style: { align: a } as any })}>{a}</button>)}
          </div>
        </Panel>
      )}

      {active==="content" && clip.type === "graphic" && preset && (
        <Panel title={wholePicture ? "Effect on the whole picture" : "Graphic"}>
          {preset.text !== undefined && <label className="field"><span>{preset.id === "route-map" ? "Places, one on each line" : preset.text.includes("\n") ? "What it says, line by line" : "What it says"}</span>
            <textarea rows={Math.max(2, preset.text.split("\n").length)} className="bn" value={clip.text ?? ""} aria-label="Words in the graphic" onChange={(e) => set({ text: e.target.value })} onBlur={() => layers.commit()} /></label>}
          {preset.id === "route-map" && <PlaceNotes text={clip.text ?? ""} />}
          <div className="row" style={{ gap: 12 }}>
            {preset.color && colour("color", "Colour")}{preset.color2 && colour("color2", "Second colour")}{preset.ink && colour("ink", "Lettering")}
          </div>
          {wholePicture && <span className="small muted">It lasts as long as its clip. Drag the clip's edges on the timeline to change that.</span>}
        </Panel>
      )}

      {visual && active==="motion" && fx && !wholePicture && (
        <Panel title="Ready-made motion">
          <MovePicker label="Comes in" kind="entrances" value={clip.enter ?? ""} items={fx.entrances} plain={[{ id: "", name: "No motion" }]} onPick={(id) => { const enter = id || undefined; commitNow({ enter, ...(enter ? { fade_in: 0 } : {}) }); }} />
          <MovePicker label="All along" kind="loop" value={clip.loop ?? ""} items={fx.loop} plain={[{ id: "", name: "Still" }]} onPick={(id) => commitNow({ loop: id || undefined })} />
          <MovePicker label="Goes out" kind="exit" value={clip.exit ?? ""} items={fx.exit} plain={[{ id: "", name: "No motion" }]} onPick={(id) => { const exit = id || undefined; commitNow({ exit, ...(exit ? { fade_out: 0 } : {}) }); }} />
          {clip.exit && <Num label="Going out takes" value={clip.exit_dur ?? 0.5} min={0.1} max={Math.max(0.2, Math.min(5, clip.dur / 2))} step={0.05} unit=" s" layers={layers} onSet={(v) => set({ exit_dur: v })} />}
        </Panel>
      )}
      {visual && active==="motion" && (
        <Panel title="By hand"><MotionEditor value={clip} start={clip.start} end={clip.start+clip.dur} seek={seek} onChange={keyframes=>commitNow({keyframes,anim:"none"})}/></Panel>
      )}
      {visual && active==="position" && (
        <Panel title="Position & size">
          <TransformControls value={clip} defaultY={.5} bounds={{start:clip.start,end:clip.start+clip.dur}} patch={patch=>commitNow({...patch,...(patch.keyframes?{anim:"none"}:{})})}/>
          <Num label="Width" value={clip.w ?? 1} min={0.05} max={2} step={0.01} layers={layers} onSet={(v) => set({ w: v })} fmt={pct} />
          {!wholePicture && <div className="field"><Check2 checked={!!clip.behind} onChange={(on) => commitNow({ behind: on || undefined })}>Behind the person</Check2>
            {clip.behind && layers.behind[clip.id] && layers.behind[clip.id] !== "ready" && <span className="small muted" role="status">{layers.behind[clip.id] === "waiting" ? "Finding the person in the picture. It moves behind them when that is done." : "Nobody was found in the picture here."}</span>}
          </div>}
          {clip.type === "media" && (
            <label className="field"><span>Height</span>
              <span className="row" style={{ gap: 8 }}>
                <input type="checkbox" checked={clip.h == null} aria-label="Keep the picture's own shape" onChange={(e) => commitNow({ h: e.target.checked ? null : 0.5 })} /> <span className="small muted">keep its own shape</span>
              </span>
            </label>
          )}
          {clip.type === "media" && clip.h != null && <Num label="Height" value={clip.h} min={0.05} max={2} step={0.01} layers={layers} onSet={(v) => set({ h: v })} fmt={pct} />}
          {clip.type === "media" && clip.h != null && (
            <div className="row" style={{ gap: 6 }} role="group" aria-label="Fit">
              {(["cover", "contain"] as const).map((f) => <button key={f} className={`btn sm ${clip.fit === f ? "primary" : ""}`} aria-pressed={clip.fit === f} onClick={() => commitNow({ fit: f })}>{f === "cover" ? "Fill the box" : "Fit inside"}</button>)}
            </div>
          )}
          <label className="field"><span>Motion</span>
            <select value={clip.anim ?? "none"} aria-label="Motion of the layer" onChange={(e) => commitNow({ anim: e.target.value })}>
              {[["none", "None"], ["zoom_in", "Slow zoom in"], ["zoom_out", "Slow zoom out"], ["slide_left", "Slide in from the right"], ["slide_right", "Slide in from the left"], ["slide_up", "Slide in from below"], ["slide_down", "Slide in from above"], ["pulse", "Gentle pulse"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => commitNow({ x: 0.5, y: 0.5, w: 1, h: null })}>Full frame</button>
            <button className="btn sm" onClick={() => commitNow({ x: 0.8, y: 0.2, w: 0.3, h: null })}>Corner picture</button>
          </div>
        </Panel>
      )}

      {active==="content" && clip.type==="media" && <Panel title="Picture / video"><p>{m?.caption||m?.id||"Media"}</p><button className="btn sm" onClick={()=>seek(clip.start)}>Show in video</button></Panel>}
      {active==="content" && (clip.type === "audio" || (clip.type === "media" && m?.kind === "video" && m.audio_file)) && (
        <Panel title="Sound">
          <Num label="Volume" value={clip.volume ?? 1} min={0} max={2} step={0.05} layers={layers} onSet={(v) => set({ volume: v })} fmt={pct} />
          {clip.type === "media" && <span className="small muted">A video's own sound is off unless you turn it up here.</span>}
        </Panel>
      )}
      </fieldset>
    </div>
  );
}

/** Which of the typed places the map knows, in one quiet line: a place it cannot find is left off the map. */
function PlaceNotes({ text }: { text: string }) {
  const [lost, setLost] = useState<string[]>([]);
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => get<{ stops: { text: string; found: unknown }[] }>(`/api/places?q=${encodeURIComponent(text)}`).then((r) => on && setLost(r.stops.filter((x) => !x.found).map((x) => x.text)), () => {}), 350);
    return () => { on = false; clearTimeout(t); };
  }, [text]);
  return lost.length ? <p className="small" role="status">Not on the map: <span className="bn">{lost.join(", ")}</span>. Try the town’s usual name, or write <span className="mono">Label | latitude, longitude</span>.</p>
    : <p className="small muted">For your own label, write <span className="mono bn">আমার ক্যাম্পাস | Kunming</span>.</p>;
}
