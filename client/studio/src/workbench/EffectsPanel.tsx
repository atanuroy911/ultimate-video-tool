// The Effects tab of the Library (docs/plans/PLAN-EFFECTS.MD): every text look, animation, transition, motion graphic and picture effect as a small
// moving picture drawn by the video's own code. One click puts it in the video: on what is selected when it fits, else at the playhead.
import { Star, X as Cross } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as Ops from "../review/layerOps";
import type { Layers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import { toast } from "../store";
import type { LClip, MediaItem, Scene } from "../types";
import { Check2, Modal, Seg, Spinner } from "../ui";
import { bringSounds, graphicWith, loadRuntime, ownClips, removeOwn, soundsAt, stack, templateClips, textWith, toggleStar, useEffects, useStars, useOwnEffects, type OwnEffect, type SoundAt, type Demo, type FxItem, type FxKind, type FxTemplate } from "./effects";
import { useSelection } from "./selection";

type Part = "templates" | "looks" | "motion" | "transitions" | "graphics" | "effects";
const PARTS: { value: Part; label: string }[] = [
  { value: "templates", label: "Ready-made" }, { value: "looks", label: "Text" }, { value: "motion", label: "Motion" },
  { value: "transitions", label: "Cuts" }, { value: "graphics", label: "Graphics" }, { value: "effects", label: "Picture" },
];
type When = "entrances" | "loop" | "exit";
const FIELD = { entrances: "enter", loop: "loop", exit: "exit" } as const;

const W = 124, H = 72;
/** One preset, still until the pointer or the keyboard is on it. Drawn only while it is on screen. */
function Tile({ kind, item, on, disabled, onPick, onRemove, starred, onStar }: { onRemove?: () => void; starred?: boolean; onStar?: () => void; kind: FxKind | "templates"; item: { id: string; name: string }; on?: boolean; disabled?: boolean; onPick: () => void }) {
  const host = useRef<HTMLSpanElement>(null), demo = useRef<Demo | null>(null), hot = useRef(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let seen = false, gone = false;
    const drop = () => { demo.current?.tl.kill(); demo.current = null; el.textContent = ""; };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (!seen) return drop();
      loadRuntime().then((X) => {
        if (gone || !seen || demo.current) return;
        const d = X.fxDemo(kind, item, el, W, H);
        demo.current = d;
        if (hot.current) play(); else d.tl.time(d.poster);
      }).catch(() => { el.textContent = "No preview"; });
    }, { rootMargin: "120px" });
    io.observe(el);
    return () => { gone = true; io.disconnect(); drop(); };
  }, [kind, item]);
  const play = () => { hot.current = true; const d = demo.current; if (!d || matchMedia("(prefers-reduced-motion: reduce)").matches) return; d.tl.eventCallback("onComplete", () => { if (hot.current) d.tl.play(0); }); d.tl.play(0); };
  const rest = () => { hot.current = false; const d = demo.current; if (d) { d.tl.pause(); d.tl.time(d.poster); } };
  return (
    <li>
      <button type="button" className={`fx-tile ${on ? "on" : ""}`} aria-pressed={on} disabled={disabled} onClick={onPick} onPointerEnter={play} onPointerLeave={rest} onFocus={play} onBlur={rest}>
        <span className="fx-tile-pic" ref={host} aria-hidden />
        <span className="fx-tile-name">{item.name}</span>
      </button>
      {onStar && <button type="button" className={`fx-tile-x fx-tile-star ${starred ? "on" : ""}`} aria-pressed={starred} aria-label={`${item.name}: favourite`} title={starred ? "Remove from favourites" : "Add to favourites"} onClick={onStar}><Star size={12} fill={starred ? "currentColor" : "none"} /></button>}
      {onRemove && <button type="button" className="fx-tile-x" aria-label={`Remove ${item.name} from your effects`} title="Remove from your effects" onClick={onRemove}><Cross size={12} /></button>}
    </li>
  );
}

function Groups<T extends FxItem | FxTemplate>({ kind, items, query, current, none, onPick }: { kind: FxKind | "templates"; items: T[]; query: string; current?: string; none?: () => void; onPick: (t: T) => void }) {
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((t) => `${t.name} ${t.group} ${t.id}`.toLowerCase().includes(q)) : items;
  const groups = useMemo(() => { const m = new Map<string, T[]>(); shown.forEach((t) => m.set(t.group, [...(m.get(t.group) ?? []), t])); return [...m]; }, [shown]);
  const stars = useStars(), liked = shown.filter((t) => stars.includes(`${kind}:${t.id}`));
  const tile = (t: T) => <Tile key={t.id} kind={kind} item={t} on={current === t.id} onPick={() => onPick(t)} starred={stars.includes(`${kind}:${t.id}`)} onStar={() => toggleStar(`${kind}:${t.id}`)} />;
  if (!shown.length) return <p className="small muted" role="status">Nothing matches “{query}”.</p>;
  return <>
    {none && current && <button type="button" className="btn sm" onClick={none}>Take it off</button>}
    {liked.length > 0 && <section className="fx-group"><h3>Favourites</h3><ul className="fx-grid">{liked.map(tile)}</ul></section>}
    {groups.map(([g, list]) => (
      <section key={g} className="fx-group"><h3>{g}</h3>
        <ul className="fx-grid">{list.map(tile)}</ul>
      </section>
    ))}
  </>;
}

