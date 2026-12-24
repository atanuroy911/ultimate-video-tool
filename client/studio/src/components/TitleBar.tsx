import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { nativeWindow, useHistoryEnds } from "../native";
import { pageAt } from "../places";

/* The desktop window's one bar: the app's menu, back and forward, and where you are. The system draws its own window buttons at the right end.
   The editor has no second bar: its own top bar takes this place (workbench/TopBar.tsx). */
export default function TitleBar() {
  const nav = useNavigate(), location = useLocation();
  const ends = useHistoryEnds(location.key);
  if (!nativeWindow) return null;
  const { label, Icon } = pageAt(location.pathname);
  return (
    <div className="titlebar" data-testid="titlebar">
      <AppMenuButton />
      <button type="button" className="titlebar-btn" aria-label="Back" title="Back" disabled={!ends.back} onClick={() => nav(-1)}><ChevronLeft size={18} /></button>
      <button type="button" className="titlebar-btn" aria-label="Forward" title="Forward" disabled={!ends.forward} onClick={() => nav(1)}><ChevronRight size={18} /></button>
      <span className="titlebar-here"><Icon size={14} aria-hidden /> {label}</span>
    </div>
  );
}

export const Mark = () => (
  <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#f26a1f" /><path d="M12 8l11 7-11 7z" fill="#fff" /><rect x="9" y="24" width="14" height="2.4" rx="1.2" fill="#ffc83a" /></svg>
);

/** The app's own menu, drawn by the system. */
export function AppMenuButton() {
  if (!nativeWindow) return null;
  return (
    <button type="button" className="titlebar-app" aria-label="Ultimate Video Tool menu" aria-haspopup="menu" title="Ultimate Video Tool"
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); nativeWindow!.menu(r.left, r.bottom + 2); }}><Mark /></button>
  );
}
