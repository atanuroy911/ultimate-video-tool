/** Round colour wells: a style's colours, each changed with one click (Themes page and the editor's Video panel). */
const hex = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : "#888888");

/** Named wells: [key, label, value]. */
export function Wells({ items, onChange }: { items: [string, string, string | undefined][]; onChange: (key: string, value: string) => void }) {
  return (
    <div className="swatch-wells named">
      {items.map(([k, label, v]) => (
        <label key={k} className="well-named">
          <span className="well" style={{ background: v }}>
            <input type="color" value={hex(v)} aria-label={`${label} colour`} onChange={(e) => onChange(k, e.target.value.toUpperCase())} />
          </span>
          <span className="small muted">{label}</span>
        </label>
      ))}
    </div>
  );
}

/** A list of unnamed colours (a style's own details, or the inks its pictures print in). */
export function Swatches({ label, hint, list, onChange }: { label: string; hint: string; list: string[]; onChange: (l: string[]) => void }) {
  return (
    <div className="col swatch-set" style={{ gap: 6 }}>
      <span className="small muted" style={{ fontWeight: 600 }}>{label}</span>
      <div className="swatch-wells">
        {list.map((c, i) => (
          <label key={i} className="well" style={{ background: c }} title={c}>
            <input type="color" value={hex(c)} aria-label={`${label}, colour ${i + 1}`}
              onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} />
          </label>
        ))}
      </div>
      <span className="small muted">{hint}</span>
    </div>
  );
}
