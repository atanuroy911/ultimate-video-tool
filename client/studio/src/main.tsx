import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import Shell from "./Shell";
import { ReachGate } from "./Reach";
import ProjectsPage from "./pages/Projects";
/** A screen loaded on demand. After an update the old files are gone: a tab opened before it reloads once to get the new ones. */
function lazyScreen(load: () => Promise<{ default: React.ComponentType<any> }>) {
  return React.lazy(() =>
    load().catch((error) => {
      if (!sessionStorage.getItem("vt-reloaded-for-update")) {
        sessionStorage.setItem("vt-reloaded-for-update", "1");
        location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }).then((screen) => {
      sessionStorage.removeItem("vt-reloaded-for-update");
      return screen;
    }),
  );
}

/* Once the first page is there and nothing else is going on, the others are fetched, so a press on one shows it at once. One after the other: never in the way of the
   page being used. */
const ahead: (() => Promise<unknown>)[] = [];
/* A page that is already here is drawn in the same frame. Through React.lazy it would first show "Loading…", which React then keeps up for 300 ms. */
const screen = (load: () => Promise<{ default: React.ComponentType<any> }>) => {
  let here: React.ComponentType<any> | null = null;
  const get = () => load().then((m) => { here = m.default; return m; });
  const Lazy = lazyScreen(get);
  ahead.push(get);
  return function Screen(props: any) {
    const [Page] = React.useState(() => here ?? Lazy);                    // one choice for as long as it is open: changing it would start the page over
    return <Page {...props} />;
  };
};
window.addEventListener("load", () => {
  const calm = (then: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(then, { timeout: 2000 }) : setTimeout(then, 300));
  const next = () => { const load = ahead.shift(); if (load) calm(() => load().catch(() => undefined).then(next)); };
  setTimeout(next, 600);
});

const NewPage = screen(() => import("./pages/New"));
const ProgressPage = screen(() => import("./pages/Progress"));
const ReviewPage = screen(() => import("./pages/Review"));
const ServerPage = screen(() => import("./pages/Server"));
const ScriptReviewPage = screen(() => import("./pages/ScriptReview"));
function LegacyEditorRedirect() { const { id } = useParams(); return <Navigate to={`/p/${id}`} replace />; }
const ExportPage = screen(() => import("./pages/Export"));
const ResultPage = screen(() => import("./pages/Result"));
const ThemesPage = screen(() => import("./pages/Themes"));
const ChannelsPage = screen(() => import("./pages/Channels"));
const SettingsPage = screen(() => import("./pages/Settings"));
const ShortsPage = screen(() => import("./pages/ShortsExtractor"));
const SocialPage = screen(() => import("./pages/SocialHub"));
import "@fontsource-variable/inter";
import "./tokens.css";
import "./styles.css";
import "./shell.css";
import "./utilities.css";
import { markNative } from "./native";
import ErrorBoundary from "./components/ErrorBoundary";

markNative();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ReachGate>
    <BrowserRouter>
      <ErrorBoundary>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/" element={<ProjectsPage />} />
          <Route path="/new" element={<NewPage />} />
          <Route path="/shorts" element={<ShortsPage />} />
          <Route path="/social" element={<SocialPage />} />
          <Route path="/p/:id/shorts" element={<ShortsPage />} />
          <Route path="/p/:id/progress" element={<ProgressPage />} />
          <Route path="/p/:id/script" element={<ScriptReviewPage />} />
          <Route path="/p/:id" element={<ReviewPage />} />
          <Route path="/p/:id/pro" element={<LegacyEditorRedirect />} />
          <Route path="/p/:id/export" element={<ExportPage />} />
          <Route path="/p/:id/result" element={<ResultPage />} />
          <Route path="/themes" element={<ThemesPage />} />
          <Route path="/themes/:name" element={<ThemesPage />} />
          <Route path="/channels" element={<ChannelsPage />} />
          <Route path="/server" element={<ServerPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<ProjectsPage />} />
        </Route>
      </Routes>
      </ErrorBoundary>
    </BrowserRouter>
    </ReachGate>
  </React.StrictMode>
);

// installable app: the service worker lets browsers offer "Install" and opens the shell instantly
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}