/** The person's own effects, first in the Ready-made part. */
function Yours({ query, onPick }: { query: string; onPick: (o: OwnEffect) => void }) {
  const items = useOwnEffects(), q = query.trim().toLowerCase();
  const shown = useMemo(() => items.filter((o) => !q || `${o.name} yours`.toLowerCase().includes(q)).map((o) => ({ o, tile: { ...o, layers: ownClips(o, 0.1) } })), [items, q]);
  const [leaving, setLeaving] = useState<OwnEffect | null>(null);
  if (!shown.length) return q ? null : <p className="small muted fx-hint">To add your own: select a text or graphic on the timeline, then “Save to Effects”.</p>;
  return <section className="fx-group"><h3>Yours</h3>
    <ul className="fx-grid">{shown.map(({ o, tile }) => <Tile key={o.id} kind="templates" item={tile} onPick={() => onPick(o)} onRemove={() => setLeaving(o)} />)}</ul>
    {leaving && <Modal title={`Remove “${leaving.name}”?`} onClose={() => setLeaving(null)} footer={<><button className="btn" onClick={() => setLeaving(null)}>Keep it</button>
      <button className="btn danger" onClick={() => { const o = leaving; setLeaving(null); removeOwn(o.id).catch((e) => toast(e.message, "err")); }}>Remove</button></>}><p>It leaves your effects. Videos that use it stay as they are.</p></Modal>}
  </section>;
}

