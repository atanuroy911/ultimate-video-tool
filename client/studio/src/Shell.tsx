import { Suspense } from "react";
import { Film, MoreHorizontal, Palette, Scissors, Server as ServerIcon, Settings as Cog, Share2, Tv } from "lucide-react";
import { Sheet } from "./ds";
import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { EXPECTED_API, get } from "./api";
import { useT } from "./i18n";
import { connStore, jobsStore, settingsStore, startRealtime, useStore } from "./store";
import { BusyLayer } from "./busy";
import { ChoiceDot } from "./components/SystemStats";
import FindBox from "./components/FindBox";
import Sidebar from "./components/Sidebar";
import TitleBar from "./components/TitleBar";
import { nativeWindow, startingStore, useNativeJobs } from "./native";
import { Toasts } from "./ui";
import UpdateNotice from "./components/UpdateNotice";
import UpdateCheck from "./components/UpdateCheck";
import { installRadioKeys } from "./radioKeys";
import { useLink } from "./connection";
import SetupWizard from './components/SetupWizard';

function useDark() {
  const [dark, setDark] = useState<boolean>(() => {
    const s = localStorage.getItem("vt-theme");
    return s ? s === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    localStorage.setItem("vt-theme", dark ? "dark" : "light");
    nativeWindow?.theme(dark ? "dark" : "light");                          // the system's own buttons and menus follow
  }, [dark]);
  return [dark, setDark] as const;
}

