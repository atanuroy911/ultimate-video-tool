import TimeRangeFields from "./TimeRangeFields";
import VisualControls from "./VisualControls";
import MotionEditor from "./MotionEditor";
import CastEditor from "./CastEditor";
import ActionEditor from "./ActionEditor";
import { ChevronDown, ChevronRight, ChevronUp, Plus, Sparkles, Trash2, X } from "lucide-react";
import { forwardRef, lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { fmtTime } from "../api";
import { Modal, Seg } from "../ui";
import { toast } from "../store";
import type { Catalogue, ComponentSpec, El, Scene, SceneTime, Word } from "../types";
import ComponentLibrary from "./ComponentLibrary";
import { newSceneElement } from "./componentOps";
import SchemaForm from "./SchemaForm";
import { applyGesture, type Start } from "./gestures.ts";
import { repositionMotion } from "./motionMath";
import type { GestureEvent } from "./TransformHandles";
import ShowAs from "./ShowAs";
import StoryEditor from "./story/StoryEditor";
import JsonField from "./JsonField";
import type { Review } from "./useReview";
import "./editor-cleanup.css";

function summary(e: El): string {
  const v = e.text ?? e.value ?? e.label ?? e.name ?? (e.items ? e.items.join(", ") : "") ?? "";
  return String(v).slice(0, 28);
}

type InspectorTab = "elements" | "characters" | "scene" | "assistant";

export interface InspectorHandle { add: (spec: ComponentSpec) => number | null }
// HyperFrames' Design panel (PLAN-ONE-EDITOR E1): in the same chunk as its canvas layer, fetched when first opened
const HfDesign = lazy(() => import("./HfDesign"));

export default forwardRef<InspectorHandle, {
  r: Review;
  scene: Scene;
  index: number;
  time: SceneTime | undefined;
  words: Word[]; // words belonging to this scene
  playheadWord: string | null;
  cat: Catalogue | null;
  icons: Record<string, string>;
  focusAction?: number|null;
  focusEl?: number | null;
  seek?: (t:number)=>void;
}>(function Inspector(props, ref) {
  const { r, scene, index, cat } = props;
  const [els, setEls] = useState<El[]>(scene.elements);
  const [failed, setFailed] = useState(false);            // the last save was refused (its message is shown); a slow refresh is not a failure
  const [open, setOpen] = useState<Set<number>>(new Set([0]));
  const [tab, setTab] = useState<InspectorTab>("elements");
  const [elementTab, setElementTab] = useState<"content"|"design"|"position"|"timing"|"motion">("content");
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState("");
  const [alts, setAlts] = useState<1 | 2 | 3>(1);
  const dirty = useRef(false);
  const cards = useRef<Record<number, HTMLDivElement | null>>({});
  const timer = useRef<number>(0);
  const pendingSave = useRef<(() => void) | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const revision = useRef(0);

  // adopt server changes unless the user is mid-edit
  useEffect(() => {
    if (!dirty.current) setEls(scene.elements);
  }, [scene]);
  useEffect(() => () => { window.clearTimeout(timer.current); pendingSave.current?.(); }, []);
  useEffect(() => {
    const flush = () => { window.clearTimeout(timer.current); pendingSave.current?.(); };
    window.addEventListener("vt-flush-elements", flush);
    return () => window.removeEventListener("vt-flush-elements", flush);
  }, []);
  // an element picked on the canvas or the timeline opens its card
  useEffect(() => {
    if (props.focusEl == null) return;
    setTab("elements");
    setOpen(new Set([props.focusEl]));
    setTimeout(() => cards.current[props.focusEl!]?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
  }, [props.focusEl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(()=>{if(props.focusAction!=null) setTab("characters");},[props.focusAction]);
  const differs = useMemo(() => JSON.stringify(els) !== JSON.stringify(scene.elements), [els, scene.elements]);

  const commit = (next: El[], immediate = false, fast?: number) => {
    next=next.map(e=>({...e,edited:true}));
    window.dispatchEvent(new CustomEvent("vt-preview-elements", {detail:{scene:scene.id,elements:next,fast}}));      // fast: only this element moved (a hand is dragging it), so the picture need not be built again
    setEls(next);
    dirty.current = true;
    window.clearTimeout(timer.current);
    const version = ++revision.current;
    const flush = () => {
      pendingSave.current = null;
      saveQueue.current = saveQueue.current.then(async () => {
        const res: any = await r.patchScene(scene.id, { elements: next });
        if (revision.current !== version) return;                 // a newer edit is on its way; it decides
        dirty.current = false;
        setFailed(!res);
        const saved = res?.plan?.scenes?.find((s: any) => s.id === scene.id)?.elements;
        if (saved) setEls(saved);                                  // what the server keeps, even if the scene refresh came in mid-edit
      });
    };
    pendingSave.current = flush;
    if (immediate) flush();
    else if (fast === undefined) timer.current = window.setTimeout(flush, 500);     // pointer-up saves the draft, even when the hand pauses during a drag
  };

  // the handles on the picture (Preview): a hand moves, sizes, turns or pins the selected element; the elements saved here are what the page draws
  const live = useRef({ els, commit, time: props.time, scene, r });
  live.current = { els, commit, time: props.time, scene, r };
  const hand = useRef<null | { index: number; start: Start }>(null);
  const latestMove = useRef<GestureEvent | null>(null), frameAsked = useRef(0);
  useEffect(() => {
    const clearMove = () => {
      if (frameAsked.current) cancelAnimationFrame(frameAsked.current);
      frameAsked.current = 0;
      latestMove.current = null;
    };
    const on = (ev: Event) => {
      const d = (ev as CustomEvent<GestureEvent>).detail, now = live.current;
      if (d.scene !== now.scene.id) return;
      if (d.phase === "start") {
        clearMove();
        const el = now.els[d.index];
        hand.current = el ? { index: d.index, start: { el, center: d.center, frame: d.frame, size: d.size, quad: d.quad, fit: d.fit } } : null;
        return;
      }
      const h = hand.current;
      if (!h || !d.gesture || h.index !== d.index) return;
      const apply = (ev: GestureEvent) => {                                         // one change of the element, from where the hand began
        const cur = live.current, st = hand.current;
        if (!st || st.index !== ev.index || ev.scene !== cur.scene.id || !ev.gesture) return;
        const span = cur.r.sc.data?.elements?.[`${cur.scene.id}:${ev.index}`];
        const patch = applyGesture(st.start, ev.gesture);
        const el = { ...st.start.el, start: st.start.el.start ?? span?.start ?? cur.time?.start ?? 0, end: st.start.el.end ?? span?.end ?? cur.time?.end ?? cur.r.timing.duration, ...repositionMotion(st.start.el, patch, 0.45) };
        cur.commit(cur.els.map((x, j) => (j === ev.index ? el : x)), ev.phase === "end", ev.phase === "end" ? undefined : ev.index);
      };
      if (d.phase === "end") {                                                       // let go: the last change, saved, and the picture built once more from the saved plan
        clearMove();
        apply(d);
        hand.current = null;
        return;
      }
      latestMove.current = d;                                                        // a hand moves faster than the screen draws: only the latest position of each frame counts
      if (!frameAsked.current) frameAsked.current = requestAnimationFrame(() => { frameAsked.current = 0; if (latestMove.current) apply(latestMove.current); });
    };
    window.addEventListener("vt-element-gesture", on);
    return () => {
      window.removeEventListener("vt-element-gesture", on);
      clearMove();
      hand.current = null;
    };
  }, []);

  const specs = new Map((cat?.elements ?? []).map((c) => [c.type, c]));
  const wordLite = props.words.map((w) => ({ id: w.id, text: w.text, start: w.start }));
  const firstWord = props.words[0]?.id ?? "";
  const hlWords = scene.caption.highlight_words.map((id) => props.words.find((w) => w.id === id)).filter(Boolean) as Word[];

  const addElement = (spec: ComponentSpec): number | null => {
    const at = props.playheadWord && props.words.some((w) => w.id === props.playheadWord) ? props.playheadWord : firstWord;
    try {
      const el = newSceneElement(spec, at, r.project.data?.media ?? []);
      commit([...els, el], true);
      setTab("elements");
      setOpen(new Set([els.length]));
      return els.length;
    } catch (e: any) { toast(e.message, "err"); return null; }
  };
  useImperativeHandle(ref, () => ({add: addElement}));

  return (
    <div className="inspector">
      <div className="row">
        <div className="col grow" style={{ gap: 2 }}>
          <h2>Scene {index + 1}</h2>
          <span className="small muted">
            {props.time ? `${fmtTime(props.time.start)}–${fmtTime(props.time.end)} · ${(props.time.end - props.time.start).toFixed(1)}s` : ""}
          </span>
        </div>
        <span className={`chip ${r.plan?.planner === "claude" || r.plan?.planner === "assistant" ? "accent" : ""}`}>{r.plan?.planner === "claude" ? "planned by Claude" : r.plan?.planner === "assistant" ? "planned by Codex" : r.plan?.planner === "manual" ? "edited" : "auto draft"}</span>
      </div>

      <Seg<InspectorTab> value={tab} onChange={setTab} label="Scene controls" options={[{ value: "elements", label: `On screen (${els.length})` }, ...(scene.stick ? [{ value: "characters" as const, label: `Characters ${(scene.stick.cast ?? []).length}` }] : []), { value: "scene", label: "Scene" }, { value: "assistant", label: "Ask AI" }]} />

      {tab === "elements" && (
        <>
        <div className="col" style={{ gap: 8 }}>
          <div className="row">
            <h3 className="grow">Elements ({els.length})</h3>
            <button
              className="btn sm"
              disabled={!cat}
              onClick={() => setMenu(true)}
            >
              <Plus size={14} /> Add
            </button>
          </div>
          {els.length === 0 && <div className="small muted">No visuals in this scene. The captions carry it. Add an element or ask your assistant below.</div>}
          {failed && differs && !dirty.current && (
            <div className="banner warn small">
              These changes were not saved (see the message above).
              <button className="btn sm" onClick={() => { setFailed(false); setEls(scene.elements); }}>
                Revert
              </button>
            </div>
          )}
          {els.map((e, i) => {
            const spec = specs.get(e.type);
            const isOpen = open.has(i);
            return (
              <div key={i} className={`el-card ${props.focusEl === i ? "picked" : ""}`} ref={(n) => { cards.current[i] = n; }}>
                <div
                  className="el-head"
                  onClick={() =>
                    setOpen((o) => {
                      const n = new Set(o);
                      n.has(i) ? n.delete(i) : (n.clear(), n.add(i));
                      return n;
                    })
                  }
                >
                  {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  <strong>{spec?.name || e.type.replace(/_/g, " ")}</strong>
                  <span className="muted small bn grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {summary(e)}
                  </span>
                  <button className="btn ghost icon sm" disabled={i === 0} aria-label="Move up" onClick={(ev) => { ev.stopPropagation(); const n = [...els]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; commit(n, true); }}>
                    <ChevronUp size={14} />
                  </button>
                  <button className="btn ghost icon sm" disabled={i === els.length - 1} aria-label="Move down" onClick={(ev) => { ev.stopPropagation(); const n = [...els]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; commit(n, true); }}>
                    <ChevronDown size={14} />
                  </button>
                  <button className="btn ghost icon sm" aria-label="Delete element" onClick={(ev) => { ev.stopPropagation(); commit(els.filter((_, j) => j !== i), true); }}>
                    <Trash2 size={14} />
                  </button>
                </div>
                {isOpen && e.type === "story" && (
                  <div className="el-body">
                    <StoryEditor value={e} onChange={(v, now) => commit(els.map((x, j) => (j === i ? v : x)), now)} cast={(r.plan as any)?.story_cast ?? {}}
                      projectId={r.id} onCastSaved={() => r.reloadAll()} aspect={r.aspect} language={(r.project.data as any)?.language ?? "en"}
                      start={props.time?.start ?? 0} end={props.time?.end ?? r.timing.duration} seek={props.seek} media={r.project.data?.media ?? []} />
                  </div>
                )}
                {isOpen && spec && e.type !== "story" && (
                  <div className="el-body">
                    <Seg value={elementTab} onChange={setElementTab} label="Element controls" options={[{value:'content',label:'Content'},{value:'design',label:'Design'},{value:'position',label:'Position'},{value:'motion',label:'Motion'},{value:'timing',label:'Timing'}]}/>
                    {elementTab==="design"&&<Suspense fallback={<div className="small muted">Opening…</div>}><HfDesign scene={scene.id} index={i} el={e} fields={spec?.fields ?? {}} onChange={v=>commit(els.map((x,j)=>j===i?v:x))} onAsk={()=>setTab("assistant")} seek={props.seek}/></Suspense>}
                    {elementTab==="motion"&&<MotionEditor value={e} seek={props.seek} start={e.start??r.sc.data?.elements?.[`${scene.id}:${i}`]?.start??props.time?.start??0} end={e.end??r.sc.data?.elements?.[`${scene.id}:${i}`]?.end??props.time?.end??r.timing.duration} onChange={keyframes=>commit(els.map((x,j)=>j===i?{...x,keyframes}:x))}/>}
                    {elementTab==="motion"&&<label className="field"><span>Entrance</span><select value={e.entrance??'auto'} onChange={ev=>commit(els.map((x,j)=>j===i?{...x,entrance:ev.target.value}:x))}><option value="auto">Automatic</option><option value="none">Already in place</option>{cat?.motion?.entrances.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
                    {(elementTab==="position"||elementTab==="timing")&&<VisualControls section={elementTab} at={{scene:scene.id,index:i}} value={e} start={r.sc.data?.elements?.[`${scene.id}:${i}`]?.start ?? props.time?.start ?? 0} end={r.sc.data?.elements?.[`${scene.id}:${i}`]?.end ?? props.time?.end ?? r.timing.duration} total={r.timing.duration} onChange={v=>commit(els.map((x,j)=>j===i?v:x))}/>}
                    {(elementTab==="content"||elementTab==="timing")&&<SchemaForm section={elementTab} media={r.project.data?.media??[]} spec={spec} value={e} words={wordLite} icons={props.icons} playheadWord={props.playheadWord} onChange={(v) => commit(els.map((x, j) => (j === i ? v : x)))} />}
                    {e.type === "cartoon" && <details className="scene-json" open={!!e.extras?.length}>
                      <summary>Story-engine extras ({e.extras?.length ?? 0}): numbers, icons, a beating heart… at their words</summary>
                      <StoryEditor extrasOnly value={{ ...e, bg: { type: "plain", color: "transparent" }, items: e.extras ?? [] } as any}
                        onChange={(v: any, now) => commit(els.map((x, j) => (j === i ? { ...x, extras: v.items } : x)), now)} cast={{}} projectId={r.id}
                        onCastSaved={() => r.reloadAll()} aspect={r.aspect} language={(r.project.data as any)?.language ?? "en"}
                        start={props.time?.start ?? 0} end={props.time?.end ?? r.timing.duration} seek={props.seek} media={r.project.data?.media ?? []} />
                    </details>}
                    <button className="btn sm" onClick={()=>{commit([...els.slice(0,i+1),{...structuredClone(e),id:undefined},...els.slice(i+1)],true);setOpen(new Set([i+1]));}}>Duplicate visual</button>
                    <details className="editor-advanced">
                      <summary>Advanced</summary>
                      <JsonField title="Everything about this visual (checked when saved)" rows={14} value={e} set={(v)=>{if(v&&typeof v==="object"&&v.type)commit(els.map((x,j)=>j===i?v:x));}}/>
                    </details>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        </>
      )}
      {tab === "assistant" && (
        <div className="col card card-pad" style={{ gap: 8 }}>
          <div className="row">
            <Sparkles size={15} color="var(--accent)" />
            <strong>Redesign this scene</strong>
          </div>
          <textarea rows={2} value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Optional hint, e.g. “make it a comparison” or “use the coin icons”" />
          <div className="row">
            <span className="small muted">Options to choose from</span>
            <Seg value={String(alts) as any} onChange={(v) => setAlts(+v as 1 | 2 | 3)} options={[{ value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" }]} />
          </div>
          <button className="btn primary" onClick={() => r.askClaude("scene", scene.id, hint, alts)}>
            <Sparkles size={14} /> Send request
          </button>
          <span className="small muted">Codex or Claude Code picks it up through the connector. Say “plan my pending videos” there.</span>
        </div>
      )}

      {tab === "characters" && scene.stick && (
        <div className="col" style={{ gap: 14 }} aria-label="Stick figures">
          <CastEditor cast={scene.stick.cast ?? []} onChange={r.patchCast} />
          <ActionEditor focusIndex={props.focusAction}
            sceneId={scene.id}
            cast={scene.stick.cast ?? []}
            actions={scene.stick.actions ?? []}
            words={props.words}
            playheadWord={props.playheadWord}
            r={r}
          />
        </div>
      )}

      {tab === "scene" && (
        <>
      {props.time && <div className="col" style={{gap:8}}><TimeRangeFields label="Scene" start={props.time.start} end={props.time.end} total={r.timing.duration} fixedStart={index===0} fixedEnd={index===r.plan!.scenes.length-1} onChange={range=>{
        if(range.start!==props.time!.start && index>0) r.moveEdge(r.plan!.scenes[index-1].id,range.start);
        if(range.end!==props.time!.end && index<r.plan!.scenes.length-1) r.moveEdge(scene.id,range.end);
      }}/><button className="btn sm" onClick={()=>r.splitAt(scene.id, (props.time!.start+props.time!.end)/2)}>Split this scene in half</button></div>}

        <ShowAs r={r} id={r.project.data?.id ?? ""} scene={scene} media={r.project.data?.media ?? []} />
        <details className="scene-json editor-advanced">
          <summary>Advanced · scene JSON</summary>
          <JsonField title="Layout, transitions, camera, backdrop, captions, sounds and more (beats and timing move with the timeline)" rows={12}
            value={Object.fromEntries(Object.entries(scene).filter(([k]) => !["id", "beats", "start", "elements"].includes(k)))}
            set={(v) => { if (v && typeof v === "object") { const { id: _i, beats: _b, start: _s, elements: _e, ...rest } = v as any; r.patchScene(scene.id, rest); } }} />
        </details>

        <div className="col" style={{ gap: 6 }}>
          <h3>Layout</h3>
          <Seg value={scene.layout} onChange={(v) => r.patchScene(scene.id, { layout: v })} options={[{ value: "stack", label: "Stack" }, { value: "split", label: "Split" }, { value: "hero", label: "Hero" }, { value: "grid", label: "Grid" }, { value: "side", label: "Side" }, { value: "lower", label: "Lower" }, { value: "upper", label: "Upper" }]} label="Layout" wrap />
          <span className="small muted">{cat?.layouts[scene.layout]}</span>
        </div>

        <label className="field">
          <span>Transition into this scene</span>
          <select value={scene.transition_in} onChange={(e) => r.patchScene(scene.id, { transition_in: e.target.value })}>
            {(cat?.transitions ?? [scene.transition_in]).map((t) => (
              <option key={t} value={t}>
                {t.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {([['transition_effect','Transition style','transitions'],['camera_move','Camera movement','cameras']] as const).map(([key,label,group])=><label className="field" key={key}><span>{label}</span><select value={scene[key]??'auto'} onChange={e=>r.patchScene(scene.id,{[key]:e.target.value})}><option value="auto">Automatic</option><option value="none">None</option>{cat?.motion?.[group].map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>)}

        <div className="col" style={{ gap: 6 }}>
          <label className="field">
            <span>Caption height · {scene.caption.y == null ? "Usual place" : `${Math.round(scene.caption.y * 100)}% down`}</span>
            <div className="row">
              <input className="grow" type="range" min={10} max={82} step={1} aria-label="Caption height for this scene" value={Math.round((scene.caption.y ?? 0.78) * 100)} onChange={(e) => r.patchScene(scene.id, { caption: { ...scene.caption, y: Number(e.target.value) / 100 } })} />
              {scene.caption.y != null && <button type="button" className="btn sm" onClick={() => { const { y: _, ...rest } = scene.caption; r.patchScene(scene.id, { caption: rest }); }}>Reset</button>}
            </div>
          </label>
          <h3>Caption highlight</h3>
          <div className="row wrap">
            {hlWords.map((w) => (
              <span key={w.id} className="chip accent bn">
                {w.text}
                <button className="btn ghost icon sm" style={{ width: 18, height: 18 }} aria-label={`Remove highlight ${w.text}`} onClick={() => r.patchScene(scene.id, { caption: { ...scene.caption, highlight_words: scene.caption.highlight_words.filter((x) => x !== w.id) } })}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {hlWords.length === 0 && <span className="small muted">None</span>}
            <button
              className="btn sm"
              disabled={!props.playheadWord || !props.words.some((w) => w.id === props.playheadWord) || scene.caption.highlight_words.includes(props.playheadWord!)}
              onClick={() => r.patchScene(scene.id, { caption: { ...scene.caption, highlight_words: [...scene.caption.highlight_words, props.playheadWord].slice(-3) } })}
            >
              + Word at playhead
            </button>
          </div>
        </div>

        </>
      )}

      {menu && (
        <Modal wide title={`Add a visual to scene ${index + 1}`} onClose={() => setMenu(false)}>
          <ComponentLibrary catalogue={cat}  onAdd={spec => { if(addElement(spec) !== null) setMenu(false); }}/>
        </Modal>
      )}
    </div>
  );
});
