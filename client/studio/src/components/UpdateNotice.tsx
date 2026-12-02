// A newer version of the desktop app (client/desktop/updates.js): shown while it downloads in the background and when it is ready, with
// "Restart to update". Nothing shows in a browser, or when the app is up to date. "Later" hides it until the next start (it also installs on quit).
import { useEffect, useState } from "react";

type UpdateState = { status: string; version: string; next: string | null; percent: number; message: string };
type Updates = { state: () => Promise<UpdateState>; install: () => Promise<boolean>; onChange: (cb: (s: UpdateState) => void) => () => void };

export default function UpdateNotice() {
  const updates: Updates | undefined = (window as any).vtDesktop?.updates;
  const [s, setS] = useState<UpdateState | null>(null);
  const [later, setLater] = useState(false);
  useEffect(() => {
    if (!updates) return;
    updates.state().then(setS).catch(() => {});
    return updates.onChange(setS);
  }, [updates]);
  if (!s || later || (s.status !== "ready" && s.status !== "downloading")) return null;
  return (
    <div className="update-notice" role="status" aria-live="polite">
      {s.status === "downloading"
        ? <span>Downloading version {s.next}… {s.percent ? `${s.percent} %` : ""}</span>
        : <>
            <span>Version {s.next} is ready.</span>
            <button className="btn sm primary" onClick={() => updates?.install()}>Restart to update</button>
            <button className="btn sm ghost" onClick={() => setLater(true)}>Later</button>
          </>}
    </div>
  );
}