export default function Shell() {
  const t = useT();
  const nav = useNavigate();
  const location = useLocation();
  const editing = /^\/p\/[^/]+\/?$/.test(location.pathname);
  const link = useLink();
  const [menuOpen, setMenuOpen] = useState(false);
  const [phoneMore,setPhoneMore]=useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => installRadioKeys(), []);                                        // arrow keys move through every radio group
  useEffect(() => {
    const toggle = () => setMenuOpen(v => !v);
    window.addEventListener("vt-app-menu", toggle);
    return () => window.removeEventListener("vt-app-menu", toggle);
  }, []);
  const conn = useStore(connStore);
  const starting = useStore(startingStore);                                 // the window is open and its server is on its way
  const [dirs, setDirs] = useState<{ order?: string[]; directors: { kind: string; label: string; available: boolean }[] } | null>(null);
  useEffect(() => {                                                // who will direct the next video: the first available one in the person's order
    const read = () => get<{ order?: string[]; directors: { kind: string; label: string; available: boolean }[] }>("/api/directors").then(setDirs).catch(() => {});
    read();
    const t = window.setInterval(() => { if (!document.hidden) read(); }, 15000);
    return () => window.clearInterval(t);
  }, []);
  const firstDirector = dirs ? (dirs.order || []).map((k) => dirs.directors.find((d) => d.kind === k && d.available)).find(Boolean) : null;
  // Subscribe to settings changes — used for lang and to re-fetch AI status so the pill stays in sync
  const settings = useStore(settingsStore);
  const [dark, setDark] = useDark();
  const flipDark = useCallback(() => setDark((d) => !d), [setDark]);
  useEffect(() => {                                               // the editor's top bar asks for the other theme from its app menu
    window.addEventListener("vt-theme-toggle", flipDark);
    return () => window.removeEventListener("vt-theme-toggle", flipDark);
  }, [flipDark]);
  useNativeJobs(useStore(jobsStore));
  useEffect(() => nativeWindow?.onGo((to) => nav(to)), [nav]);        // the app's own menu and its notifications open a page
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    if (editing) return;                                          // the editor's Ctrl+K has its own commands
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding((v) => !v); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [editing]);
  useEffect(() => {
    startRealtime();
  }, []);

  const [stale, setStale] = useState<string | null>(null);
  const [serverSetup,setServerSetup]=useState<{done:boolean;server:{name:string};existing:Record<string,string[]>}|null>(null);
  const [setupOpen,setSetupOpen]=useState(false),[setupLater,setSetupLaterNow]=useState(()=>{try{return localStorage.getItem('vt-setup-later')==='1';}catch{return false;}});
  const setSetupLater=(v:boolean)=>{setSetupLaterNow(v);try{v?localStorage.setItem('vt-setup-later','1'):localStorage.removeItem('vt-setup-later');}catch{/* private window: it is asked again next time */}};     // "Later" is remembered: the banner does not come back at every launch
  useEffect(()=>{get<any>('/api/setup').then(setServerSetup).catch(()=>{});},[]);
  useEffect(() => {                                   // a page newer than its server calls endpoints the server does not have (they answer 404/405)
    get<{ api_version?: number }>("/api/health").then((h) => setStale(!h.api_version || h.api_version < EXPECTED_API ? "older" : null)).catch(() => {});
  }, []);
  const mcp = conn.mcp;
  // which brain makes the decisions: shown to everyone, because with the logged-in Claude CLI or Ollama nothing has to "connect"
  const [ai, setAi] = useState<{ provider: string; model: string; available: boolean } | null>(null);
  // Re-fetch AI status whenever settings change so the header pill stays in sync
  useEffect(() => {
    get<{ provider: string; model: string; available: boolean }>("/api/ai/status").then(setAi).catch(() => setAi(null));
  }, [settings]);
  const aiName = !ai || ai.provider === "off" || !ai.available ? "rules only" : ai.provider.startsWith("claude") || ai.provider === "anthropic" ? "Claude" : ai.model || ai.provider;
  return (
    <div className={`shell ${editing ? "shell-editor" : ""} ${menuOpen ? "menu-open" : ""}`}>
      {editing && menuOpen && <button className="shell-menu-backdrop" aria-label="Close app navigation" onClick={() => setMenuOpen(false)} />}
      {!editing && <TitleBar />}
      <Sidebar dark={dark} onDark={flipDark} onFind={() => setFinding(true)} offline={!conn.ws && !starting}
        director={{ name: firstDirector?.label ?? aiName, ready: !!ai?.available, waiting: mcp?.pending ?? 0, title: `Decisions are made by: ${aiName}.${mcp?.connected ? ` Claude Code also connected (${mcp.seconds_ago}s ago).` : ""} Change it in Settings.` }} />
      {finding && <FindBox onClose={() => setFinding(false)} onDark={flipDark} />}
      {stale && (
        <div className="banner err" role="alert" style={{ margin: "8px 18px 0" }}>
          <div className="grow"><strong>This Studio server is older than the page you are looking at.</strong>
            <div className="small muted">Some buttons (Check, Check and fix, voice editing, duplicate...) would fail with “405 Method Not Allowed”. Close the Studio and start it again with <code>vt studio</code>, then reload this page.</div></div>
        </div>
      )}
      {link === "lost" && (
        <div className={`banner warn`} role="alert" style={{ margin: "8px 18px 0" }} data-testid="link-lost">
          <div className="grow"><strong>Lost the connection to the server.</strong>
            <div className="small muted">Trying again every few seconds. Check that the server computer is on and on the same network. Nothing you made is lost.</div></div>
        </div>
      )}
      {link === "back" && (
        <div className="banner ok" role="status" style={{ margin: "8px 18px 0" }} data-testid="link-back"><div className="grow"><strong>Connected again.</strong></div></div>
      )}
      <main className="page" id="main">
        {!editing&&serverSetup&&!serverSetup.done&&!setupLater&&<div className="banner" style={{margin:'12px 18px'}} role="status"><div className="grow"><strong>Finish setting up {serverSetup.server?.name||'your server'}</strong><div className="small muted">{Object.values(serverSetup.existing||{}).some(urls=>urls.length)?'AI programs were found on it. Choose which ones to use.':"Its AI programs aren't set up yet. Videos still work, with simpler pictures and text."}</div></div><button className="btn sm primary" onClick={()=>setSetupOpen(true)}>Set up</button><button className="btn ghost sm" onClick={()=>setSetupLater(true)}>Not now</button></div>}
        {!editing && <UpdateCheck />}
        <Suspense fallback={<div className="page-inner muted page-wait">Loading…</div>}>
          <Outlet />
        </Suspense>
        {setupOpen&&<SetupWizard onClose={()=>{setSetupOpen(false);get<any>('/api/setup').then(setServerSetup).catch(()=>{});}}/>}
      </main>
      <nav className="tabbar" aria-label="Main (phone)">
        {([["/", t("nav.projects"), Film, true], ["/shorts", t("nav.shorts"), Scissors, false], ["/social", t("nav.social"), Share2, false], ["/server", "Server", ServerIcon, false]] as const).map(([to, label, Icon, end]) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? "active" : "")}><Icon size={22} strokeWidth={1.8} />{to === "/server" && <ChoiceDot className="on-tab" />}<span>{label}</span></NavLink>
        ))}
        <button className="phone-more" aria-label="More pages" aria-expanded={phoneMore} onClick={()=>setPhoneMore(true)}><MoreHorizontal size={22}/><span>More</span></button>
      </nav>
      {phoneMore&&<Sheet title="More pages" onClose={()=>setPhoneMore(false)}><nav className="col" aria-label="More pages">
        <NavLink className="btn" to="/themes" onClick={()=>setPhoneMore(false)}><Palette size={18}/>Looks</NavLink>
        <NavLink className="btn" to="/channels" onClick={()=>setPhoneMore(false)}><Tv size={18}/>Channels</NavLink>
        <NavLink className="btn" to="/settings" onClick={()=>setPhoneMore(false)}><Cog size={18}/>Settings</NavLink>
      </nav></Sheet>}
      <BusyLayer />
      <UpdateNotice />
      <Toasts />
    </div>
  );
}
