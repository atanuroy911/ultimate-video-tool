# One app, one installer, a first run that explains itself

Owner, 2026-12-14: "i wish to merge the backend server and client like voice studio.. a single package installer that does both given the
option to like voice studio.. also the setup UI is so pretty". The reference is VoiceStudio's first run
(github.com/debpalash/VoiceStudio, AGPL-3.0, the same licence as this project): one app, a step sidebar, checks before downloading,
a progress card, a failure that names itself.

## Decided

- One installer, **Ultimate Video Tool**. The first launch asks what this computer does: *Everything here* (recommended), *Edit here, make
  videos on another computer*, or *Make videos for other computers*. Changed later with File → What This Computer Does.
- The choice is in the app, not in the Windows installer: it is the same on every system and can be changed.
- Editor and engine stay separate processes (the client/server design is unchanged). *Everything here* binds the engine to 127.0.0.1;
  *for other computers* to the network, with the server's own control window.
- An app already connected to a server stays an editor; nobody is asked again.
- The engine keeps its folder (`Ultimate Video Tool Server`), so an existing server install is reused, not downloaded again.

## Built

- S1 `server/desktop/setup-progress.js`: named steps, download amount and speed, checks before anything downloads (disk, folder, network),
  failures classified with what to do, a report without the user's name. Stop keeps finished parts.
- S2 `server/desktop/engine.js`: install, start, restart and stop, shared by the app and the server-only edition.
- S3 `server/desktop/setup.html` with `client/desktop/app-setup.js`: the chooser and the install screen.
- S4 Packaging: `client/desktop/copy-engine.js` puts the engine into `engine/`, the program into `resources/app-src`. The uninstaller cleans an
  engine the app installed (marker `installed-by-app`) and asks about the videos.
- S7 `server/desktop/setup-ai.js`: *Everything here* goes on to the AI programs in the same window: what fits, one Install button, progress
  with Stop, a check that each one works, then the editor. Same rules as the editor's wizard, which keeps the finer choices. Shown once;
  *Not now* leaves the editor's reminder on. With two or more graphics cards the editor's wizard does this step, because it asks which
  cards may be used. Written 2026-12-16, **not run yet**.

## Left

- S5 A full real install from the built installer, start to first video, then uninstall (with PLAN-UNINSTALL U5). Not done: about 4 GB of
  downloads on a slow line.
- S6 Release: the server-only installers are still built and published, because existing server installs update from them. Retire them once
  the one app has shipped a release; keep the Linux headless server.
