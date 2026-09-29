# Plan: Synth tab, a modular synth and DAW in Creation Studio (Faust + shared-memory engine)

## Context

Creation Studio (`~/projects/creation-studio`, S0–S8 done and pushed) makes music with Lyria, voices, images, and has an ffmpeg Edit timeline. Lyria can't hold an exact grid (LABS.md; research 2026-09-29), so grid-exact parts (kick, psytrance rolling/gallop bass, hats, arps) must be synthesised locally, and Lyria takes become audio blocks. The author wants a **Lyria + DAW hybrid** built **modular-synth / VST style**: every instrument, effect, sequencer and modulator is a self-contained module that can be added, removed and patched.

**User decisions (2026-09-29):**
- Engine: **WAM2 plugin contract + Faust DSP** + a thin host of our own.
  - **Changed after the M1 spike (2026-09-29, user agreed):** Chrome on the phone allows only a handful of WASM memories per page, so one WAM2 node per module cannot hold a song. Modules now run in **our shared-memory engine** (`EngineCore`: every Faust module type is instantiated once in one WASM memory, each voice or effect is a region of it), with **render-ahead Workers** for playback. Each module stays self-contained, with a descriptor, ports and parameters. WAM2 is kept only as an optional adapter for outside plugins. See LABS.md §18–19.
- A new **Synth** tab inside Creation Studio.
- **Better-quality effects with many parameters:** clean, configurable reverb; better distortion; delay. Heavy effects get **quality modes**: Eco for live playback on the phone, HQ used automatically for export.
- A **mixer** with volume, pan, insert FX, sends/returns and groups, for real routing.
- An **FL-style playlist** song builder: reusable audio blocks and piano-roll MIDI pattern blocks, placed many times on free lanes.
  - It is **the one arranger**. The Edit tab stays for quick audio edits, and its renders become audio blocks.
- **Save and export:** full song state with autosave and versions. Export:
  - Mixdown **WAV + MP3 with quality settings**
  - **MIDI** file
  - **Project** `.json` / `.zip`
  - No stems.
- **Input:**
  - Touch piano roll and step grid
  - On-screen keyboard and XY pad
  - USB/Bluetooth MIDI keyboard
  - Lyria → MIDI
- **Reuse from SAG-synth, each part made modular:** envelope, drive, duck, note scheduler, psy patterns, and the Knob, EnvelopeCurve, XYPad and PianoRoll controls (Apache-2.0 headers + NOTICE).
- **SAG-synth:** git + push to GitHub **and** the encrypted backup, before anything is copied.
- **Order of the three first results:** psy kick + rolling bass, then Lyria + synth, then the patch canvas. This order is recommended below, and the user asked for the right order.

Research reports (scratchpad): `research-engine-stack.md`, `research-ui-samples.md`, `research-lyria-hybrid.md`, `research-sag-synth.md`.

## Recommended order, and why

1. **Psy kick + rolling bass first.** This is a vertical slice through everything that is hard: module contract, Faust WASM on the phone, scheduler, mixer, playlist, offline render and export. You can hear it and judge it. Modules exist from day one, shown in the simple Rack view.
2. **Lyria + synth second.** It needs the playlist, audio blocks and tempo sync from step 1, and it adds stretching, loops and Lyria → MIDI.
3. **Patch canvas + macros third.** The canvas is a second view of the same patch graph. Built last, it gets the real modules, ports and parameters rather than mock-ups. Nothing about the modular design is postponed: only the canvas UI is.

## Architecture

**Packages**
- **`packages/synth`** (isomorphic)
  - `src/schema/` holds the zod schemas, shared by web, server, CLI and MCP:
    - `patch.ts`: `nodes[{id, module{id,version}, state{params,data}, pos?}]`, `edges[{kind: audio|event|mod, from{node,port}, to{node,port|param}, depth?, curve?}]`, `macros[{id, name, value, targets[{node,param,min,max,curve}]}]`, `seed`.
    - `song.ts`, `mixer.ts`, `migrate.ts` (schemaVersion).
  - `src/registry.ts`: module descriptors (ports, parameters with ranges, units and curves, category, `quality: eco|hq` support).
  - `src/events/`: event generators as pure functions of `(window, state, seed)`, so live and offline run the same code: arpeggiator, step sequencer, Psy Bass Pattern, piano-roll playback, Event Router.
  - `src/core/`: SAG ports: `ahdsr.ts`, `duck.ts`, `schedule.ts`, `seq-voices.ts` + `allocate.ts`, `patterns/psy.ts`, `scale.ts`, `param-coalescer.ts`, `wav.ts` (extended to 16/24/32f), `export.ts`, `history.ts`.
  - `src/unroll.ts` (song → per-channel events), `src/rng.ts` (seeded), `src/midi.ts` (`@tonejs/midi`).
  - `src/host/` (DOM): `engine-graph.ts` (song → EngineCore graph: instances, routing, params), `transport.ts` (render-ahead playback; live-played channels on the audio-thread engine), `meter.ts`, `render-offline.ts`, `midi-in.ts` (Web MIDI).
  - `src/node/` (server): `store.ts` (songs, versions), `export.ts` (ffmpeg transcode, zip, MIDI).
