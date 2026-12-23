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
- **One folder (owner, 2026-12-16: "everything installs, models and all, in one localized place").** On Windows the installer asks for one
  folder (default `C:\Users\<you>\Ultimate Video Tool`). The program is in it; everything else is in its `Library`: `app` (settings, keys),
  `runtime` and `tools` (the engine), `data` (videos, models, AI programs), `cache`. `client/desktop/place.js` is the only place that decides this.
  Linux and macOS keep their usual places. An engine that an older version put in `%APPDATA%\Ultimate Video Tool Server` stays in use there.
- Every model a first video needs is fetched during setup, not during the first video (`BasicsInstaller` in `vt/engines/installers.py`).
- **A push is a release.** A push to `workbench` (or `main`) that touches more than docs builds and publishes the next version; installed apps
  update themselves. `[skip release]` in the commit message skips it.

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
  cards may be used. Written 2026-12-16; drawn and checked with pretend data 2026-12-23, **a real download of the AI programs through it has not been run**.

- S8 One folder. Downloads that used to go to the home folder (renderer's browser and fonts, Hugging Face, npm, the writing AI's keys, temporary
  files) go into `Library` on a new install (`ownFolders` in `server/desktop/bootstrap.js`). `build/installer.nsh` moves the program aside on an
  update and never touches `Library`; a silent uninstall keeps it; the normal uninstall asks about the videos and removes the rest.

- S9 (2026-12-23) The window shows what the app makes. Beside the choices a slow wall of the style films; while something installs, one film at a
  time plays large over a single step, bar and amount, and *Show details* gives the full list and the log. The films are the style previews the
  installer already carries (`setup-films.js`, `setup-show.js`). Still pictures for people who ask for less motion, paused when hidden.
  `client/studio/e2e/setup_window.mjs` draws all 15 states from pretend data (light, dark, narrow) and checks contrast, overflow, keys and one main
  button; it runs in CI. Fixed on the way: *Voices and listening* was labelled with the writing AI's model; small grey and white-on-blue text was
  below the readable contrast.

- S10 (2026-12-23) One look after every update. The first time the editor opens after an update, the engine checks its own programs and the
  chosen models once, in the background (`server/vt/update_check.py`). All well: one line that can be put away. Otherwise the first page names
  what is missing and offers one button: *Download* with its size, or *Repair*, which runs the installer's own steps again. Nothing is fetched
  without that press. `client/studio/e2e/update_check.mjs` draws every state from pretend answers. **Not run: a real update of an installed app.**

- S11 (2026-12-24) Updates that go in. The installer closes everything that runs from the app's folder, names what it cannot close, and keeps the
  old version whole on Cancel; the app asks first while a video is being made and tells you when an update did not go in. Rehearsed with a
  stand-in app (`scripts/test_installer_update.py`, also on GitHub). **Not run: the update of a real installation.**

- S6 (2026-12-24) One download. The server-only app is retired; the headless engine (`video-tool-engine-*`, Docker) stays. Its last version
  says so in its window and opens the download page. Where it is installed, this app asks once, runs its silent uninstaller (which keeps
  the folder), stops the engine it may leave behind, and goes on in that folder with the videos and models, and with *start with Windows* if it was
  on (`client/desktop/handover.js`, tested with a pretend registry). On Linux the person removes the old package. Later releases carry
  `server.yml` files that lead old installs to the last version (`scripts/last_server_feed.py`). **Not run: a real move on a computer with the old app.**

## Left

- S5 A full real install from the built installer, start to first video, then uninstall (with PLAN-UNINSTALL U5). Not done: about 4 GB of
  downloads on a slow line.

