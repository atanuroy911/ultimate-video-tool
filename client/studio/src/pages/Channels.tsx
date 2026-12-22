/** Channels (PLAN-CREATOR-KIT CK1): who a video is for. Each channel keeps its look (a brand kit the app turns into its own Look), its series,
 *  where its videos are posted, what it never touches, and the motion pieces and thumbnails drawn in its colours. */
import { Image as ImageIcon, Images, Plus, Save, Sparkles, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { del, get, patch, post, put, upload } from "../api";
import { Group, Row } from "../ds";
import { useFetch, useThemes } from "../hooks";
import { toast } from "../store";
import type { Channel, ChannelSeries, MediaItem } from "../types";
import { Modal, Seg, Spinner } from "../ui";
import { Wells } from "../components/ColourWells";
import "./channels.css";

const PIECES: [string, string][] = [["sting", "Channel sting"], ["lower", "Name title"], ["chapter", "Chapter card"], ["episode", "Episode card"], ["end", "End screen"]];
const BRAND_COLOURS: [string, string][] = [["bg", "Background"], ["ink", "Text"], ["accent", "Accent"], ["accent2", "Second accent"]];
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "channel";

export default function Channels() {
  const list = useFetch<Channel[]>("/api/channels");
  const [openId, setOpenId] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const channels = list.data || [];
  useEffect(() => { if (!openId && channels.length) setOpenId(channels[0].id); }, [channels.length]);
  const open = channels.find((c) => c.id === openId);
  return (
    <div className="page-inner channels-page">
      <header className="workflow-header"><div><h1>Channels</h1><p>Who your videos are for. Their look, series and posting follow every video you make for them.</p></div>
        <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> New channel</button></header>
      {list.loading && !list.data ? <Spinner /> : (
        <div className="channels-layout">
          <nav className="channel-list" aria-label="Channels">
            {channels.map((c) => (
              <button key={c.id} className={`channel-pick ${c.id === openId ? "on" : ""}`} aria-pressed={c.id === openId} onClick={() => setOpenId(c.id)}>
                <span className="channel-mark" style={{ background: c.brand.colours.bg || "var(--primary)", color: c.brand.colours.accent || "var(--on-primary)" }}>
                  {c.logo_url ? <img src={c.logo_url} alt="" /> : (c.brand.mark || c.name.slice(0, 2)).toUpperCase()}
                </span>
                <span className="col"><strong>{c.name}</strong><small className="muted">{c.language === "bn" ? "Bangla" : c.language === "en" ? "English" : "Any language"} · {c.series.length ? `${c.series.length} series` : "no series"}</small></span>
              </button>
            ))}
            {!channels.length && <p className="small muted">No channels yet. Add one to keep its look and posting in one place.</p>}
          </nav>
          {open ? <ChannelEditor key={open.id} channel={open} onSaved={() => list.refetch()} onDeleted={() => { setOpenId(""); list.refetch(); }} /> : <div />}
        </div>
      )}
      {adding && <NewChannel taken={channels.map((c) => c.id)} onClose={() => setAdding(false)} onMade={(id) => { setAdding(false); list.refetch(); setOpenId(id); }} />}
    </div>
  );
}

function NewChannel({ taken, onClose, onMade }: { taken: string[]; onClose: () => void; onMade: (id: string) => void }) {
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<"bn" | "en">("bn");
  const [busy, setBusy] = useState(false);
  const make = async () => {
    let id = slug(name), n = 2;
    while (taken.includes(id)) id = `${slug(name)}-${n++}`;
    setBusy(true);
    try {
      await put(`/api/channels/${id}`, { name: name.trim(), language, brand: { base: "paper" } });
      onMade(id);
    } catch (e: any) { toast(e.message, "err"); } finally { setBusy(false); }
  };
  return (
    <Modal title="New channel" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim() || busy} onClick={make}>Add channel</button></>}>
      <div className="col" style={{ gap: 12 }}>
        <label className="field">Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your channel's name" /></label>
        <Seg value={language} onChange={setLanguage} label="Language" options={[{ value: "bn", label: "Bangla" }, { value: "en", label: "English" }]} />
      </div>
    </Modal>
  );
}