- **`packages/synth-dsp`**: Faust sources in `dsp/*.dsp`. `scripts/build.ts` compiles one module at a time (`--max-old-space-size=512`, skipped when the source hash is unchanged) into `apps/web/public/wam/<id>/`, including a shared-memory build (`sharedModule`) for the engine. The output is **committed**, so the phone never compiles during a build.
  - `runtime/`: `engine-core.js` (the one engine, used by the worklet, the Workers and offline), `engine-processor.js` (audio thread), `render-worker.js` + `ra-player-processor.js` (render-ahead ring buffer), `engine.js` (main-thread API), `faust-wam.js` (optional WAM2 adapter). The core grows the mixer (strips, sends, groups, sidechain) in M5.
- **Web:** `apps/web/src/pages/Synth/`:
  - Page: `index.tsx` with the sub-tabs Rack | Playlist | Mixer | Patch | Mod, and the Edit/Play lock.
  - Views: `Rack.tsx`, `Playlist.tsx`, `PianoRoll.tsx` (SAG port), `StepGrid.tsx`, `Keys.tsx` (on-screen keys + XY pad), `Mixer.tsx`, `PatchView.tsx` (`@xyflow/react`, lazy-loaded), `ModView.tsx`.
  - Panels: `panels/*` and a generic panel generated from the registry.
  - Controls: `controls/{Knob,ModRing,EnvelopeCurve,XYPad,EqCurve}.tsx`, ported with their ranges passed as props and using the `styles.css` tokens.
  - Add a `synth` entry to `PAGES` in `App.tsx`.
- **Server** (`apps/server/src/index.ts`):
  - `/api/songs` CRUD with `If-Match` revisions, `/versions`, `POST /:id/mixdown` (raw WAV body), `export.mid|json|zip`.
  - `POST /api/assets/upload` → `addAsset` (`packages/core/src/library.ts`).
  - COOP/COEP headers (SharedArrayBuffer for render-ahead): today only for `/synth-spike*` and `/wam/*`; app-wide in M4, after checking nothing cross-origin breaks.

**Song model**
- Time is in **beats**, snapped to 1/960; MIDI export uses PPQ 480.
- `patterns`:
  - `midi`: `notes` keyed by channel, as in FL, `lengthBeats`.
  - `audio`: `assetId`, `srcIn/srcOut` (seconds), loop, stretch to the project BPM (Rubber Band asset), `hpHz`.
- `lanes[{blocks[{patternId,start,length,offset}]}]`.
- `channels[{source: instrument Patch | audio, inserts: Patch, volDb, pan, mute, solo, sends[{bus,levelDb,pre}], output, sidechainKeyFor?}]`, `buses[{kind: return|group, inserts, …}]`, `master{inserts, volDb}`, song-level `macros`, `bpm`, `timeSig`, `swing`, `seed`.
- "Make unique" clones a pattern.

**Audio**
- **Playback renders ahead** on Workers (default 1 Worker, 300 ms, larger if Android pauses the thread) into a SharedArrayBuffer ring; the audio thread only copies. Event generators run inside the Worker from the song, so the main thread can't make the timing late.
- **Live input** (keys, MIDI keyboard) plays through the audio-thread engine for low latency; recording writes the notes into the song.
- Events split the block at their frame (sample-accurate). Released voices sleep when silent.
- The Synth tab shows an "audio lost" indicator (audio time vs wall time).
- Modulators (LFO, envelope, MSEG, macro) are evaluated at control rate (5 ms) as automation events.
- Mixer strip: source → inserts → duck gain → fader → pan → sends → bus.
- The sidechain is deterministic by default: `duckPoints` computed from the kick's notes. The compressor also has a real key input (inputs 3–4).

**Render and export**
1. `OfflineAudioContext` at 48 kHz renders the same `EngineCore` graph and events (bit-identical run to run). Heavy modules switch to **HQ**. Long songs render in sections with preroll.
2. The WAV is encoded as float32 and uploaded to `/mixdown`.
3. The server uses ffmpeg (a new `transcode` next to `exportAudio` in `packages/core/src/ffmpeg.ts`):
   - WAV `pcm_s16le|s24le|f32le` at 44.1 or 48 kHz;
   - MP3 libmp3lame CBR 128–320k or VBR `-q:a 0–9`;
   - optional LUFS target.
