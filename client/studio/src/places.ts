import { Film, Palette, Plus, Scissors, Server, Settings, Share2, Tv } from "lucide-react";

/** The app's places, named once: the sidebar, the window's bar and the find box all read this. */
export const PLACES = [
  { to: "/", label: "Your videos", Icon: Film },
  { to: "/themes", label: "Look", Icon: Palette },
  { to: "/channels", label: "Channels", Icon: Tv },
  { to: "/shorts", label: "Make short clips", Icon: Scissors },
  { to: "/social", label: "Share videos", Icon: Share2 },
] as const;
export const SERVER = { to: "/server", label: "Server", Icon: Server } as const;
export const SETTINGS = { to: "/settings", label: "Settings", Icon: Settings } as const;

export function pageAt(path: string) {
  if (path.startsWith("/new")) return { label: "New video", Icon: Plus };
  const video = /^\/p\/[^/]+\/(\w+)/.exec(path)?.[1];
  if (video) return { label: ({ progress: "Making your video", script: "Script", export: "Export", result: "Your video", shorts: "Make short clips" } as Record<string, string>)[video] || "Your video", Icon: video === "shorts" ? Scissors : Film };
  return [...PLACES.slice(1), SERVER, SETTINGS].find((p) => path.startsWith(p.to)) ?? PLACES[0];
}