function ChannelEditor({ channel, onSaved, onDeleted }: { channel: Channel; onSaved: () => void; onDeleted: () => void }) {
  const [c, setC] = useState<Channel>(channel);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photosOf, setPhotosOf] = useState("");                                   // the series whose photos are open
  const { data: themes } = useThemes();
  const groups = useFetch<{ id: string; name: string }[]>("/api/social/groups");
  const theme = (themes || []).find((t) => t.name === channel.themes[""]);
  const edit = (f: (x: Channel) => Channel) => { setC(f); setDirty(true); };
  const setBrand = (k: keyof Channel["brand"], v: any) => edit((x) => ({ ...x, brand: { ...x.brand, [k]: v } }));
  const setSeries = (i: number, patch: Partial<ChannelSeries>) => edit((x) => ({ ...x, series: x.series.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const bases = useMemo(() => (themes || []).filter((t) => !t.name.startsWith("channel-") && !t.name.startsWith("auto")), [themes]);

  const save = async () => {
    setSaving(true);
    try {
      const { themes: _t, files: _f, logo_url: _l, face_url: _fu, ...body } = c;
      const saved = await put<Channel>(`/api/channels/${c.id}`, body);
      setC(saved); setDirty(false); onSaved();
      toast("Channel saved. Its look is updated for new videos.", "ok");
    } catch (e: any) { toast(e.message, "err", 6000); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!confirm(`Delete ${c.name}? Its look, pieces and thumbnails go too. Videos already made keep their look.`)) return;
    await del(`/api/channels/${c.id}`); onDeleted();
  };
  const sendFile = async (kind: "logo" | "face", file?: File) => {
    if (!file) return;
    const form = new FormData(); form.append("kind", kind); form.append("file", file);
    try { const v = await upload<Channel>(`/api/channels/${c.id}/files`, form); setC((x) => ({ ...x, logo_url: v.logo_url, face_url: v.face_url, brand: { ...x.brand, logo: v.brand.logo } })); onSaved(); }
    catch (e: any) { toast(e.message, "err"); }
  };

  return (
    <section className="channel-editor col" aria-label={c.name}>
      <div className="row channel-head">
        <input className="channel-name grow" value={c.name} aria-label="Channel name" onChange={(e) => edit((x) => ({ ...x, name: e.target.value }))} />
        <button className="btn ghost icon" aria-label="Delete channel" onClick={remove}><Trash2 size={16} /></button>
        <button className="btn primary" disabled={!dirty || saving || !c.name.trim()} onClick={save}>{saving ? <Spinner /> : <Save size={15} />} Save</button>
      </div>

      <Group title="Look" note="The channel's own Look is rebuilt from these colours whenever you save. A series with its own accent gets its own Look.">
        <Row label="Starts from">
          <select value={c.brand.base} aria-label="Starts from" onChange={(e) => setBrand("base", e.target.value)}>
            {bases.map((t) => <option key={t.name} value={t.name}>{t.label || t.name}</option>)}
          </select>
        </Row>
        <Row label="Colours" stack>
          <Wells items={[...BRAND_COLOURS.map(([k, l]) => [k, l, c.brand.colours[k] || (theme?.color as any)?.[k]] as [string, string, string | undefined]),
            ["signal", "Calls to action", c.brand.signal]]}
            onChange={(k, v) => (k === "signal" ? setBrand("signal", v) : setBrand("colours", { ...c.brand.colours, [k]: v }))} />
        </Row>
        <Row label="Logo"><FilePick url={c.logo_url} label="Choose logo" onPick={(f) => sendFile("logo", f)} /></Row>
        {!c.logo_url && <Row label="Letters instead of a logo"><input className="mark-input" value={c.brand.mark} maxLength={3} aria-label="Letters instead of a logo" onChange={(e) => setBrand("mark", e.target.value)} /></Row>}
        <Row label="Face for thumbnails"><FilePick url={c.face_url} label="Choose photo" onPick={(f) => sendFile("face", f)} /></Row>
      </Group>

      <Group title="Videos">
        <Row label="Language"><Seg value={c.language} onChange={(v) => edit((x) => ({ ...x, language: v }))} label="Language" options={[{ value: "bn", label: "Bangla" }, { value: "en", label: "English" }, { value: "auto", label: "Either" }]} /></Row>
        <Row label="Long videos"><Seg value={c.long} onChange={(v) => edit((x) => ({ ...x, long: v }))} label="Long videos" options={[{ value: "16:9", label: "Wide" }, { value: "1:1", label: "Square" }, { value: "9:16", label: "Upright" }]} /></Row>
        <Row label="Name title" stack>
          <div className="row wrap" style={{ gap: 8 }}>
            <input value={c.brand.person} placeholder="Name" aria-label="Name on the title" onChange={(e) => setBrand("person", e.target.value)} />
            <input value={c.brand.role} placeholder="Role" aria-label="Role on the title" className="bn" onChange={(e) => setBrand("role", e.target.value)} />
          </div>
        </Row>
      </Group>

      <Group title="Series" note="A series can have its own accent colour and a badge on its cards and thumbnails.">
        {c.series.map((s, i) => (
          <Row key={i} label={<input value={s.name} className="bn" aria-label="Series name" onChange={(e) => setSeries(i, { name: e.target.value, id: s.id || slug(e.target.value) })} />}>
            <input value={s.badge} placeholder="Badge" className="bn series-badge" aria-label="Badge" onChange={(e) => setSeries(i, { badge: e.target.value })} />
            <label className="well" style={{ background: s.accent || "transparent" }} title="Series accent">
              <input type="color" value={s.accent || "#888888"} aria-label={`${s.name} accent`} onChange={(e) => setSeries(i, { accent: e.target.value.toUpperCase() })} />
            </label>
            <button className="btn sm" disabled={!channel.series.some((x) => x.id === s.id)} title={channel.series.some((x) => x.id === s.id) ? undefined : "Save the channel first"} onClick={() => setPhotosOf(s.id)}><Images size={14} /> Photos</button>
            <button className="btn ghost icon sm" aria-label={`Remove ${s.name}`} onClick={() => edit((x) => ({ ...x, series: x.series.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button>
          </Row>
        ))}
        <Row label=""><button className="btn ghost sm" onClick={() => edit((x) => ({ ...x, series: [...x.series, { id: `series-${x.series.length + 1}`, name: "New series", accent: "", badge: "" }] }))}><Plus size={14} /> Add series</button></Row>
      </Group>

      <Group title="Posting">
        <Row label="Posting group">
          <select value={c.post_group} aria-label="Posting group" onChange={(e) => edit((x) => ({ ...x, post_group: e.target.value }))}>
            <option value="">Choose each time</option>
            {(groups.data || []).map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
            {c.post_group && !(groups.data || []).some((g) => g.name === c.post_group) && <option value={c.post_group}>{c.post_group} (not set up yet)</option>}
          </select>
        </Row>
        <Row label="After posting, remind me" stack><textarea rows={2} value={c.remind.join("\n")} placeholder="One reminder per line" onChange={(e) => edit((x) => ({ ...x, remind: lines(e.target.value) }))} /></Row>
      </Group>

      <details className="more-colours">
        <summary>For the director</summary>
        <Group note="Every director of this channel's videos reads these.">
          <Row label="Never show or name" stack><textarea rows={2} value={c.avoid.join("\n")} placeholder="One topic per line" onChange={(e) => edit((x) => ({ ...x, avoid: lines(e.target.value) }))} /></Row>
          <Row label="Notes" stack><textarea rows={3} className="bn" value={c.notes.join("\n")} placeholder="Who watches, how they like it" onChange={(e) => edit((x) => ({ ...x, notes: lines(e.target.value) }))} /></Row>
        </Group>
      </details>

      <Make channel={c} dirty={dirty} />
      {photosOf && <SeriesPhotos channel={c.id} series={c.series.find((s) => s.id === photosOf)!} onClose={() => setPhotosOf("")} />}
    </section>
  );
}

/** A series' own photos and clips. Every new video of the series starts with them, and the director places each where its day and place belong. */
function SeriesPhotos({ channel, series, onClose }: { channel: string; series: ChannelSeries; onClose: () => void }) {
  const url = `/api/channels/${channel}/series/${series.id}/media`;
  const { data, refetch } = useFetch<MediaItem[]>(url);
  const [left, setLeft] = useState(0);
  const items = data || [];
  const bare = items.filter((m) => !m.place || !m.taken).length;
  const add = async (files: FileList | null) => {
    const list = Array.from(files || []);
    const bad: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setLeft(list.length - i);
      const form = new FormData(); form.append("file", list[i]);
      try { await upload(url, form); } catch (e: any) { bad.push(`${list[i].name}: ${e.message}`); }
      if (i % 4 === 3) refetch();
    }
    setLeft(0); refetch();
    if (bad.length) toast(`${bad.length} could not be added. ${bad[0]}`, "err", 8000);
  };
  const save = (m: MediaItem, k: "caption" | "taken" | "place", v: string) => { if ((m[k] || "") !== v.trim()) patch(`${url}/${m.id}`, { [k]: v }).then(refetch, (e) => toast(e.message, "err")); };
  const remove = (m: MediaItem) => del(`${url}/${m.id}`).then(refetch, (e) => toast(e.message, "err"));
  return (
    <Modal title={`${series.name}: photos and clips`} wide onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="row wrap" style={{ gap: 12 }}>
          <label className="btn">{left ? <Spinner size={14} /> : <Upload size={15} />} {left ? `Adding, ${left} to go` : "Add photos and clips"}
            <input type="file" multiple hidden disabled={!!left} accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.m4v,.webm,.mkv" onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></label>
          <span className="small muted grow">{!items.length ? "Every new video of this series starts with them." : bare ? `${bare} without a day or a place. Fill them in so each is shown at the right moment.` : `${items.length} ready.`}</span>
        </div>
        {!!items.length && <ul className="series-photos">
          {items.map((m) => (
            <li key={m.id}>
              <div className="series-photo">{m.kind === "image" ? <img src={m.url} alt={m.caption} loading="lazy" /> : <video src={m.url} muted preload="metadata" />}
                <button className="btn icon sm" aria-label={`Remove ${m.caption || m.id}`} onClick={() => remove(m)}><Trash2 size={13} /></button></div>
              <input className="bn" defaultValue={m.caption} placeholder="What it shows" aria-label="What it shows" maxLength={80} onBlur={(e) => save(m, "caption", e.target.value)} />
              <div className="row" style={{ gap: 6 }}>
                <input className="bn grow" key={`p${m.place}`} defaultValue={m.place} placeholder="Place" aria-label="Place" maxLength={60} onBlur={(e) => save(m, "place", e.target.value)} />
                <input key={`t${m.taken}`} defaultValue={m.taken} placeholder="Day or year" aria-label="Day or year" maxLength={20} onBlur={(e) => save(m, "taken", e.target.value)} />
              </div>
            </li>
          ))}
        </ul>}
      </div>
    </Modal>
  );
}

function FilePick({ url, label, onPick }: { url: string | null; label: string; onPick: (f?: File) => void }) {
  return (
    <label className="file-pick">
      {url ? <img src={url} alt="" /> : <span className="file-empty"><ImageIcon size={16} /></span>}
      <span className="btn sm"><Upload size={14} /> {label}</span>
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onPick(e.target.files?.[0])} />
    </label>
  );
}

/** Motion pieces and thumbnails, drawn in the channel's look. */
function Make({ channel, dirty }: { channel: Channel; dirty: boolean }) {
  const [files, setFiles] = useState(channel.files);
  const [aspect, setAspect] = useState<"16:9" | "9:16">(channel.long === "9:16" ? "9:16" : "16:9");
  const [series, setSeries] = useState("");
  const [busy, setBusy] = useState("");
  const [words, setWords] = useState("");
  const [highlight, setHighlight] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [text, setText] = useState({ title: "", number: "" });
  const refresh = async () => setFiles((await get<Channel>(`/api/channels/${channel.id}`)).files);
  const piece = async (kind: string) => {
    setBusy(kind);
    try {
      const r = await post<{ note: string }>(`/api/channels/${channel.id}/pieces`, { kind, aspect, series, title: text.title, number: text.number });
      if (r.note) toast(r.note, "ok", 6000);
      await refresh();
    } catch (e: any) { toast(e.message, "err", 6000); } finally { setBusy(""); }
  };
  const thumbs = async () => {
    setBusy("thumbs");
    try {
      const r = await post<{ notes: string[] }>(`/api/channels/${channel.id}/thumbnails`, { words, highlight, series });
      setNotes(r.notes || []);
      await refresh();
    } catch (e: any) { toast(e.message, "err", 6000); } finally { setBusy(""); }
  };
  return (
    <Group title="Make in this look" note={dirty ? "Save first: pieces are drawn from the saved channel." : "Overlays keep a see-through background, so they sit over any video. Place the sting after the hook, not at the start."}>
      <Row label="Shape"><Seg value={aspect} onChange={setAspect} label="Shape" options={[{ value: "16:9", label: "Wide" }, { value: "9:16", label: "Upright" }]} />
        {!!channel.series.length && <select value={series} aria-label="Series" onChange={(e) => setSeries(e.target.value)}><option value="">No series</option>{channel.series.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Row>
      <Row label="Card text" stack>
        <div className="row wrap" style={{ gap: 8 }}>
          <input value={text.number} placeholder="Number (Episode 3)" className="bn" aria-label="Number" onChange={(e) => setText({ ...text, number: e.target.value })} />
          <input value={text.title} placeholder="Title" className="bn grow" aria-label="Title" onChange={(e) => setText({ ...text, title: e.target.value })} />
        </div>
      </Row>
      <Row label="Motion pieces">
        <div className="row wrap" style={{ gap: 6 }}>
          {PIECES.map(([k, l]) => <button key={k} className="btn sm" disabled={!!busy || dirty} onClick={() => piece(k)}>{busy === k ? <Spinner size={12} /> : null}{l}</button>)}
        </div>
      </Row>
      <Row label="Thumbnail words" stack>
        <div className="row wrap" style={{ gap: 8 }}>
          <input value={words} className="bn grow" placeholder="Three to five words" aria-label="Thumbnail words" onChange={(e) => setWords(e.target.value)} />
          <input value={highlight} className="bn" placeholder="Word to colour" aria-label="Highlighted word" onChange={(e) => setHighlight(e.target.value)} />
          <button className="btn sm primary" disabled={!words.trim() || !!busy || dirty} onClick={thumbs}>{busy === "thumbs" ? <Spinner size={12} /> : <Sparkles size={14} />} Three thumbnails</button>
        </div>
        {!!notes.length && <ul className="small muted remind-list">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </Row>
      {!!files.length && (
        <div className="channel-files">
          {files.slice(0, 18).map((f) => (
            <a key={f.name} href={f.url} target="_blank" rel="noreferrer" className="channel-file" title={f.name}>
              {/\.(webm|mp4|mov)$/i.test(f.name) ? <video src={f.url} muted loop autoPlay playsInline /> : <img src={f.url} alt={f.name} />}
            </a>
          ))}
        </div>
      )}
    </Group>
  );
}