4. `addAsset({kind:'render', meta:{songId,songHash,format}})`, cached by hash.
5. MIDI goes through `@tonejs/midi`. The project `.zip` (fflate) holds `song.json`, the referenced assets and the NOTICE.

**Persistence**
- The server file `<data>/songs/<id>.json` is the primary copy (modelled on `packages/edit/src/store.ts`).
- Undo is client-side with immer patches (200 steps); one knob drag is one step thanks to `param-coalescer`.
- Autosave is a debounced PUT (1.5 s).
- Versions are kept on save and every 10 min (30 max).
- An IndexedDB crash draft is restored if it is newer than the server copy.

## Modules and effects v1 (Faust unless noted; every parameter exposed and automatable)

| Kind | Modules |
|---|---|
| Instruments | **Kick**: pitch envelope, click, sub, drive, tail; psytrance-grade. **Psy Bass**: saw/square + ladder filter + AHDSR, short env, glide. **Poly Synth**: supersaw/FM/PD oscillators, Moog/diode/SVF filters, 2 envelopes, 2 LFOs. **Hats/Perc** (808/909-style synthesis). **Sampler**: pads, from the library and the existing slices. **Audio Player**: for audio blocks |
| Note (JS) | Step Sequencer/Drum Machine, Arpeggiator (up/down/random/chord, rate, gate, octaves, swing), **Psy Bass Pattern** (roll/gallop, from SAG), Piano Roll playback, MIDI In, Keys/XY, Event Router (note → actions) |
| Modulation (JS) | LFO (shapes, sync, phase), **Envelope** (SAG AHDSR, curves), MSEG, **Macro** (one knob, many targets, per-target min/max/curve) |
| Reverb | **Zita** (`re.zita_rev1_stereo`: predelay, low/mid RT60, crossover, HF damping, 2-band EQ, width, dry/wet) · **Plate** (`re.dattorro_rev`: bandwidth, decay, damping, diffusion, predelay) · **Space** (`re.jpverb`: size, early diffusion, modulation, low/mid/high multipliers). Eco = shorter or less modulated |
| Distortion | **Drive** with models (tanh from SAG / soft clip / tube `tubes.lib` / wavefolder / bitcrush), with drive, bias, pre and post tilt EQ, output and mix. HQ = 2–4× oversampling |
| Delay | Tempo-synced or ms, ping-pong/stereo, feedback with high-pass and low-pass filters and saturation, modulation (tape wow), ducking amount, mix |
| Dynamics | Compressor (threshold, ratio, knee, attack, release, makeup, **key input**, lookahead in HQ), Limiter (ceiling, release, true-peak in HQ), **Ducker** (SAG `duck.ts`: depth, attack, release, from notes) |
| EQ / filter / mod FX | Parametric EQ (4–6 bands, shelves, high and low cut, draggable curve via `getFrequencyResponse`), Filter (Moog/diode/SVF, key tracking), Chorus/Flanger/Phaser |
| Utility | Mixer strips/buses (host), Scope/Spectrum (AnalyserNode), Meter (worklet) |

**Samples:**
- Bundled CC0 (Sonic Pi, VCSL, Signature Sounds).
- Freesound filtered to CC0; credits are kept for CC-BY.
- "Import my packs", recording source and licence per sample.
- Samples From Mars and Looperman are not used: their terms forbid it.

## Milestones (each ends with tests, a commit and memory-safe verification)

