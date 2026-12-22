import { Check, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useFetch } from "../hooks";
import type { VideoStyle } from "../types";
import { Spinner } from "../ui";
import { STYLE_DEFINITIONS } from "../pages/StyleThumbnails";

/** One tile of the gallery, as GET /api/styles gives it (server/vt/styles.py). */
export interface StyleTile {
  id: string; name: string; group: string; summary: string; uses: string[]; how: string;
  kind: VideoStyle | null; theme: string | null; colours: string[]; needs: string[]; formats: string[]; ready: boolean;
  poster: string | null; loop: string | null;
}
export interface StylePick { kind: VideoStyle; theme: string }

const AUTO: StyleTile = {
  id: "auto", name: "Let the director choose", group: "", summary: "The director reads the words and picks the style that serves them.", uses: ["Any video"],
  how: "You see which style was chosen, and why, in the editor.", kind: "auto", theme: null, colours: [], needs: [], formats: ["9:16", "16:9", "1:1"], ready: true, poster: null, loop: null,
};
const NEEDS: Record<string, string> = {
  "pictures engine": "Needs the picture maker (Settings, Engines)", footage: "Needs your own video or pictures", "screen recording": "Needs a screen recording", screenshots: "Needs your screenshots", song: "Needs your song",
};
const drawing = (id: string) => STYLE_DEFINITIONS.find((d) => d.value === id)?.thumbnail;
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function useStyleTiles() {
  const r = useFetch<{ groups: string[]; styles: StyleTile[] }>("/api/styles");
  const tiles = useMemo(() => [AUTO, ...(r.data?.styles ?? []).filter((s) => s.ready && s.kind)], [r.data]);
  return { ...r, tiles, groups: r.data?.groups ?? [] };
}

/** The tile a video's kind and look belong to: a film style is known by its look, the others by their kind. */
export const tileFor = (tiles: StyleTile[], pick: StylePick) =>
  tiles.find((s) => s.theme && s.theme === pick.theme) ?? tiles.find((s) => !s.theme && s.kind === pick.kind) ?? AUTO;

function Picture({ s, playing }: { s: StyleTile; playing: boolean }) {
  if (playing && s.loop) return <video src={s.loop} poster={s.poster ?? undefined} autoPlay muted loop playsInline aria-hidden />;
  if (s.poster) return <img src={s.poster} alt="" loading="lazy" draggable={false} />;
  return <>{drawing(s.id) ?? <span className="style-swatch">{s.colours.map((c, i) => <i key={i} style={{ background: c }} />)}</span>}</>;
}

/** The style gallery, for a new video and for directing an existing one again. Choosing a style sets its kind and, when it has one, its look. */
export default function StyleChoices({ value, theme, onChange }: { value: VideoStyle; theme: string; onChange: (pick: StylePick) => void }) {
  const { tiles, groups, error, loading, refetch } = useStyleTiles();
  const [group, setGroup] = useState(""), [find, setFind] = useState(""), [over, setOver] = useState("");
  const selected = tileFor(tiles, { kind: value, theme });
  const used = groups.filter((g) => tiles.some((s) => s.group === g));
  const words = find.trim().toLowerCase();
  const shown = tiles.filter((s) => (!group || s.group === group) && (!words || [s.name, s.summary, ...s.uses].join(" ").toLowerCase().includes(words)));
  const pick = (s: StyleTile) => onChange({ kind: s.kind ?? "auto", theme: s.theme ?? (s.id === "auto" || theme.startsWith("style-") ? "auto" : theme) });

  return <div className="style-gallery">
    <div className="style-bar">
      <div className="style-chips" role="group" aria-label="Kinds of style">
        {["", ...used].map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{g || "All"}</button>)}
      </div>
      <label className="style-find"><Search size={14} aria-hidden /><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search styles" /></label>
    </div>
    {loading && <Spinner />}
    {error && <div className="banner err" role="alert">The styles could not be loaded. <button type="button" className="btn sm" onClick={() => refetch()}>Try again</button></div>}
    <div className="style-cards-grid" role="radiogroup" aria-label="Style">
      {shown.map((s) => {
        const on = s.id === selected.id;
        return <button key={s.id} type="button" role="radio" aria-checked={on} aria-describedby={on ? "style-about" : undefined} className={`style-card ${on ? "sel" : ""}`} onClick={() => pick(s)}
            onMouseEnter={() => setOver(s.id)} onMouseLeave={() => setOver("")} onFocus={() => setOver(s.id)} onBlur={() => setOver("")}>
            <span className="style-card-thumb"><Picture s={s} playing={over === s.id && !still()} />{on && <Check size={15} className="style-card-check" />}</span>
            <strong>{s.name}</strong>
            <span className="style-card-about">{s.uses.slice(0, 2).join(", ")}</span>
          </button>;
      })}
    </div>
    {!loading && !shown.length && <p className="small muted">No style matches. <button type="button" className="btn sm ghost" onClick={() => { setFind(""); setGroup(""); }}>Show all</button></p>}
    <div className="style-about" id="style-about" aria-live="polite">
      <strong>{selected.name}</strong> <span>{selected.summary} {selected.how}</span>
      {selected.needs.map((n) => <span key={n} className="chip">{NEEDS[n] ?? n}</span>)}
    </div>
  </div>;
}
