# Creation Studio: index for reviewers

This page is the entry point for an outside reviewer (another model or a person). It explains what the project is for, where it stands, which decisions are already made and why, what limits it works under, and which files to open. It ends with the **review brief**.

All paths are relative to the repository root unless they start with `~`.

---

## 1. Vision

**Creation Studio** is one private media studio. It makes **music** (all Google Lyria models), **voice** (Gemini and OpenAI TTS), **images** (Nano Banana) and **video scores**, and arranges them on a DAW-style timeline. Everything shares one library, one cost ledger, one CLI (`studio`) and one MCP server (`creation-studio`), so the same studio works from the browser, the shell, Claude Code and Codex.

- **First client:** *Arrivals*, an illustrated family story in `~/projects/parents`. That repo keeps the story files and calls the studio for all of its media.
- **Current big goal:** a **Synth tab**, a modular synth and DAW inside the studio. It is a **Lyria + DAW hybrid**:
  - Lyria makes textures, pads, leads and ideas; Lyria can't hold an exact grid.
  - Local synthesis makes the grid-exact parts: psytrance kick, rolling/gallop bass, hats and arps.
  - Lyria takes become audio blocks. Lyria → MIDI can drive the local synths.
- **Modular like VST:** every instrument, effect, sequencer and modulator is a self-contained module. You can add or remove it and patch it to others (audio, modulation, note/event). Macros live on a node canvas: one knob, or even one note press, can drive many parameters.
- **One arranger:** an FL-style playlist of reusable audio and MIDI pattern blocks. It has a mixer (inserts, sends/returns, groups, sidechain) and export to WAV/MP3 with quality settings, MIDI, and a project `.json`/`.zip`.
- **Where the idea comes from (the user, 2026-10-12):** the user learned software architecture, data flow and components through one connection: microservices (Netflix), React and Node behave like a modular synthesizer's CV and MIDI patching (self-contained modules, signals between them, patched freely). That is what got them into programming with AI. This DAW closes the circle: knowledge of synths taught modular software, and now modular software builds the synth. The project's rule "the song is the bus; the connections table is the patch bay" is that idea made literal. (The patch-bay review of 2026-09-30 rightly calls the analogy explanatory rather than structural for the code; as the project's origin it is central.)
- **The three first results, in order:**
  1. Psy kick + rolling bass. This slice goes through everything hard: engine, scheduler, mixer, playlist, export.
  2. Lyria + synth.
  3. The patch canvas + macros.

## 2. Where it stands (2026-10-16)

- **Studio S0–S8 are done:** Create, Judge, RealTime Studio, Voice, Images, Edit (ffmpeg timeline, sampler, Freesound), Library (search by sound, loops, audio → MIDI), Costs.
- **Synth:** Moved from the phone to an Ubuntu PC on 2026-10-11. Instruments, note editors, playlist and export are built. **The desktop workspace (the "desk", FL-style floating windows beside FL Studio) is done and is the desktop's Synth tab** (DK1–DK5 in `docs/reviews/how-it-works-2026-10-11.md`; review `docs/reviews/dk3-dk5-review.md`); the phone keeps the page. Done since: the engine tracks (the Wavetable and Psy FX with faces and Sounds; the 3D reverb's RV0 and RV1), Phase 3, the inventory lanes and the AL track (`docs/synth/plans/wavetable-psyfx-2026-10-12.md`). Module boundaries are now enforced by `test/boundaries.test.ts` (`docs/workers/briefs/soc-plan.md`). The plan is `docs/reviews/implementation-plan-2026-10-11.md`; the findings are LABS §18–§128.
  - **In the DAW today:**
    - *Engine:* a click-free render-ahead engine (shared-memory WASM, 0 dropouts). **Full modular routing** (song format 2: patches as graphs with parallel branches, feedback, keys from any track or bus, bus sends, latency compensation). **Shared live monitoring:** an armed track is heard through the whole song at about 20 ms. A light dry live path on the audio thread is an explicit option. A spectrum feed of any unit runs in the render worker. The session owns the engine, so playback continues across pages; the **patch bay** (any source to any parameter: surface controls, macros, note velocity, pitch and accent, meters, LFOs, painted shapes); songs saved with undo and versions.
    - *Instruments:* Kick v2 and Psy Bass with an **AHDSR locked to one 1/16 at the song's tempo**; **Acid** (a one-voice acid bass with our own ladder filter, accent and slide; not tuned by ear yet); the Lite Synth (two oscillators, sub, filter, six voices, 14 factory Sounds); the **FM synth** (three operators with the OPL waves, four routing depths as ports, per-modulator envelopes, pitch envelope, unison, LFO, 9 Sounds; a Flow plate that draws the routing live); the **Drum Kit** (8 pads, mute, accent); the **Sample Synth**; an audio player for takes.
    - *Sound sources:* the guided Lyria prompt designer and the **Forge** (a take → recipe → a 1/16 grab → a playable note); a kit file chopped into hits; **sample pack folders** indexed in place (a Packs tab in the picker, Fill the kit).
    - *The desk:* 32 window types (editors, Mixer, Routing, a plugin face for every module with hand-made faces for Pro EQ, Pro Filter and the instruments, including the Wavetable, panels, tools, History in 3D, the Copilot, the Glassbox, the Findings review, the Journeys console and Ears), cables drawn across the desk, and a parameter menu on every control (modulate, connect to a macro, automate). **The Copilot** turns plain words into reviewed routing edits, grounded in the surface graph (below): local Qwen3.5-9B (free, offline) or, per click, Claude Haiku 5.5 (paid, about $0.001 an ask; the CLI and MCP take `--provider cloud` / `provider: cloud` and ask before they spend). **The listener** (`studio listen`, MCP `listen_take`/`listen_diff`/`listen_region`) measures a take or song bar by bar; `studio identify` and MCP `identify_audio` match exact copies, re-encodes and excerpts against a local fingerprint index (AL2); the **Ears** window and MCP `listen_live` read a tuner, live loudness and tempo from the engine or the microphone (AL3; its Identify key is not yet bound to the index).
    - *Editors & views (the phone page):* the **playlist** (paint, move, resize, duplicate, blocks); the **piano roll** (tools, short notes, slide and accent, double tap to delete; confirmed by the user's fingers); the **drum roll** (rows = drums incl. the kick, steps off / on / accent); the Macros canvas with the shape editor; panels with Quick plates and Sounds; a mixer with live meters; effects (EQ3, Pro EQ, Pro Filter Clean+Ladder, delay, compressor, limiter, three reverbs, Vowel, Phaser, Flanger, Chorus, Shifter), each with factory presets; 186 factory Sounds (41 Wavetable and 40 Psy FX among them). Instruments added today: the Wavetable synth (87 tables, import and resample) and Psy FX with its step sequencer. Pro Filter 0.2.0 adds Comb, Formant and Phaser types.
    - *The surface graph and SAG (Track SG, 2026-10-12):* a deterministic, drift-gated graph of the DAW's declared facts (`packages/synth/surface-graph.json`, built by `packages/synth/src/node/surface/` on the dependency-free `packages/glassbox`). It packs only the relevant facts into the Copilot's prompt with a receipt, asks a question before any model call when a request names nothing real, derives each command's citations and withholds commands that cite nothing in the graph. `studio surface check | show | find | relocate` read it. SAG gives every control a stable identity so an agent can find and drive the desk (`window.__sag`, MCP `desk_*`, `studio desk`), with a geometry sweep and a gate that presses every key of every instrument. Not established: the Copilot's measured quality against the old prompt (`studio copilot eval` needs 20 or more user-written queries).
    - *Playing:* wiring mode (W), a MIDI keyboard or computer keys, the Record key with count-in, note repeat, tap tempo, MIDI learn, and recording a knob ride as automation.
    - *Export routes:* `POST /api/songs/:id/export` and the Export sheet (WAV, MP3 320, stems, MIDI, bar range, tail).
    - *Arrange and mix (2026-10-12):* playlist sections, a draggable song end (`lengthBeats`), lane mute and reorder, pattern search, adaptive snap, drum patterns from a pack's MIDI files, a kick and bass fit lamp, a modulation recorder, a real CPU readout (measured load apart from the module budget), a live reduction readout for a keyed compressor, FM ghost envelope curves, and a final -1 dBFS output guard after a master limiter (the check song had peaked at +4.5 dBFS).
    - *Export:* WAV 16, 24 or 32 float at 44.1 or 48 kHz (soxr) from the Export sheet, and a release report (loudness, true peak, range against streaming targets) in every result, in the CLI and in MCP `export_song`.
  - *DAW Waves 1 and 2 (2026-10-14 to 2026-10-16):* Wave 1 "FL, but working" (the selection bus, clip verbs, right-click, FL keys; pushed `6fe214f`) and Oracle (a grid of Lyria or local cells played live and recorded to audio, LABS §122–§125). **Wave 2 "arrange by hand"** (merged locally, not pushed; plan `docs/synth/plans/daw-wave2-2026-10-15.md`): time ranges with six range verbs on the playlist and the roll, audio dropped onto the playlist (measured by DSP, stretched to the song tempo, Bake to tempo), humming into the roll, song templates, counted refusals, a 10 ms monitor floor on the PC (LABS §126). Reviewed by Grok (`docs/reviews/grok-wave2-2026-10-16.md`).
  - *The plugin track:* `../psy-bass` (a separate local repo) builds the Psy Bass as VST3/CLAP; its face is the studio's own React face bundled by `packages/plugin-ui` (`npm run build:vst`) over `docs/design/plugin-webview-protocol.md`. It loads in FL Studio; the face's first real check waits for a Windows 11 VM (WebView2 does not paint under Wine).
  - **Verified how:** about 4,000 tests pass across the synth, DSP, plugin-ui, page, desk, server, CLI and MCP suites (the coordinator's runs on each merge, 2026-10-12; not re-counted since: unverified) (goldens per module, determinism across chunk sizes, no-jump tests, contract tests), typecheck clean, headless browser checks, one paid end-to-end Generate → Forge → Grab, and user listening tests (`profilter-sweep.wav` approved 2026-10-11). `studio licence-audit --profile sellable` passes.
  - **How it is built:** the main session coordinates (contracts, briefs, review, tests, merges, docs); workers are Sonnet subagents, `codex exec`, `grok` and `agy` (`docs/workers/`). The architecture rule is **the song is the bus; the connections table is the patch bay** (see `CLAUDE.md`).
  - **The yardstick** (PLAN.md): four gaps to a full production app for psytrance producers: arrangement (the playlist, built), export (built), synths (FM done, wavetables/Wob planned), a production-quality effects rack (Pro EQ and Pro Filter Stage A done). The test is one full song exported from the app.
  - **Since 2026-10-01:** the playlist, wiring mode, Pro EQ in the DAW, engine-owned control/macro cables (B21), Lite Synth Sounds, FM synth, Pro Filter Stage A, and export. `HANDOFF.md` has the current state.
  - **Next (2026-10-16):** push Wave 2 after the user's real-Chrome check, Wave 2b, G06 ("Back to Insanity" made by hand), then the Psy Bass VST; `HANDOFF.md` has the list. Earlier next items, still open: RV2 to RV4 after the user's ear on RV1; Perc, Psy FX and Drive HQ CPU; Chrome checks of today's UI; 20 user-written Copilot queries; the yardstick (one song made, exported and opened in FL Studio). Done today beyond the faces: freeze, modulators anywhere, bus latency, insert taps, time-stretch, the Pro Compressor, Perc, Drive (Eco/HQ), Pro EQ listen, the voice feed.
- **Built so far for the synth:** `packages/synth/` (the pure core: schemas incl. `sound.ts` and `bay.ts`, commands with inverses, the engine with native units, the bay runtime, the transport, sing-to-notes, MIDI; server parts in `src/node/`), `packages/synth-dsp/` (Faust sources, a build that records imports, CPU, latency and licence per module, a licence scanner, audition scripts), `apps/web/src/pages/Synth/` (the tab), `apps/web/public/{wam,kits,sounds}/` (modules, the starter kit, factory Sounds), the server routes for songs, samples, Sounds, kits, sample packs and the agent bridge, the design sources in `docs/synth/design/`, and the reviews in `docs/synth/reviews/`.

## 3. Hard constraints (read before suggesting anything)

- **Device:** Ubuntu 26.04 PC (Ryzen 7 5800XT, 16 threads, 15 GB RAM, RTX 3060; migrated 2026-10-11). Repos in `~/Desktop/codex/my_project/`. The phone is a future target as a light version.
- **Resource management:**
  - Run one studio server at a time (port 5174; workers use separate ports like 519x).
  - Heavy jobs remain serialized; do not run multiple full test suites concurrently.
  - Faust compiles run one at a time.
  - Suggestions that need Docker, native builds, or big ML models need explicit approval.
- **Node 22 through `tsx`, npm 10+, ffmpeg 8** (rubberband, ebur128 and more).
  - Python helpers run through `uv` and are optional: PyMusicLooper, Basic Pitch on onnxruntime.
- **Money:**
  - Never spend without the user's click. Judging, describing and analysing never trigger a new generation.
  - There is a daily budget and a confirm threshold.
- **Truth split:** measured numbers (key, BPM, loudness) come from DSP, never from Gemini. Gemini judges qualities only.
- **Privacy and security:**
  - Every cloud call uses `store: false`.
  - Keys live in the git-ignored `.env` and never reach the browser.
  - The server is loopback-only unless `STUDIO_TOKEN` is set.
  - Family likenesses are handled with care: never clone a relative's voice or face.
- **Licences:**
  - SAG-synth code reused here keeps Apache-2.0 headers and NOTICE.
  - faustwasm and faust2wam are LGPL-3.0, shipped as separate unmodified or attributed files.
  - Samples must be CC0/CC-BY. Samples From Mars and Looperman are excluded by their terms.

## 4. Decisions already made, and why

| Decision | Why | Where |
|---|---|---|
| Faust for DSP, compiled to WASM ahead of time, output committed | Best DSP library (Zita/Dattorro reverbs, Moog/diode filters, tubes); the phone compiles in 1–2 s at under 210 MB, but builds should never depend on it | `packages/synth-dsp/`, LABS.md §18 |
| **Our shared-memory engine instead of one WAM2 node per module** | Chrome on arm64 allows only about 7–14 WASM memories per page, and each Faust node needs one. The engine instantiates each module type once in **one** memory; each voice or effect is a region of it. 114 instances ran with bit-identical offline renders. WAM2 stays an optional adapter for outside plugins | `packages/synth-dsp/runtime/engine-core.js`, LABS.md §18 |
| **Render-ahead playback on Workers** (SharedArrayBuffer ring, audio thread only copies) | On the phone the limit is the 2.7 ms audio-thread deadline, not total CPU: 12 voices + 6 reverbs render at 2.4× real time offline but glitched live. Render-ahead played it well on the phone. Needs COOP/COEP (currently only for `/synth-spike*` and `/wam/*`) | `runtime/render-worker.js`, `runtime/ra-player-processor.js`, LABS.md §19 |
| Live-played notes on the audio-thread engine; sequenced playback rendered ahead | Low latency where it matters, headroom everywhere else | `docs/synth/PLAN.md` → Audio |
| Offline export runs the same engine core | Export matches what you heard; deterministic, hashable renders | `runtime/engine-core.js`, spike "Render twice" |
| One zod edit list per arrangement (Edit tab), rendered by ffmpeg | One source of truth; cached by hash | `packages/edit/src/schema.ts`, LABS.md §17 |
| The Synth playlist is *the* arranger; the Edit tab stays for quick audio edits | No two competing timelines | `docs/synth/PLAN.md` → User decisions |
| Order: psy kick + bass → Lyria + synth → patch canvas | The first slice proves the hard parts; the canvas is built last, on real modules | `docs/synth/PLAN.md` → Recommended order |

## 5. Known open problems

- **CPU per voice:** PsyBass costs 2.5% of a core per voice, because its Moog filter calls `tan` through a JS import twice per sample. A TPT filter with a Padé `tan` measured 2.8× cheaper; it goes into M3 after a listening check.
- **Android pauses the render Worker** for seconds at a time (seen on the phone: one second at 9.6× load); phone-specific pause handling waits until the light phone version.
- **One instance can't be split across Workers yet**, so 2–3 Workers didn't beat 1 in tests.
- **COOP/COEP app-wide** (M4) has to be checked against everything the app loads.
- **Engine-wide Eco/HQ quality modes** remain open (Drive has its own Eco/HQ switch, LABS §102); the live-vs-offline bit-identity test is done (LABS §62/§63).

## 6. File map

### Read first
| File | What it is |
|---|---|
| `index.md` | This page |
| `CLAUDE.md` | Working rules for AI agents in this repo (environment, commands, rules) |
| `README.md` | Features, setup, CLI/MCP usage, presets |
| `docs/glassbox/README.md` | **The glassbox method**, how this project is built with AI: declare (SAG ids, the declared surface), locate (Playwright geometry), act (the dev seam), trace (journeys and the collaborative report), and why it maps onto a modular synth. `workflow.md` is the reusable recipe, `contracts.md` the formats |
| `docs/chromium-SAG-browser-research.md` | Research: is a browser with SAG built in doable? (Yes, starting with an extension and a native-messaging bridge, not a fork) |
| `HANDOFF.md` | Where the work stands now: phase table, next steps, what is unverified, decisions |
| `docs/synth/plans/` | The wave plans: `daw-wave1-2026-10-14.md`, `daw-wave2-2026-10-15.md`, `oracle-2026-10-13.md`, `wavetable-psyfx-2026-10-12.md` |
| `docs/reviews/` | Reviews by Astra, Grok and Terra after each wave, and worker reports; `docs-audit-2026-10-16.md` lists what the docs got wrong that day |
| `docs/design/plugin-webview-protocol.md` | How a plugin face talks to a CLAP/VST3 plugin through a webview (v1) |
| `docs/synth/PLAN.md` | **The approved Synth plan:** user decisions, architecture, song model, module list, milestones M0–M12, risks, verification |
| `LABS.md` | 128 findings: Lyria behaviour, safety filter, judge, RealTime, memory (§1–§17); the Synth engine, modules, the bridge, the patch bay, Sounds, Acid, Pro EQ, the FM synth, B21, Pro Filter, the graph engine, live monitoring, the analysis feed, the FX0 effects, the local models, the Wavetable, Psy FX, the reverb baselines, the desk's SAG identities, the surface graph and the grounded Copilot, the Psy FX sequencer, the Wavetable face and the keys gate, local fingerprints, the Psy FX face and its optimisation, the output guard, live ears, the CPU readout, Pro Filter B+, freeze, the Pro Compressor, insert taps, Perc, bus latency, the waveform feed, Drive, the FX wave, Psy Bass 0.4.0, the Wavetable W1–W5, the Chain Canvas, Polish, the stretch guard, freeze identity, Oracle C2, key-to-sound latency (§124, §126) and the GPU smoke (§125) (§18–§128) |
| `architecture.mmd` (+ `.svg`/`.png`) | How the packages, server, web app, cloud APIs, data folder and the parents repo connect |

### Synth research (the background to the plan)
| File | Covers |
|---|---|
| `docs/synth/research/research-engine-stack.md` | Engine options (WAM2, Faust, Tone.js, openDAW, Elementary, Csound…), render and offline strategy, recommendation |
| `docs/synth/research/research-lyria-hybrid.md` | Why Lyria can't hold a grid, stretching/looping Lyria takes, Lyria → MIDI |
| `docs/synth/research/research-sag-synth.md` | What to reuse from the older SAG-synth project |
| `docs/synth/research/research-ui-samples.md` | Mobile DAW UI patterns, touch controls, sample sources and licences |

### Synth code (M1 spike, becomes M2–M3)
| File | Role |
|---|---|
| `packages/synth-dsp/dsp/{kick,psybass,litesynth,acid,fm,zita,space,room,eq3,proeq,profilter,delay,comp,limiter,vowel,phaser,flanger,chorus,shifter,blend,utility,crossover,mix}.dsp` (+ `fm.lib`, `vowel.lib`, `modfx.lib`, `mfilter.lib`) | Faust modules (kick v2, Psy Bass v2 with the tempo-locked AHDSR, the Lite Synth, Acid, the FM synth with its shared voice library, effects); each with a `descriptor.json` of measured facts under `apps/web/public/wam/<id>/` |
| `packages/synth/src/engine/{core,compile,events,sampler,samplesynth,modulators,bay,convert}.ts` | The engine: shared-memory core, graph compiler, note/duck events, the Drum Kit and Sample Synth native units, LFO/envelope-follower/random, the patch-bay runtime and the shared converter |
| `packages/synth/src/schema/{song,patch,sound,bay}.ts` | The song format, patches, Sounds (presets), the patch bay (`connections`, `surface`) |
| `apps/web/src/pages/Synth/` | The Synth tab: Rack, panels, Drum Kit, mixer, Track FX, Macros tab, Sound sheet, picker, magic recipe, bridge client |
| `apps/web/src/desk/` | The desk: the window registry and commands, one file of window bodies per lane (`windows/`), `PluginFrame`, the cable layer, History, the Copilot; `glassbox/` and `findings/` (the graph window and the admission review), `sag/` (identities, find, open, act, geometry, the keys gate) |
| `packages/glassbox/` | The generic glassbox core: strict declare, integrity, canonical dump, FTS5, rank fusion, the evidence and citation gates. No dependencies; `INVARIANTS.md` maps each invariant to its test |
| `packages/synth/src/node/surface/`, `packages/synth/surface-graph.json` | The DAW's surface graph: schema, extract, `findings.json`, retrieve, pack, overlay, gate, cite, SAG join, the Copilot evaluation harness; the committed graph (regenerated on purpose with `UPDATE_SURFACE_GRAPH=1`) |
| `packages/core/src/anthropic.ts`, `copilot-cloud.ts` | Claude Haiku 5.5 for the Copilot's paid option (ledger-billed, key server-only); the estimate-then-confirm helpers the CLI and MCP share |
| `packages/analysis/src/{fingerprint,live}/`, `apps/web/src/desk/ears/` | Fingerprints and `identify` (AL2); the live DSP and the Ears window (AL3) |
| `packages/synth/src/node/{export,fit}.ts` | Export with its options and release report; the kick and bass fit measurement |
| `packages/director/` | The console director: journeys stitched from reporters' stages, the collaborative report; the Journeys window and SAG use it |
| `apps/web/scripts/{sag-geometry,keys-gate}.ts` | Browser sweeps run by the coordinator: every control measured and hit-tested; every key of every instrument pressed and judged |
| `packages/gpu/`, `packages/faust-compiler/` | The GPU broker (Oracle cells, Demucs stems, one GPU owner) and the Faust compiler process the Chain Canvas uses |
| `apps/server/src/{conform,templates}.ts` | POST-only tempo conform and Bake to tempo; the user's song templates |
| `packages/plugin-ui/` | The plugin family: layouts as data, ParamBridge v1 and its contract, the kit, AutoFace, the hand-made faces; it never imports the web app (a boundary test), so the same faces can run in a VST later |
| `docs/synth/reviews/patch-bay-review-2026-09-30.md`, `skill-definition-2026-09-30.md` | The connection model against prior art (libmapper, Bitwig, CLAP/VST3…); the skill behind it, made repeatable |
| `packages/synth-dsp/scripts/build.ts` | Compiles each module (hash-skipped) and copies the runtime to `apps/web/public/wam/` |
| `packages/synth-dsp/runtime/engine-core.js` | **The engine:** shared memory, voice allocation, sleeping voices, sample-accurate events, effect chain |
| `packages/synth-dsp/runtime/engine-processor.js` | Engine on the audio thread (live input) |
| `packages/synth-dsp/runtime/render-worker.js`, `ra-player-processor.js` | Render-ahead Workers + ring-buffer player |
| `packages/synth-dsp/runtime/engine.js` | Main-thread API: `createEngine`, `createRenderAhead` |
| `packages/synth-dsp/runtime/faust-wam.js` | Optional WAM2 adapter (adapted from faust2wam, LGPL-3.0) |
| `apps/web/public/synth-spike.html`, `synth-spike-pattern.js` | Spike page: backends, buffer and worker settings, stress, offline determinism, WASM memory check |

### Studio code (existing)
| Path | Role |
|---|---|
| `packages/core/src/` | Config, SQLite library, cost ledger, ffmpeg helpers, presets, model registry |
| `packages/prompt/src/` | Brief → prompt, lint, rewrite, `generateSmart` |
| `packages/analysis/src/` | essentia.js + ffmpeg measurements, Python helpers |
| `packages/labs/src/` | Judge, describe, search by sound, video scoring, loops, RealTime |
| `packages/edit/src/` | Edit-list schema, ffmpeg render compiler, sampler, Freesound |
| `packages/voice/src/`, `packages/image/src/` | Voice and image pipelines (moved from the parents repo) |
| `packages/cli/src/`, `packages/mcp/src/` | `studio` CLI and the MCP server |
| `apps/server/src/app.ts` (+ `index.ts`, the listener; `origin-guard.ts`) | Hono API; refuses calls from other websites; serves the built web app; COOP/COEP scoping |
| `apps/web/src/` | React 19 + Vite PWA; pages in `pages/`, tokens in `styles.css` |
| `presets/*.yaml` | Cue packs |
| `packages/*/test/*.test.ts` | vitest suites |

### Outside this repo (may not be readable from a sandbox)
- `~/projects/SAG-synth`: the earlier synth prototype, inspiration and code to port. See `ROADMAP.md`, `arch/`, `design/`.
- `~/projects/parents`: the Arrivals story repo, the first client.

### Do not read or touch
- `.env` and any key file.
- `~/creation-studio-data` (the private library).
- `story/refs/` in the parents repo (family reference images).

---

## 7. Review brief

You are reviewing a project that has a finished studio, an approved plan for a modular Synth tab, and a working engine spike. **Read-only:**
- Do not edit files.
- Do not install packages.
- Do not call paid APIs or start servers or Chrome without authorization.

Read §1–6 above, then `docs/synth/PLAN.md`, `LABS.md`, the four research reports and the synth runtime files. Open other files as needed.

Find what we have **missed or could do better**, across the whole plan and the roadmap beyond it:

1. **Gaps:** things the plan needs but doesn't mention. Examples of the kind: tempo changes and automation lanes, latency compensation, undo across engine state, song-format migration, crash recovery, accessibility, tests we lack.
2. **Architecture risks:** in the shared-memory engine and render-ahead design (parameter changes while rendering ahead, seek and loop, live input mixed with render-ahead, Worker pauses on Android, determinism, memory growth, splitting instances across Workers).
3. **Optimisations:** CPU efficiency (DSP, WASM, SIMD, control rate, voice management), memory, bundle size, battery.
4. **Upgrades and enhancements:** libraries, techniques or features that fit the constraints in §3 and the vision in §1, including better use of Lyria (RealTime, Lyria → MIDI, stems), sound quality, workflow, and the MCP/CLI side.
5. **Order and scope:** milestones that should be split, merged, reordered or cut; the smallest path to each of the three first results.
6. **Anything that contradicts** a constraint in §3 or a decision in §4. Say so if you think a decision is wrong, with evidence.
7. **Killer features we haven't thought of:** a few bold upgrades that would make this a real **AI-integrated DAW that produces high-quality, release-grade music**, not a toy. Think about what only this combination can do (Lyria + Gemini judge/describe + DSP analysis + local synth engine + one library + MCP, so Claude and Codex can drive the studio). For each one, give the user value, a rough design on our stack, and the cost in effort and in API money.
8. **New ways to use Lyria:** integrations beyond "generate a take, drop it in as an audio block". For example: RealTime steered by the song's own sections or macros, prompts made from the arrangement, Lyria as a texture or fill generator locked to the grid, call-and-response with the local synths, using takes as sample sources, iterating with the judge. Check them against what LABS.md says Lyria can and can't do (weak adherence, length not controllable by prompt, no pseudo-stems), and say which ideas survive those limits.
9. **Sound quality:** what stands between the current design and professional-sounding output (mixing and mastering chain, loudness targets, oversampling, dither, sample-rate handling, reference-track matching), and the cheapest steps.

**Output format:** one Markdown report.
- **Top 10**: the ten most valuable points, ranked.
- **Then sections 1–9**, one entry per finding, each with:
  - **What:** the gap or idea, one or two sentences.
  - **Why it matters:** the concrete failure or benefit.
  - **Where:** the file or section it touches.
  - **Suggestion:** what to do, sized S/M/L.
  - **Confidence:** high/medium/low. Mark guesses as guesses and cite files or sources for claims.
- Skip generic advice that ignores the constraints. Twenty to thirty sharp findings beat a hundred vague ones; for sections 7–8 aim for 3–6 strong ideas each.

### How to run this review

```bash
cd ~/Desktop/codex/my_project/creation-studio
codex exec --model gpt-6-astra -s read-only --ephemeral \
  -o docs/synth/reviews/astra-$(date +%F).md \
  "Read index.md and carry out its Review brief (section 7). Your final message is the full report."
```

The report lands in `docs/synth/reviews/`. Findings that we accept go into `docs/synth/PLAN.md`, or into `LABS.md` if they are experiment results.
