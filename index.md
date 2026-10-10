# Creation Studio: index for reviewers

This page is the entry point for an outside reviewer (another model or a person). It explains what the project is for, where it stands, which decisions are already made and why, what limits it works under, and which files to open. It ends with the **review brief**.

All paths are relative to the repository root unless they start with `~`.

---

## 1. Vision

**Creation Studio** is one private, phone-first media studio. It makes **music** (all Google Lyria models), **voice** (Gemini and OpenAI TTS), **images** (Nano Banana) and **video scores**, and arranges them on a DAW-style timeline. Everything shares one library, one cost ledger, one CLI (`studio`) and one MCP server (`creation-studio`), so the same studio works from the browser, the shell, Claude Code and Codex.

- **First client:** *Arrivals*, an illustrated family story in `~/projects/parents`. That repo keeps the story files and calls the studio for all of its media.
- **Current big goal:** a **Synth tab**, a modular synth and DAW inside the studio. It is a **Lyria + DAW hybrid**:
  - Lyria makes textures, pads, leads and ideas; Lyria can't hold an exact grid.
  - Local synthesis makes the grid-exact parts: psytrance kick, rolling/gallop bass, hats and arps.
  - Lyria takes become audio blocks. Lyria → MIDI can drive the local synths.
- **Modular like VST:** every instrument, effect, sequencer and modulator is a self-contained module. You can add or remove it and patch it to others (audio, modulation, note/event). Macros live on a node canvas: one knob, or even one note press, can drive many parameters.
- **One arranger:** an FL-style playlist of reusable audio and MIDI pattern blocks. It has a mixer (inserts, sends/returns, groups, sidechain) and export to WAV/MP3 with quality settings, MIDI, and a project `.json`/`.zip`.
- **The three first results, in order:**
  1. Psy kick + rolling bass. This slice goes through everything hard: engine, scheduler, mixer, playlist, export.
  2. Lyria + synth.
  3. The patch canvas + macros.

## 2. Where it stands (2026-10-10)

