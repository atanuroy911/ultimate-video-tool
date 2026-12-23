<div align="center">

<img src="client/studio/public/icon-192.png" width="96" height="96" alt="Ultimate Video Tool icon">

# Ultimate Video Tool

**Talk, or type a script. Get a finished, edited video.**

**Status: beta (0.x).** It works end to end, but video quality and installs on new machines are still being proven. See the [status page](docs/STATUS.md).

A free, open-source video studio: an AI director plans every scene, finds the pictures,
designs the look and adds captions, music and sound. Then you can change anything by hand.

[Website](https://atanuroy911.github.io/ultimate-video-tool/) ·
[Launch video](https://atanuroy911.github.io/ultimate-video-tool/#launch) ·
[Download](https://github.com/atanuroy911/ultimate-video-tool/releases) ·
[Documentation](docs/README.md)

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-f26a1f.svg)](LICENSE)
![Windows | Linux](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-555.svg)
![Languages](https://img.shields.io/badge/voice-English%20%C2%B7%20Bangla%20%C2%B7%20Banglish-ffc83a.svg)
[![CI](https://github.com/atanuroy911/ultimate-video-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/atanuroy911/ultimate-video-tool/actions/workflows/ci.yml)

<a href="https://atanuroy911.github.io/ultimate-video-tool/#launch">
  <img src="docs/assets/launch-poster.jpg" width="820" alt="Ultimate Video Tool launch video">
</a>

<sub>Voiced, word-timed and rendered by Ultimate Video Tool. Click to watch.</sub>

</div>

---

## What it does

You bring a voice recording, a typed script, or a link. Ultimate Video Tool:

1. **Cleans the audio.** It removes silences, "um"s and retakes, then times every word.
2. **Directs the video.** An AI director reads what is said and plans each scene, picking from 30 scene types: big numbers, charts, timelines, checklists, quotes, formulas and graphs, device mockups, route maps, cartoons, full-screen pictures and more.
3. **Finds or makes the pictures.** It uses your own media first, then colour emoji, icons and drawn clipart. With a picture model available, it draws new images.
4. **Designs the look.** Each video gets a look, colours and fonts that fit its topic. Captions are timed to the word.
5. **Adds sound.** Music follows the mood and ducks under the voice. Sound effects land on the cuts.
6. **Checks its own work.** It looks at the rendered frames, finds text that is cut off, crowded or hard to read, and the moments where viewers would scroll away, then fixes them.
7. **Hands the video to you.** Tell the director what to change in plain words, or edit any element on a multitrack timeline: position, size, timing, motion and keyframes.

**79 styles**, each with a moving preview in one gallery. Let the director choose, or pick one yourself:

| Kind | Best for |
|---|---|
| **Explainer, infographic** | Business, finance, tech, numbers and steps |
| **Reel, mixed** | Short stories, talking heads, podcasts, video essays |
| **Cartoon, storybook, stick figures, emoji** | Stories, humour and lessons, acted out |
| **Worked Proof, Kinetic Type, Product Demo, Lyric Video, Map Story** | Maths, words alone, your app's screenshots, a song, a journey |
| **66 film styles** | Chalkboard, ink wash, 80s anime, pop-up book, newsreel, pixel world and many more, every colour yours to change |

In the editor, one click adds a **text look, a motion, a cut, a graphic or a picture effect** from a library of more than 260, and your own combinations are saved beside them.

It also cuts **short clips** from long recordings, writes a **publishing kit** (title, description, hashtags, cover) and can **post** to YouTube, Meta and TikTok from a queue.

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/assets/screens/editor.png" alt="The editor: scenes on the left, live preview in the middle, the inspector on the right, and a multitrack timeline below"><br><sub><b>Editor.</b> Scenes, live preview, inspector, the assistant and a multitrack timeline.</sub></td>
<td width="50%"><img src="docs/assets/screens/new-video.png" alt="The New video page with automatic choices for language, style, director, look, music, captions and voice"><br><sub><b>New video.</b> Every choice is automatic until you change it.</sub></td>
</tr>
<tr>
<td><img src="docs/assets/screens/looks.png" alt="The Look page with looks and palettes and a live sample"><br><sub><b>Look.</b> 10 looks × 18 palettes, fonts, motion and captions, with a live preview.</sub></td>
<td><img src="docs/assets/screens/plan-review.png" alt="Reviewing the director's plan, scene by scene, before the video is made"><br><sub><b>Plan review.</b> See and change what the director decided before anything is drawn.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/screens/assistant.png" alt="The editor with Claude Code in the Assistant pane: the steps it took and its reply, with a link back to scene 2"><br><sub><b>Claude Code inside the app.</b> Ask in your own words; it works through Video Tool's own tools and shows each step.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/screens/setup.png" alt="The first launch: a wall of style films beside three choices for what this computer should do"><br><sub><b>First launch.</b> One question, one Install button; style films play while it sets itself up.</sub></td>
</tr>
</table>

## Choose who directs

The director is the AI that plans the video. One director handles a whole video, and every prompt and answer is shown in **Details → AI conversations**.

| Director | Needs |
|---|---|
| **Local AI** | [Ollama](https://ollama.com) on the server or anywhere on your network. Setup can install it and pick a model that fits your graphics card. |
| **Claude** | [Claude Code](https://claude.com/claude-code) signed in on the server or on your own computer. No API key. |
| **Codex** | The Codex CLI signed in on your computer |
| **Any API** | An Anthropic key, or any OpenAI-compatible service |
| **Rules only** | Nothing. Built-in rules make a complete video when no AI answers, and the video says so. |

**Best available** tries them in your fallback order.

## Use it from your AI assistant (MCP)

Video Tool is also an [MCP](https://modelcontextprotocol.io) server. Claude Code, Claude Desktop, Codex, Cursor, VS Code, Gemini CLI or any MCP client can create projects, plan scenes, fix transcript words, change the look, preview frames and render.

- **Settings → Use your own AI assistant** sets up each assistant with one click or one copy-paste.
- In this repository, `.mcp.json` already registers the `video-tool` server for Claude Code. Run `/vt-plan` to plan every video waiting for Claude.
- Remote assistants can use the token-protected HTTP endpoint: `vt-mcp --http --port 8766`.

## Claude Code and Codex inside the app

The editor's Assistant pane has a **Claude Code** tab next to the Director. It uses the Claude Code already signed in on your computer (no key to paste) and works on the open video through Video Tool's own tools:

- Ask for a change in your own words: it edits scenes, captions and the look, and the timeline glows where it changed. Ctrl+Z takes its change back.
- It can **write a shot**: a scene drawn as HTML and CSS with its own animation. Open it with **Edit shot** to move, resize, recolour or retype any part without touching code, or switch to **Code** to edit the HTML.
- It can draw a picture (ComfyUI), speak a line (Kokoro) and ask the small local model (Ollama) on your own computer.
- Anything other than Video Tool's tools (a shell command, a file write) asks you first, with **Deny** as the default.
- **Open in VS Code** opens the video's agent folder in your own VS Code; the extension in `client/vscode/` previews a shot beside your code.

**Codex** has a tab too when it is on your computer (the ChatGPT app brings it, or the Codex command line). It uses your own ChatGPT sign-in and the same Video Tool tools. It can look things up on the web, cannot run commands, and asks before it changes a file. Your other Codex tools and plugins stay out of these conversations.

## How it works

```text
 voice / script / link
          │
          ▼
 clean audio ─► cut silences & retakes ─► transcribe (GPU) ─► time every word
                                                                   │
                                                                   ▼
                    AI director (local AI · Claude · Codex · API · rules)
                    plans scenes, pictures, look, captions, sound
                                                                   │
                                                                   ▼
 final .mp4 ◄── render (HyperFrames) ◄── HTML composition ◄── frame & retention checks
```

It is **one app** with two parts: the **editor**, and the **engine** that does the heavy work (speech, director, voices, pictures, rendering). On first launch you say what the computer is for:

- **Everything here** (recommended): edit and make videos on one computer.
- **Edit here, make videos on another computer**: a light editor that connects to a computer on your network. Nothing large to download.
- **Make videos for other computers**: the engine runs in the background with its own small window.

## Install

### Download (recommended)

Get the installers from [Releases](https://github.com/atanuroy911/ultimate-video-tool/releases):

| Download | What it is |
|---|---|
| **Ultimate Video Tool**: `.exe` · `.AppImage` · `.deb` | The app. This is the one to install. |
| Ultimate Video Tool Server: `.exe` · `.AppImage` · `.deb` | The engine alone, for computers that already use it |
| Ultimate Video Tool Server (Rust preview): `.exe` · `.AppImage` · `.deb` | The same with a smaller window (about 6 MB while it is closed), while it is tested |
| Video Tool Engine: `.zip` · `.tar.gz` · Docker image | A headless engine for a GPU machine |

Open it, choose what the computer is for and press **Install**. It checks the graphics card and the free space, downloads what it needs into **one folder**, and offers AI programs that fit. No administrator rights are needed. To edit from another computer, give the app the first one's address and paste its key once (the server window has a **Copy key** button).

**Uninstalling** removes everything the app made: engines, models, caches, shortcuts and assistant entries. It asks only whether to keep your videos.

**Updates** come by themselves (from 0.6.0 on). The app and the server look for a newer release after they start and every few hours, download it in the background (only the changed parts once the previous version's files are on the release), and install it when you choose **Restart to update**, or the next time they quit. The app also has **Help → Check for Updates…**; the server window has an **Updates** row. The `.AppImage` updates the same way; a `.deb` is updated with your package manager.

> The installers are not code-signed yet. Windows SmartScreen shows a one-time warning: choose **More info → Run anyway**.
>
> Coming from the earlier 1.0.0 download? Install over it. That release was numbered too early and is replaced by the 0.x versions. On Linux, install a `.deb` with `sudo apt install --allow-downgrades ./<file>.deb`.

### From source

Requires Git and FFmpeg. The scripts download their own Node, Python ([uv](https://docs.astral.sh/uv/)) and dependencies into a private folder. Nothing is installed system-wide.

```powershell
# Windows
git clone https://github.com/atanuroy911/ultimate-video-tool.git
cd ultimate-video-tool
./scripts/dev-install.ps1 -Role both
```

```sh
# Linux
git clone https://github.com/atanuroy911/ultimate-video-tool.git
cd ultimate-video-tool
bash scripts/dev-install.sh --role both
```

Use `-Role client -ServerUrl http://<server>:8790` to install only the editor against a remote server. See [docs/DEVELOPMENT-INSTALL.md](docs/DEVELOPMENT-INSTALL.md) for every option.

### What hardware?

- **Editing only** is light: any 64-bit Windows or Linux computer.
- **Making videos** works without a graphics card, but slowly. Speech recognition runs on the CPU, and the director can be Claude, Codex or an API.
- **An NVIDIA card makes it fast.** It is developed and tested on a 6 GB laptop RTX 4050. Setup offers a small FLUX.2 Klein picture model sized for 6 GB cards, and larger ones for 12 GB and up. Generated video clips need a 12 GB card or 32 GB of RAM.
- **Memory comes back**: AI models run in a process of their own, which ends after three quiet minutes. The idle engine holds under 100 MB.

## Command line

Everything in the app is also a command, for scripts and agents. The app and the command line call the same code.

```sh
vt --help          # every command
vt system          # how busy the server is
vt gpu             # which graphics cards Video Tool may use
vt link <url>      # start a video from a link
vt-mcp             # run the MCP server (stdio)
```

## Repository layout

```text
client/
  studio/      the editor (React + TypeScript, Vite)
  desktop/     the app people install (Electron) and the Claude/Codex helper
server/
  vt/          the pipeline, director, API (FastAPI), CLI and MCP server (Python 3.11)
  renderer/    the HyperFrames render worker (Node)
  desktop/     the engine's setup and management window (Electron)
  desktop-rs/  the same window in Rust, a preview
  design/      styles, effects, looks, palettes, fonts, icons
  assets/      bundled music, sound effects and clipart
third_party/   vendored Apache-2.0 projects
scripts/       install, build, QA and lab scripts
tests/         repository-level tests (server tests live in server/tests)
docs/          documentation and this project's website
```

## Documentation

- [docs/README.md](docs/README.md): where to start in the docs
- [docs/STATUS.md](docs/STATUS.md) and [docs/TODO.md](docs/TODO.md): what is proven, and what is left
- [docs/dev/CODEX-HANDOFF.md](docs/dev/CODEX-HANDOFF.md): how to work in this repository
- [docs/GLOSSARY.md](docs/GLOSSARY.md): what every word in the app means
- [docs/plans/](docs/plans/): detailed designs

## Contributing

Contributions are welcome: bug reports, Bangla and English test recordings, looks and palettes, scene types, docs and code. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md). Please don't open a public issue for it.

## License

Ultimate Video Tool is released under the **[GNU Affero General Public License v3.0 or later](LICENSE)**. You may use, study, change and share it. If you distribute it, or run a modified version as a network service, you must offer your changes' source code under the same licence.

Parts of the editor timeline come from [OpenChatCut](https://github.com/0xsline/OpenChatCut) (AGPL-3.0-or-later). Bundled and downloaded components keep their own licences. Some optional models are non-commercial. See [THIRD-PARTY.md](THIRD-PARTY.md).
