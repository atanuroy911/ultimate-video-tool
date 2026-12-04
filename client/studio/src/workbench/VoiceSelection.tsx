// The Inspector for a stretch of the voice (W8.6): its exact start and end, remove it, or lift it out as a sound clip of its own.
import { useState } from "react";
import { post } from "../api";
import { toast } from "../store";
import * as LOps from "../review/layerOps";
import type { useLayers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import type { MediaItem } from "../types";
import { useSelection } from "./selection";

export default function VoiceSelection({ r, layers, dur, seek, onSoundsChanged, onLayer }: {
  r: Review; layers: ReturnType<typeof useLayers>; dur: number; seek: (t: number) => void; onSoundsChanged: () => Promise<unknown> | void; onLayer: (clip: string) => void;
}) {
  const { sel, setSel } = useSelection();
  const [extracting, setExtracting] = useState(false);
  if (!sel) return null;
  return (
    <div className="ed-selection-card">
              <h2>Voice selection</h2><p className="small muted">Removing this range shortens the video. Muting keeps its length.</p>
              <div className="ed-time-fields">
                {(["o0", "o1"] as const).map(edge => <label key={edge}>{edge === "o0" ? "Start" : "End"} (seconds)<input
                  key={`${sel.o0}-${sel.o1}-${edge}`} aria-label={`Voice selection ${edge === "o0" ? "start" : "end"}`} type="number"
                  min={edge === "o0" ? 0 : sel.o0 + 0.03} max={edge === "o0" ? sel.o1 - 0.03 : dur} step={0.001} defaultValue={sel[edge].toFixed(3)}
                  onKeyDown={e => { if(e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => {
                    const n = Number(e.currentTarget.value);
                    const value = e.currentTarget.value.trim() && Number.isFinite(n)
                      ? edge === "o0" ? Math.max(0,Math.min(n,sel.o1 - 0.03)) : Math.min(dur,Math.max(n,sel.o0 + 0.03)) : sel[edge];
                    e.currentTarget.value = value.toFixed(3); setSel({...sel,[edge]:value});
                  }} /></label>)}
              </div><strong>{(sel.o1-sel.o0).toFixed(3)} seconds selected</strong>
              <button className="btn" onClick={() => seek(sel.o0)}>Preview from start</button>
              <button className="btn danger" disabled={r.audioSaving} onClick={async () => { const result = await r.audioEdit("cut",{start:sel.o0,end:sel.o1}); if(result) { seek(Math.min(sel.o0,result.duration)); setSel(null); } }}>Remove selected time</button>
              <button className="btn" disabled={extracting || r.audioSaving || layers.saving} onClick={async()=>{
                if(!sel) return; setExtracting(true);
                try {
                  const m=await post<MediaItem>(`/api/projects/${r.project.data?.id}/audio/extract`,{start:sel.o0,end:sel.o1});
                  await onSoundsChanged();
                  const {clip,kind}=LOps.newFromMedia(m,sel.o0);
                  const made=LOps.place(layers.doc,{...clip,dur:sel.o1-sel.o0} as any,kind,dur);
                  if(!await layers.saveNow(made.doc)) return;
                  const muted=await r.audioEdit("mute",{start:sel.o0,end:sel.o1,on:true});
                  if(!muted) {await layers.undo();toast("Could not separate the original audio; the added clip was rolled back.","err");return;}
                  onLayer(made.clip.id);
                } catch(e:any) {toast(e.message,"err");} finally {setExtracting(false);}
              }}>{extracting?"Separating audio…":"Make a separate sound clip"}</button>
              <p className="small muted">Separate it to move, trim, duplicate, change volume or add fades independently. This lifts the whole selected recording, including any speech mixed with the sound.</p>
              <button className="btn ghost" onClick={() => setSel(null)}>Clear selection</button>
            </div>
  );
}
