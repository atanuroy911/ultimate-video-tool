# Electron 34 to 44: what changed, and what it meant for us

PLAN-WORKBENCH W9.2, done 2026-12-04 against Electron's `docs/breaking-changes.md` (main branch). Our desktop code is
`client/desktop/*.js` and `server/desktop/*.js`; each item below was searched for there (`git grep`). Both apps run 44.10.2.

| Version | Change | Do we use it? |
|---|---|---|
| 34 | Menu bar hidden in fullscreen on Windows | No menus in fullscreen; nothing to do |
| 35 | `console-message` event arguments; `session.setPreloads/getPreloads`; `serviceWorkers.getFromVersionID`; `WebRequestFilter.urls`; `systemPreferences.isAeroGlassEnabled` | Not used. `webRequest` is used (client main.js) without a `urls` filter |
| 36 | `app.commandLine` switch case; `NativeImage.getBitmap`; `PrinterInfo.isDefault/status`; `clearStorageData` quota; `ProtocolResponse` `session: null`; session extension methods | Not used |
| 37 | Utility process exit and rejections; WebUSB/WebSerial blocklist; `ProtocolResponse` `session: null` removed | Not used (no `utilityProcess`, no custom protocols) |
| 38 | `plugin-crashed`; `webFrame.routingId`, `findFrameByRoutingId`; macOS 11 dropped | Not used |
| 39 | `--host-rules`; `window.open` popups resizable; OSR `paint` data | The HyperFrames Studio popup (client main.js) is resizable anyway |
| 40 | `clipboard` in renderers deprecated | Renderers use `navigator.clipboard` only |
| 41 | PDFs without a separate WebContents; cookie `changed` cause | Not used |
| 42 | `electron` no longer downloads itself in `postinstall`; `clearStorageData` quotas | `npm ci` in CI still gets the binary (release builds pass); quotas not used |
| 43 | Dialog `defaultPath` defaults to Downloads; Linux corners and title bar; bitmap colour | No dialogs in our desktop code |
| 44 | `clipboard` gone from renderers and **Promise-based** in main (`writeText` returns a promise); helpers like `readHTML` removed | **Fixed:** the server manager's "Copy address" and "Copy key" now `await clipboard.writeText(...)`, so a failed copy shows as an error instead of "copied". Checked on 44.10.2: `writeText` returns a promise and the text reads back |
| 44 | `setLoginItemSettings` `openAsHidden` removed | We pass `openAtLogin`, `name`, `path`, `args` only |
| 44 | `select-client-certificate` `webContents` may be null; `net.request` `Sec-Fetch-Dest`; ia32 dropped; ANGLE static | Not used; we build x64 only |

Also checked: every window has `contextIsolation: true` and `sandbox: true`; the three preloads require only `electron`
(`contextBridge`, `ipcRenderer`); Node mode (`ELECTRON_RUN_AS_NODE=1`, used by the helper and `mcp-bridge.js`) works in the installed
0.6.2 client and reports Node 24.22.2.
