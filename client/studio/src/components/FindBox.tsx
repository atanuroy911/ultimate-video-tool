import { Film } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { PLACES, SERVER, SETTINGS } from "../places";
import { newestFirst, projectPath, rememberProject, useProjects } from "../projects";
import CommandPalette, { type Command } from "../review/CommandPalette";

const SECTIONS: [string, string][] = [["general", "Preferences"], ["voice", "Voice & speech"], ["directors", "Directors & assistants"], ["libraries", "Picture libraries"], ["help", "Help & checks"]];

/** Ctrl+K outside the editor: any video, any place, a few actions. (Inside the editor the same keys open its own commands.) */
export default function FindBox({ onClose, onDark }: { onClose: () => void; onDark: () => void }) {
  const nav = useNavigate();
  const { data } = useProjects();
  const commands = useMemo<Command[]>(() => [
    ...newestFirst(data ?? []).map((p): Command => {
      const cover = p.cover_url || p.thumb;
      return { id: p.id, title: p.title, group: "Videos", lead: <span className="side-cover">{cover ? <img src={cover} alt="" /> : <Film size={14} />}</span>, run: () => { rememberProject(p.id); nav(projectPath(p)); } };
    }),
    { id: "new", title: "New video", group: "Do", keys: "N", run: () => nav("/new") },
    { id: "dark", title: "Light or dark", group: "Do", run: onDark },
    ...[...PLACES, SERVER, SETTINGS].map((p): Command => ({ id: p.to, title: p.label, group: "Go to", lead: <p.Icon size={16} />, run: () => nav(p.to) })),
    ...SECTIONS.map(([id, title]): Command => ({ id: `s-${id}`, title, group: "Settings", run: () => nav(`/settings?s=${id}`) })),
  ], [data, nav, onDark]);
  return <CommandPalette commands={commands} onClose={onClose} label="Find anything" placeholder="Find a video, a page or a setting…" empty="Nothing with that name" few={{ Videos: 5, Settings: 0 }} />;
}