| # | Milestone | Done when |
|---|---|---|
| **M0** | **SAG-synth safety:** `git init` in `~/projects/SAG-synth`, bring back `scripts/` and `fixtures/` from the remote, add LICENSE (Apache-2.0) + NOTICE, commit, push to `verbalogicproject-creator/SAG-synth` (as a new branch if history diverges; the user confirms force/merge), add it to `scripts/backup-private.sh` (rclone crypt) | The remote shows the commit; the backup dry-run lists SAG-synth |
| **M1** ✅ | **Spike** (`/synth-spike.html`; done 2026-09-29, M1b added the engine core, sleeping voices and render-ahead): compile `kick.dsp`, `psybass.dsp`, `zita.dsp` to WAM in Node; play live on the phone; render in `OfflineAudioContext`; test with and without COOP/COEP; stress test 8→32 voices + 6 effects | **Go if:** compile uses <600 MB RSS; offline render is non-silent and identical twice; 60 s live with no dropouts, with ≥12 voices + 6 effects; runtime + one module <400 KB gzip. **Otherwise:** fallback (see Risks) |
| **M2** | `packages/synth` core: schemas, migrations, unroll, event generators, SAG ports, seeded RNG, MIDI export | vitest: schema round-trip, `psyPattern` snapshots, scheduler window edges, determinism, `.mid` parses |
| **M3** | DSP set v1 for the **first result**: Kick, Psy Bass, Zita/Plate/Space, Drive, Delay, Compressor, Limiter, EQ, Ducker, each with Eco and HQ. **CPU:** no per-sample JS math imports (PsyBass TPT filter + Padé tan: 2.8× cheaper, checked by ear); split big instances across Workers | Each module renders offline; the EQ response is within 0.5 dB of Faust's |
| **M4** | **frontend-design** pass for the Synth tab, then Rack view, host, transport, song store, routes, `PAGES` entry | Playwright (412×900, 1×): add kick + bass + reverb, play, reload, same state |
| **M5** | Mixer: strips, inserts, sends/returns, groups, solo/mute, meters, sidechain matrix | A muted channel is silent offline; a send reaches its return |
| **M6** | Playlist + pattern blocks + Piano Roll + Step Grid + Psy Bass Pattern | A 16-bar psy kick + rolling bass song plays; editing a pattern updates all copies; "make unique" works |
| **M7** | **Export:** WAV/MP3 quality settings, MIDI, project `.json/.zip`, autosave + versions | ffprobe confirms codec, bit depth, rate and bitrate for each setting; `.mid/.json/.zip` round-trip; live vs offline residual < −50 dBFS in Eco. **First result complete** |
| **M8** | **Lyria + synth:** upload route, audio blocks, `analyzeAsset` → Rubber Band stretch → high-pass → `sectionLoop`; `transcribe` → MIDI pattern; Lyria takes in the pattern picker | A Lyria pad plays in time over the psy bass at the project BPM; its MIDI drives Poly Synth. **Second result** |
| **M9** | Input: on-screen Keys + XY pad with record-into-pattern, Web MIDI in (USB/BLE), Arpeggiator | Recording 4 bars from keys lands quantised in a pattern; the MIDI keyboard test runs on the phone |
| **M10** | **Patch view** (React Flow: typed coloured cables, tap-to-connect, pinch guard) + **Mod/Macro view** (drag-to-modulate rings, Macro, LFO/Env/MSEG, Event Router) + Poly Synth, Hats, Sampler, Chorus/Flanger/Phaser, Filter | Tap-to-connect creates a typed edge; one macro moves filter + drive + reverb within their ranges; a note press triggers a routed action. **Third result** |
| **M11** | MCP/CLI (`list_modules`, `render_song`, `export_song_midi`), docs (README, CLAUDE.md, architecture.mmd, LABS.md, NOTICE), samples import | Docs render; `npm test` is green; full E2E passes |

**Memory rules:**
- Only one studio server and one headless Chrome at 1× at a time.
- Faust compiles run one at a time.
- Never run `vite dev` and a build together.
- Stop the server before any heavy install.

## Risks and fallbacks

| Risk | Fallback |
|---|---|
| ~~WAM2 fails offline or without SharedArrayBuffer~~ | Resolved in M1: WAM2 works but hits the WASM-memory ceiling; the shared-memory engine replaces it. |
| Android pauses the render Worker for seconds (seen on the phone: one second at 9.6× load) | Bigger ahead buffer while only playing, "audio lost" indicator, Freeze heavy channels. |
| Phone CPU too low | Eco modes, voice caps, and **Freeze** (render a channel offline to an audio block). |
| Faust won't compile on arm64 | Compile elsewhere; the artifacts are committed anyway. |
| Long renders run out of memory | Render in sections with preroll. |
| Eco/HQ difference is audible | Export is HQ by design; the live-vs-offline golden test runs in Eco. The panel shows "HQ on export". |

## Verification

- `npm test` (vitest):
  - schemas, generators, SAG ports, determinism;
  - DSP offline renders in headless Chrome through `~/pw/synth-*.mjs`;
  - export transcode checked with ffprobe.
- Playwright E2E on the built app (`npm run build && npm start`, 412×900, 1×): Rack → Playlist → Mixer → Export, then Lyria block, then Patch view. Screenshots are shown to the user before each milestone is declared done.
- Manual check by the user on the phone after M7, M8 and M10: glitches, sound quality, feel.
- Security:
  - the API stays loopback-only;
  - no keys in `dist/`;
  - SAG code carries Apache-2.0 headers.
