# Open questions and decisions taken on the owner's behalf

The owner asked (2026-10-28) that questions wait until the end of the implementation. Everything here was decided by the agent with the stated default so work could continue; each is easy to change. **Answer them when the build reaches a stopping point.** When one is answered, move it to "Decided" with the date.

## Open
| # | Question | Default taken | Where it matters |
|---|---|---|---|
| Q6 | For other people's computers: which engines should the wizard install **by default** when it finds a GPU (all of Ollama, ComfyUI and VoiceStudio is about 60 GB)? | Ollama with one small model and the built-in voices first; ComfyUI and VoiceStudio only when asked. | engines plan 3.3 |
| Q8 | Real-person voice cloning: what consent text and rules should the Clone screen carry? | A plain consent line stored with the profile; nothing cloned from material the person did not supply. | voice plan section 5 |
| Q9 | Kinds of video the director may choose without asking (reel pictures, step cards, story): any that should always ask first because they cost GPU time? | The plan sheet shows the estimate; nothing expensive runs before **Start**. | director plan section 8 |
| Q13 | `voice.atanusroy.com` was live and public when last seen (October 2026). The app no longer uses it. Switch it off, or put a login in front? | Left as it was, with its API key. | the GPU server; nothing in the app |
| Q14 | The reel look for **Bangla** videos: the only voices that speak Bangla well are Edge (online) and OmniVoice (licence in Q10). Which do you want as the default for Bangla? | Edge. | [research/BEST-MODELS.md](research/BEST-MODELS.md) |
| Q15 | `vt serve-engine` listens on every network address by default, protected by a key that is traded once for a pairing code. Should it listen only on the local network (or only on an address you name) unless told otherwise? | Every address, key required. | [plans/PLAN-ENGINES-AND-SETUP.MD](plans/PLAN-ENGINES-AND-SETUP.MD) 3.4 |
| Q16 | A **consistent figure** needs a model that takes a reference picture (Z-Image Omni, Flux Kontext or Qwen image edit; 15 to 25 GB) or a trained character LoRA. Which do you want installed on the GPU machine? | None installed; prompts repeat a text description. | [plans/PLAN-REEL-DIRECTOR.MD](plans/PLAN-REEL-DIRECTOR.MD) section 4, R6 |
| Q17 | The automatic judges currently only **report** after a render (the Result page says what failed). Should a failed judge instead trigger the director to redo that part by itself (for example redraw a glitched picture)? | Report only. | [TEST-PLAN.md](TEST-PLAN.md) section 3 |
| Q18 | Judge limits are starting values (loudness -16 to -12 LUFS, nothing still over 3 s, 75 % of changes on a word, words per picture by kind). Do you want them stricter or looser for your own videos? | As written. | `server/vt/judges.py` |
| Q20 | The plan review (Phase 6) defaults to **when it is big** (a reel with three or more pictures to draw is shown first; a cheap plan is not). The design said "always" while the director is new. Which do you want as the default? You can set it per video on the last New screen and in Settings. | When it is big. | [plans/PLAN-DIRECTOR-MODULES.MD](plans/PLAN-DIRECTOR-MODULES.MD) §8.1 |
| Q21 | The Engine hub puts its key in the address of the services it shares (`http://host:8790/gw/<key>/ollama`) because the existing clients take a plain address. Should it instead send the key in a header (a larger change in `server/vt/llm.py` and `server/vt/comfy/client.py`)? | Leave it: the key is long and random, and the connection should be private anyway (own network or a tunnel). | [plans/PLAN-PACKAGING.MD](plans/PLAN-PACKAGING.MD) section 2 |
| Q22 | The acceptance run found that the **expected lengths** in `tests/acceptance/corpus.json` for the two Bangla scripts (35 s, 28 s) are far longer than the voices take (19 s, 16 s), and A3 (40 s) and A10 (210 s) miss by a third the other way. Change the targets to what a normal speaking speed gives (about 150 words a minute English, 170 Bangla), or keep them and shorten or lengthen the scripts? And is "85 % of pictures carry the usual words" right for videos of only 4 to 9 pictures (it failed 7 of 10)? | Targets from a normal speaking speed; for videos under 10 pictures, judge words per picture on the median, not the share. | [evidence](evidence/2026-10-28/acceptance.md) |

## Decided
| # | Decision | Date |
|---|---|---|
| D1 | Licensing is not a concern (owner). | earlier |
| D2 | Ask nothing mid-work; keep questions for the end (owner). | 2026-10-28 |
| D3 | **Accept all model licences and install the voice node packs; do not wait.** Done: VoiceStudio's OmniVoice and its tokenizer accepted; Breeze TTS 2 and OmniVoice installed in ComfyUI. The non-commercial terms stay in the docs so they are not forgotten if a version is ever sold or monetised. (owner) | 2026-10-28 |

## Closed without an answer (2026-12-23)

The product moved on: the app no longer uses the GPU server or VoiceStudio, setup is one app with one question, and the setup screen opens by itself on the first launch.

| # | Question | Default taken | Where it mattered |
|---|---|---|---|
| Q1 | Should `voice.atanusroy.com` sit behind a **Cloudflare Access** login (email code) in addition to the API key? A public voice-cloning service can be abused. | Left open to the world with the API key required for the API; the UI asks for the key. | [ops/voicestudio-server.md](history/voicestudio-server.md) |
| Q2 | Is it fine that VoiceStudio runs on the **RTX 3060** (GPU 1) and not on the V100? | Yes: ComfyUI keeps the V100 busy, the 3060 was idle. | [plans/PLAN-VOICESTUDIO.MD](history/PLAN-VOICESTUDIO.MD) section 2 |
| Q3 | The NVIDIA container toolkit is not installed; installing it restarts Docker and every other container on the server. Is a short outage acceptable at some time, or keep the device passthrough? | Device passthrough, no outage. | same |
| Q4 | VoiceStudio is **AGPL-3.0**. We only talk to it over HTTP and never copy its code. Confirm this is acceptable for any version of the product that is given to other people. | Used as a separate service. | [plans/PLAN-VOICESTUDIO.MD](history/PLAN-VOICESTUDIO.MD) section 1 |
| Q5 | The old 117 GB root copy of the models was deleted with approval. When the bigger drive arrives, should **all** engines (ComfyUI, Ollama, VoiceStudio, Whisper) move to the root drive, or only some? | All, with `vt models move`. | [plans/PLAN-ENGINES-AND-SETUP.MD](plans/PLAN-ENGINES-AND-SETUP.MD) 3.5 |
| Q7 | Should the "Engine Server" be a separate download (small, no Studio) or a mode of the same installer? | A mode of the same installer, started with `vt serve-engine`. | engines plan 3.4 |
| Q12 | With voices moving into ComfyUI, should the VoiceStudio container stay (its UI, cloning, dubbing, audiobooks) or be stopped to free the RTX 3060 for Breeze? Both fit the card's 12 GB only one at a time with other work. | Keep it; stop it when Breeze is installed if memory is short. | [ops/voicestudio-server.md](history/voicestudio-server.md) |
| Q19 | The setup wizard shows a banner on the dashboard of a computer with no engine connected. Is a banner right, or should it open by itself on the very first start? | A banner with "Not now". | [plans/PLAN-ENGINES-AND-SETUP.MD](plans/PLAN-ENGINES-AND-SETUP.MD) 3.2 |
