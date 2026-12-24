import { Film, Moon, Plus, Search, Settings as Cog, Sun } from "lucide-react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { fmtTime } from "../api";
import { nativeWindow } from "../native";
import { PLACES, SERVER } from "../places";
import { newestFirst, projectPath, rememberProject, useProjects } from "../projects";
import { jobsStore, useStore } from "../store";
import { ChoiceDot, MachineLine, ServerDot } from "./SystemStats";
import { Mark } from "./TitleBar";

const RECENT = 12;
export const isMac = /Mac/i.test(navigator.platform);

/* The app's sidebar: find, make, the places, your last videos, and at the foot the computer that does the work, settings and light or dark. */
export default function Sidebar({ dark, onDark, onFind, director, offline }: { dark: boolean; onDark: () => void; onFind: () => void; director: { name: string; ready: boolean; title: string; waiting: number }; offline: boolean }) {
  const nav = useNavigate();
  const place = ({ to, label, Icon }: (typeof PLACES)[number]) => (
    <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}><Icon size={18} /> <span>{label}</span></NavLink>
  );
  return (
    <header className="topbar">
      {!nativeWindow && <button className="brand" onClick={() => nav("/")} aria-label="Ultimate Video Tool home"><Mark /> Ultimate Video Tool</button>}
      <button type="button" className="side-find" onClick={onFind} aria-label="Find anything"><Search size={15} /> <span>Find anything</span> <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd></button>
      <button className="btn primary shell-create" onClick={() => nav("/new")}><Plus size={16} /> New video</button>
      <nav className="nav" aria-label="Main">{PLACES.map(place)}</nav>
      <Recent />
      <div className="spacer" />
      <button className="side-director" onClick={() => nav("/settings?s=directors")} title={director.title}>
        <span className={`dot ${director.ready ? "ok" : ""}`} />
        <span><span className="hide-sm">Director: </span>{director.name}{director.waiting ? ` · ${director.waiting} waiting` : ""}</span>
      </button>
      {offline && <span className="pill" title="Reconnecting to the Studio server…"><span className="dot err" /> Offline</span>}
      <nav className="side-foot" aria-label="Computer and settings">
        <NavLink to={SERVER.to} className={({ isActive }) => `side-machine ${isActive ? "active" : ""}`}>
          <span className="side-machine-icon"><SERVER.Icon size={17} /><ServerDot /></span><span className="sr-only">{SERVER.label}</span>
          <MachineLine /><ChoiceDot />
        </NavLink>
        <button type="button" className="side-icon" onClick={onDark} aria-label="Toggle dark mode" title={dark ? "Light" : "Dark"}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
        <NavLink to="/settings" className={({ isActive }) => `side-icon ${isActive ? "active" : ""}`} aria-label="Settings" title="Settings"><Cog size={17} /></NavLink>
      </nav>
    </header>
  );
}

/** The last videos, one press away from everywhere. One that is being made shows how far it is. */
function Recent() {
  const { data } = useProjects();
  const jobs = useStore(jobsStore);
  const here = useLocation().pathname;
  if (!data?.length) return null;
  return (
    <nav className="side-recent" aria-label="Recent videos">
      <h2>Recent</h2>
      <div className="side-recent-list">
        {newestFirst(data).slice(0, RECENT).map((p) => {
          const job = Object.values(jobs).find((j) => j.project === p.id && j.status === "running");
          const cover = p.cover_url || p.thumb;
          return (
            <NavLink key={p.id} to={projectPath(p)} onClick={() => rememberProject(p.id)} className={here.startsWith(`/p/${p.id}/`) || here === `/p/${p.id}` ? "active" : ""} title={p.title}>
              <span className="side-cover">{cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <Film size={14} />}</span>
              <span className="side-name bn">{p.title}</span>
              {job ? <span className="side-job">{Math.round((job.frac || 0) * 100)}%</span> : p.duration ? <span className="side-time">{fmtTime(p.duration)}</span> : null}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