- **Studio S0–S8 are done:** Create, Judge, RealTime Studio, Voice, Images, Edit (ffmpeg timeline, sampler, Freesound), Library (search by sound, loops, audio → MIDI), Costs.
- **Synth: phase P1 (foundation) is closed; phase P2 (the Lite phone version) has its instruments and its note editors, and lacks arrangement and export.** The plan is `docs/synth/PLAN.md`; the findings are LABS §18–§51.
  - **On the phone today:**
    - *Engine:* a click-free render-ahead engine (shared-memory WASM, 0 dropouts); a **live input path** (the armed track's instrument on the audio thread: a played note answers within one audio block); the **patch bay** (any source to any parameter: surface controls, macros, note velocity, pitch and accent, meters, LFOs, painted shapes); songs saved with undo and versions.
    - *Instruments:* Kick v2 and Psy Bass with an **AHDSR locked to one 1/16 at the song's tempo**; **Acid** (a one-voice acid bass with our own ladder filter, accent and slide; not tuned by ear yet); the Lite Synth (two oscillators, sub, filter, six voices, 14 factory Sounds); the **FM synth** (three operators with the OPL waves, four routing depths as ports, per-modulator envelopes, pitch envelope, unison, LFO, 9 Sounds; a Flow plate that draws the routing live); the **Drum Kit** (8 pads, mute, accent); the **Sample Synth**; an audio player for takes.
    - *Sound sources:* the guided Lyria prompt designer and the **Forge** (a take → recipe → a 1/16 grab → a playable note); a kit file chopped into hits; **sample pack folders** indexed in place (a Packs tab in the picker, Fill the kit).
    - *Editors:* the **piano roll** (tools, short notes, slide and accent, double tap to delete; confirmed by the user's fingers); the **drum roll** (rows = drums incl. the kick, steps off / on / accent); the Macros canvas with the shape editor; panels with Quick plates and Sounds; a Lite mixer with live meters; effects (EQ3, delay, compressor, limiter, three reverbs).
    - *Built in the engine, not yet wired to the page:* recording played notes, note repeat, tap tempo, MIDI file import (for pack patterns), MIDI input parsing.
  - **Verified how:** 2,370 tests (2026-10-10) (goldens per module, determinism across chunk sizes, no-jump tests, contract tests), typecheck, headless-Chrome checks of the merged views at 412 × 900, one paid end-to-end Generate → Forge → Grab, and the user's own phone tests. `studio licence-audit --profile sellable` passes.
  - **How it is built:** the main Claude session coordinates (contracts, briefs, review, tests, merges, docs); two Sonnet workers implement in git worktrees (A: engine and sound; B: app and UI). The architecture rule is **the song is the bus; the connections table is the patch bay** (see `CLAUDE.md`).
  - **The yardstick** (PLAN.md): four gaps to a full mobile production app for psytrance producers: arrangement (the playlist), export, synths (FM, wavetables, more Sounds), a production-quality effects rack. The test is one full song exported from the app.
  - **Since 2026-10-01:** the playlist, wiring mode, the Pro EQ in the DAW, the engine owning control and macro cables (B21), the Lite Synth Sounds and the FM synth. `HANDOFF.md` has the current state.
  - **Next:** the Pro Filter and the export button (Codex), then cycle step 3 (keys, recording, finger drumming, tap tempo, Web MIDI, pack MIDI patterns into the drum roll), step 4 (the Patch view), the playlist and export: the "first result". Then PC day (Windows + WSL2, the Python stack, the FL Studio MCP experiment).
- **Built so far for the synth:** `packages/synth/` (the pure core: schemas incl. `sound.ts` and `bay.ts`, commands with inverses, the engine with native units, the bay runtime, the transport, sing-to-notes, MIDI; server parts in `src/node/`), `packages/synth-dsp/` (Faust sources, a build that records imports, CPU, latency and licence per module, a licence scanner, audition scripts), `apps/web/src/pages/Synth/` (the tab), `apps/web/public/{wam,kits,sounds}/` (modules, the starter kit, factory Sounds), the server routes for songs, samples, Sounds, kits, sample packs and the agent bridge, the design sources in `docs/synth/design/`, and the reviews in `docs/synth/reviews/`.

## 3. Hard constraints (read before suggesting anything)

- **Device:** an Android phone. The studio runs in Termux → proot Ubuntu, arm64, **3.5 GB RAM** shared with everything else. The UI is phone Chrome at 412 px wide.
- **Memory is the ceiling:**
  - Run one studio server at a time.
  - Never run several servers plus headless Chrome together; Termux has been killed for it.
  - Faust compiles run one at a time.
  - Suggestions that need Docker, native builds, big ML models or desktop tooling don't fit.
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
- **Android pauses the render Worker** for seconds at a time (seen on the phone: one second at 9.6× load). Planned response: a bigger ahead buffer while only playing, an "audio lost" indicator, and Freeze.
- **One instance can't be split across Workers yet**, so 2–3 Workers didn't beat 1 in tests.
- **COOP/COEP app-wide** (M4) has to be checked against everything the app loads.
- **Eco/HQ quality modes** and the live-vs-offline golden test are still to do.

## 6. File map

### Read first
| File | What it is |
|---|---|
| `index.md` | This page |
| `CLAUDE.md` | Working rules for AI agents in this repo (environment, commands, rules) |
| `README.md` | Features, setup, CLI/MCP usage, presets |
| `docs/synth/PLAN.md` | **The approved Synth plan:** user decisions, architecture, song model, module list, milestones M0–M12, risks, verification |
| `LABS.md` | 61 findings: Lyria behaviour, safety filter, judge, RealTime, memory (§1–§17); the Synth engine, modules, the bridge, the patch bay, Sounds, Acid, Pro EQ and the FM synth (§18–§61) |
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
| `packages/synth-dsp/dsp/{kick,psybass,litesynth,acid,fm,zita,space,room,eq3,proeq,delay,comp,limiter,vowel}.dsp` (+ `fm.lib`) | Faust modules (kick v2, Psy Bass v2 with the tempo-locked AHDSR, the Lite Synth, Acid, the FM synth with its shared voice library, effects); each with a `descriptor.json` of measured facts under `apps/web/public/wam/<id>/` |
| `packages/synth/src/engine/{core,compile,events,sampler,samplesynth,modulators,bay,convert}.ts` | The engine: shared-memory core, graph compiler, note/duck events, the Drum Kit and Sample Synth native units, LFO/envelope-follower/random, the patch-bay runtime and the shared converter |
| `packages/synth/src/schema/{song,patch,sound,bay}.ts` | The song format, patches, Sounds (presets), the patch bay (`connections`, `surface`) |
| `apps/web/src/pages/Synth/` | The Synth tab: Rack, panels, Drum Kit, mixer, Track FX, Macros tab, Sound sheet, picker, magic recipe, bridge client |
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
- Do not call paid APIs or start servers or Chrome (the phone's memory can't take it).

Read §1–6 above, then `docs/synth/PLAN.md`, `LABS.md`, the four research reports and the synth runtime files. Open other files as needed.

Find what we have **missed or could do better**, across the whole plan and the roadmap beyond it:

1. **Gaps:** things the plan needs but doesn't mention. Examples of the kind: tempo changes and automation lanes, latency compensation, undo across engine state, song-format migration, crash recovery, accessibility, tests we lack.
2. **Architecture risks:** in the shared-memory engine and render-ahead design (parameter changes while rendering ahead, seek and loop, live input mixed with render-ahead, Worker pauses on Android, determinism, memory growth, splitting instances across Workers).
3. **Optimisations:** CPU on the phone (DSP, WASM, SIMD, control rate, voice management), memory, bundle size, battery.
4. **Upgrades and enhancements:** libraries, techniques or features that fit the constraints in §3 and the vision in §1, including better use of Lyria (RealTime, Lyria → MIDI, stems), sound quality, workflow, and the MCP/CLI side.
5. **Order and scope:** milestones that should be split, merged, reordered or cut; the smallest path to each of the three first results.
6. **Anything that contradicts** a constraint in §3 or a decision in §4. Say so if you think a decision is wrong, with evidence.
7. **Killer features we haven't thought of:** a few bold upgrades that would make this a real **AI-integrated DAW that produces high-quality, release-grade music**, not a toy. Think about what only this combination can do (Lyria + Gemini judge/describe + DSP analysis + local synth engine + one library + MCP, so Claude and Codex can drive the studio). For each one, give the user value, a rough design on our stack, and the cost in effort and in API money.
8. **New ways to use Lyria:** integrations beyond "generate a take, drop it in as an audio block". For example: RealTime steered by the song's own sections or macros, prompts made from the arrangement, Lyria as a texture or fill generator locked to the grid, call-and-response with the local synths, using takes as sample sources, iterating with the judge. Check them against what LABS.md says Lyria can and can't do (weak adherence, length not controllable by prompt, no pseudo-stems), and say which ideas survive those limits.
9. **Sound quality:** what stands between the current design and professional-sounding output (mixing and mastering chain, loudness targets, oversampling, dither, sample-rate handling, reference-track matching), and the cheapest steps on this phone.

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
cd ~/projects/creation-studio
codex exec --model gpt-6-astra -s read-only --ephemeral \
  -o docs/synth/reviews/astra-$(date +%F).md \
  "Read index.md and carry out its Review brief (section 7). Your final message is the full report."
```

The report lands in `docs/synth/reviews/`. Findings that we accept go into `docs/synth/PLAN.md`, or into `LABS.md` if they are experiment results.