const WITH_SOUND = "vt.effects.sound";
export default function EffectsPanel({ r, layers, query, scene, idx, selectLayer, show, playhead, onSounds }: {
  /** sounds were added to the video: read them again */ onSounds: (m: MediaItem[]) => void;
  /** play a stretch of the video once and put the playhead back, so what was just added is seen moving */ show: (from: number, to: number) => void;
  /** where the person left the playhead, also while something just added is being shown */ playhead: () => number;
  r: Review; layers: Layers; query: string; scene: Scene | null; idx: number; selectLayer: (id: string | null) => void }) {
  const { data: fx, error } = useEffects();
  const [part, setPart] = useState<Part>("templates");
  const ready = useMemo(() => (fx ? fx.templates.map((t) => ({ ...t, layers: templateClips(t, 0.1, fx) })) : []), [fx]);
  const [when, setWhen] = useState<When>("entrances");
  const [loud, setLoud] = useState(() => { try { return localStorage.getItem(WITH_SOUND) !== "off"; } catch { return true; } });
  const keepLoud = (on: boolean) => { setLoud(on); try { localStorage.setItem(WITH_SOUND, on ? "on" : "off"); } catch { /* not kept */ } };
  const { selLayer, selEl } = useSelection();
  const layersNow = useRef(layers); layersNow.current = layers;                     // a sound may take a moment to arrive: the video may have changed meanwhile
  const clip = selLayer ? layers.doc.clips.find((c) => c.id === selLayer) ?? null : null;
  if (error) return <p className="banner err">{error}</p>;
  if (!fx) return <Spinner />;
  const total = r.timing.duration || 0;
  const own = (g: FxItem): SoundAt[] => (g.sound ? [{ id: g.sound, at: playhead(), dur: g.dur && Math.max(g.dur, 2.2) }] : []);
  const locked = clip && layers.doc.tracks.find((t) => t.id === clip.track)?.locked;
  const add = async (fresh: Omit<LClip, "track">[], sounds: SoundAt[] = []) => {
    const pick = fresh.length - 1;
    let items: MediaItem[] = [];
    if (loud && sounds.length) try { items = await bringSounds(r.project.data!.id, sounds.map((s) => s.id)); onSounds(items); } catch (e: any) { toast(`Added without its sound: ${e.message}`, "err"); }
    const made = stack(layersNow.current.doc, fresh, total);
    if (!made.ids.length) { toast("The video has no length yet. Add a voice or a script first.", "err"); return; }
    const moved = made.doc.clips.find((c) => c.id === made.ids[0])!.start - fresh.find((c) => c.id === made.ids[0])!.start;          // near the end everything starts a little earlier, its sounds too
    layersNow.current.commit(soundsAt(made.doc, sounds.map((s) => ({ ...s, at: s.at + moved })), items, total).doc);
    selectLayer(made.ids[Math.min(pick, made.ids.length - 1)]);
    const put = made.doc.clips.filter((c) => made.ids.includes(c.id));
    show(Math.min(...put.map((c) => c.start)), Math.max(...put.map((c) => c.start + c.dur)));
  };
  const change = (patch: Partial<LClip>) => { if (locked) { toast("That track is locked. Unlock it from its timeline menu first.", "err"); return; } layers.commit(Ops.patchClip(layers.doc, clip!.id, patch)); };

  const pickLook = (l: FxItem) => clip?.type === "text"
    ? change({ look: l.id, style: { color: l.color ?? clip.style!.color, color2: l.color2, bg: null } as any })
    : add([textWith(playhead(), { look: l.id }, fx.looks)]);
  const movable = clip && clip.type !== "audio" && !(clip.type === "graphic" && fx.effects.some((e) => e.id === clip.preset));
  const element = !clip && selEl ? r.plan?.scenes.find((s) => s.id === selEl.scene)?.elements[selEl.index] : null;
  const pickMotion = (m: FxItem) => {
    if (movable) change({ [FIELD[when]]: m.id, ...(when === "entrances" ? { fade_in: 0 } : when === "exit" ? { fade_out: 0 } : {}) });
    else if (element && when === "entrances") r.patchElement(selEl!.scene, selEl!.index, { patch: { entrance: m.id } });
    else return add([textWith(playhead(), { [FIELD[when]]: m.id }, fx.looks)]);
    if (movable) { const end = clip!.start + clip!.dur; if (when === "exit") show(Math.max(clip!.start, end - 1.5), end); else show(clip!.start, Math.min(end, clip!.start + 2.5)); }
  };
  const motionNow = movable ? clip![FIELD[when]] : element && when === "entrances" ? (element as any).entrance : undefined;

  const cut = scene?.transition_effect && fx.transitions.some((t) => t.id === scene.transition_effect) ? scene.transition_effect : undefined;
  const pickCut = async (t: FxItem) => {
    if (!scene) return toast("Select a scene in the timeline first.");
    if (idx === 0) return toast("The first scene has nothing before it. Select a later scene.");
    await r.patchScene(scene.id, { transition_effect: t.id });
    const at = r.timing.scenes.find((x) => x.id === scene.id)?.start;
    if (at != null) show(Math.max(0, at - 0.6), at + 1.4);
  };
  const everywhere = (f: (i: number) => string) => r.patchScenes((s, i) => (i ? { ...s, transition_effect: f(i) } : s));
  const mix = () => { const pool = fx.transitions, from = Math.floor(Math.random() * pool.length); return everywhere((i) => pool[(from + i * 7) % pool.length].id); };

  const hint = part === "looks" ? (clip?.type === "text" ? "Changes the selected text" : "Adds a text at the playhead")
    : part === "motion" ? (movable ? `Moves the selected ${clip!.type === "text" ? "text" : clip!.type === "media" ? "picture" : "graphic"}` : element ? (when === "entrances" ? "Moves the selected element" : "Only a layer can do this: adds a text at the playhead") : "Adds a moving text at the playhead")
    : part === "transitions" ? (!scene ? "Select a scene first" : idx === 0 ? "Select a later scene: the first one has nothing before it" : `The cut into scene ${idx + 1}`)
    : "Added at the playhead";

  return (
    <div className="fx-panel">
      <div className="fx-parts"><Seg<Part> label="Kind of effect" wrap value={part} onChange={setPart} options={PARTS} /></div>
      {part === "motion" && <Seg<When> label="When it moves" value={when} onChange={setWhen} options={[{ value: "entrances", label: "In" }, { value: "loop", label: "All along" }, { value: "exit", label: "Out" }]} />}
      <p className="small muted fx-hint" role="status">{hint}</p>
      {(part === "templates" || part === "graphics" || part === "effects") && <Check2 checked={loud} onChange={keepLoud}>With its sound</Check2>}
      {part === "templates" && <Yours query={query} onPick={(o) => { const at = playhead(); add(ownClips(o, at), o.sounds.map(([id, s, dur]) => ({ id, at: at + s, dur }))); }} />}
      {part === "templates" && <Groups kind="templates" items={ready} query={query} onPick={(t: FxTemplate) => { const at = playhead(); add(templateClips(t, at, fx), (t.sounds ?? []).map(([id, s, dur]) => ({ id, at: at + s, dur }))); }} />}
      {part === "looks" && <Groups kind="looks" items={fx.looks} query={query} current={clip?.look} none={clip?.look ? () => change({ look: undefined }) : undefined} onPick={pickLook} />}
      {part === "motion" && <Groups key={when} kind={when} items={fx[when]} query={query} current={motionNow} none={movable && motionNow ? () => change({ [FIELD[when]]: undefined }) : undefined} onPick={pickMotion} />}
      {part === "transitions" && <>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn sm" disabled={!cut} title="Use the cut of the selected scene for every scene" onClick={() => everywhere(() => cut!)}>Use on every scene</button>
          <button type="button" className="btn sm" onClick={mix}>Mix them</button>
          <button type="button" className="btn sm ghost" onClick={() => everywhere(() => "auto")}>Automatic</button>
        </div>
        <Groups kind="transitions" items={fx.transitions} query={query} current={cut} onPick={pickCut} />
      </>}
      {part === "graphics" && <Groups kind="graphics" items={fx.graphics} query={query} onPick={(g) => add([graphicWith(playhead(), g)], own(g))} />}
      {part === "effects" && <Groups kind="effects" items={fx.effects} query={query} onPick={(g) => add([graphicWith(playhead(), g)], own(g))} />}
    </div>
  );
}
