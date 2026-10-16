# Plan: Synth tab, a modular synth and DAW in Creation Studio (Faust + shared-memory engine)

## Context

Creation Studio (`~/Desktop/codex/my_project/creation-studio` since the PC move; S0–S8 done and pushed) makes music with Lyria, voices and images, and has an ffmpeg Edit timeline. Lyria can't hold an exact grid (LABS.md), so the grid-exact parts are synthesised locally: kick, psytrance rolling/gallop bass, hats and arps. Lyria takes become audio blocks. The author wants a **Lyria + DAW hybrid**, built **modular-synth / VST style**: every instrument, effect, sequencer and modulator is a self-contained module that can be added, removed and patched.

**Re-planned 2026-09-29** after an outside review by GPT-6 Astra: [`reviews/astra-2026-09-29.md`](reviews/astra-2026-09-29.md) (findings F01–F29) and [`reviews/astra-hum-to-midi-2026-09-29.md`](reviews/astra-hum-to-midi-2026-09-29.md). Every must-include and should-include finding is in the milestones below. Feature ideas are in the **Roadmap**. Improvements A–H are our own, prompted by the review. The checklist at the end maps each one to where it lands.

**Unified 2026-09-29 (evening).** This plan now also folds in:
- the SAG-synth tooling research ([`research/research-sag-synth-tooling.md`](research/research-sag-synth-tooling.md));
- Claude's design as the UI base, plus the Stitch ideas that passed review ([`design/HANDOFF.md`](design/HANDOFF.md), [`design/stitch-ideas.md`](design/stitch-ideas.md));
- three research sweeps on FL Studio integration, AI in DAWs and open-source code ([`research/research-2026-09-29-sweeps.md`](research/research-2026-09-29-sweeps.md)).

**Where this is going:** a standalone Lyria + DAW hybrid first, built so that it can become an **FL Studio companion** and then a **VST3/CLAP plugin**. The phone is the sketch pad. From October 2026 a desktop (Ryzen 5800X, RTX 3060 12 GB, FL Studio, MIDI keyboard, sound card) is the studio.

**Way of working:** Claude (the main session) is the **coordinator**: it plans with the user, owns the contracts and docs, and reviews, tests and merges. **Two Sonnet workers** implement in their own git worktrees, with separate file ownership. Each task is checked and tested before the worker gets its next one. See **Roles** and **Phases** below.

**User decisions (2026-09-29, unified plan):**

| Topic | Decision |
|---|---|
| FL Studio | **Standalone DAW first**, with the foundation laid for companion and plugin: one `.dsp` per module (Faust → WASM now, → CLAP/VST3 later), the command API as the contract, a MIDI/WAV/tempo hand-off |
| Licence | **Personal and GPL-friendly now, sellable later by switch.** See **The licence switch** |
| Devices | **Phone = sketch pad, PC = studio.** One song format. PC-only power features run as an optional local analysis service |
| Profiles | **Lite on the phone, Full on the PC**, one codebase (decided 2026-09-29, late). See **Two profiles** |
| PC environment | **Ubuntu 26.04 PC native** (migrated 2026-10-11; Ryzen 7 5800XT, 16 threads, 15 GB RAM, RTX 3060; repos in `~/Desktop/codex/my_project/`). Windows 11 for FL Studio plugins (direction E) is planned later |
| Features brought forward | Sing an idea; Lyria stems + grid fit (PC); draw automation + Morph pad; Claude drives the studio (secure bridge) |
| New ideas that joined the plan | Harmony lane + Pattern Players; Sound match; FL hand-off pack; a local generator on the PC (experiment with a go/no-go test) |
| Claude controls FL | A side experiment on PC setup day, with the MIT-licensed FL MCP server, read-only tools first |
| Phone limits | One heavy job at a time (`flock /root/projects/.heavy.lock` on phone; retired on PC). Repos on PC in `~/Desktop/codex/my_project/` |
| Dependencies | Installed by the coordinator when the task that needs them starts: zustand (installed), fflate (not installed yet; zip/export pack pending), signalsmith-stretch (planned for warp), @xyflow/react (undecided vs custom). Python stack via uv |
| User testing | At phase gates, and only where ears or hands are the instrument (🎧). Everything else is verified by the coordinator, with a short status report after every merged task |

**User decisions (2026-09-29, earlier the same day):**
- **Engine: Faust DSP in our shared-memory engine.** Every Faust module type is instantiated once in one WASM memory, and each voice or effect is a region of it. Playback renders ahead on Workers. This replaces the first choice, one WAM2 node per module: Chrome on the phone allows only about 7–14 WASM memories per page (LABS.md §18–19). Modules stay self-contained, with a descriptor, ports and parameters. WAM2 stays only as an optional adapter for outside plugins.
- A new **Synth** tab inside Creation Studio.
- **Better-quality effects with many parameters:** a clean, configurable reverb, better distortion, delay. Heavy effects get **quality modes**: Eco for live playback on the phone, HQ for export. The musical settings stay the same across modes.
- A **mixer** with volume, pan, insert FX, sends/returns and groups, for real routing.
- An **FL-style playlist** of reusable audio blocks and piano-roll MIDI pattern blocks, placed many times on free lanes.
  - It is **the one arranger**. The Edit tab stays for quick audio edits, and its renders become audio blocks.
- **Save and export:** full song state with autosave and versions.
  - Mixdown **WAV (24/48) + MP3 (320)**, **stems**, and **MIDI** (built in `POST /api/songs/:id/export` and `ExportSheet.tsx`); the project `.json`/`.zip` export is not built.
  - Stems per channel only inside the **FL hand-off pack** (decided later the same day).
- **Input:** touch piano roll and step grid, on-screen keyboard and XY pad, USB/Bluetooth MIDI keyboard, Lyria → MIDI.
  - **New: "Sing an idea"**: sing or hum a melody into the mic, and it becomes editable notes, used as lead, bass, chords or arp. It is fully local. It arrives with the second result (phase **P3**).
- **Reuse from SAG-synth, each part made modular:** envelope, drive, duck, note scheduler, psy patterns, and the Knob, EnvelopeCurve, XYPad and PianoRoll controls (Apache-2.0 headers + NOTICE).
- **Order of the three first results:** psy kick + rolling bass, then Lyria + synth, then the patch canvas.

Research: `research/research-engine-stack.md`, `research-ui-samples.md`, `research-lyria-hybrid.md`, `research-sag-synth.md`.

## Two profiles: Lite (phone) and Full (PC)

One app and one song format. A profile is a list of modules plus limits, chosen from the measured cost of each module. A song made in Lite opens in Full unchanged. A heavy song from Full opens in Lite with its heavy tracks frozen.

| Area | **Lite** (Android phone) | **Full** (PC) adds |
|---|---|---|
| Drums | Kick (synth). **Drum Kit** (samples): snare, hats, cymbals, free pads | More kits, Hats/Perc synthesis |
| Bass | Psy Bass with its own oscillators, sub, filter, AHDSR and **built-in drive**; one **bass compressor** (if the measured CPU allows, task A2) | More bass effects as inserts |
| Synths | **Lite Synth** on 1–2 tracks: 2 oscillators, filter, AHDSR, one LFO, 6 voices | Poly Synth (supersaw/FM), more voices |
| Lyria | Generate with the price shown; the take as an audio track; fit to tempo | Stems and grid fit with local AI; a local generator |
| Per track | Volume, pan, mute, solo, 3-band EQ, reverb send and delay send (each with an **on/off key**, off by default on the kick and the bass), kick duck | The full mixer: groups, 8 insert slots, parametric EQ, compressor |
| Shared | One reverb, one delay, a limiter on the master | More effects |
| Editing | Piano roll, **drum step grid**, playlist, draw automation | Patch canvas, modulation matrix, Morph pad |
| Playing | On-screen keys, a USB MIDI keyboard, Sing an idea | XY pad, arpeggiator, MIDI learn |
| Safety | CPU meter, voice limits, Freeze for a track | Parallel render Workers |
| Out | WAV/MP3, MIDI, the FL hand-off pack | CLAP/VST3 plugins, the FL bridge |

**Why Lite fits the phone** (estimate from the measured costs, LABS §21 and §23): drums about 7% of one fast core, bass 4%, two synth tracks up to 24%, shared effects and EQs 7%, a Lyria audio track 1%: about **42%** in total. The phone played a test at about 60% well. The synth figure is an estimate until the Lite Synth exists.

**Known limits of Lite:** dense pads with long tails will reach the ceiling (Freeze is the answer), and Android can pause the render Worker for a moment.

**Later, a fuller phone version:** the phone as hands and ears, with the PC as its engine room (insight E5).

**Lite = the end of phases P2 and P3. Full = phases P4 and P5.**

## Order, and why

1. **Safety and contracts first** (done: S0, M2a, most of M2b). The spending and privacy rules hold, and song time, automation, commands, the module ABI and the transport are fixed before the UI depends on them.
2. **P1 Foundation.** Fix the crackle, build the design primitives and the Synth tab shell, and give Claude a secure way to drive the running page. Every later task is tested through these.
3. **P2 Lite core.** Drums, bass, a synth, the keys, the editors and export. It ends with a track made on the phone that opens in FL Studio.
4. **P3 Lite complete.** Lyria takes on the grid, Sing an idea, Freeze, the harmony lane and Pattern Players.
5. **P4 Full: expression.** Draw automation in full, the Morph pad, modulators, the patch canvas, the full mixer.
6. **P5 Full: FL and PC power.** Our synths as FL plugins, Sound match, and the local generator.

## Architecture

**The song is the bus, and the connections table is the patch bay.** Every component has typed ports: inputs are its parameters with a spec, outputs are unit values. A connection row (source → target through a converter derived from the target's spec) is stored in the song and applied by one library on the page and in the engine (insight T14).

**The song is the bus.** Views, instruments and effects never talk to each other: each reads the song and edits it through command envelopes, and the engine plays whatever the song says. The piano roll edits `patterns/<id>/notes/<channel>`; the channel's instrument (a Faust synth, the Drum Kit, the Sample Synth) decides the sound; effects sit on channels and buses; a preset is an envelope that sets state. Verified 2026-09-30 (`commands.ts`, `unroll.ts`, `events.ts`, `core.ts`; no view imports another view's internals). Keep it so.


**Packages**
- **`packages/synth`** (isomorphic, pure):
  - `src/core/`: SAG ports, done in M2 part 1: `ahdsr.ts`, `duck.ts`, `schedule.ts` (in playback time, so frame-derived windows tile exactly), `patterns/psy.ts`, `scale.ts`, `wav.ts` (s16/s24/f32 + seeded TPDF dither), `notes.ts`.
  - `src/rng.ts`: seeded, with keyed forks.
  - `src/schema/`: zod schemas for song, automation, patch graph, module descriptor, assets, takes and commands, plus `migrate.ts`.
  - `src/commands.ts`: apply a command envelope, returning the new revision and a diff. The UI, undo, CLI and MCP all go through it.
  - `src/unroll.ts`: song → per-channel events, via `schedule.ts`.
  - `src/midi.ts`: PPQ 960.
  - `src/events/`: event generators as pure functions of `(window, state, seed)`: arpeggiator, step sequencer, Psy Bass Pattern, piano-roll playback, Event Router.
  - `src/sing/`: sing-to-notes. McLeod pitch, syllable segmentation, tuning, key, quantise.
  - `src/engine/`: **`EngineCore`**, moved from `synth-dsp/runtime` in M2b. It is WebAssembly + Math only, so it runs in the worklet, in Workers, in Node export and in vitest (**A**).
  - `src/engine/compile.ts` (song → engine program: strips, sends, buses, sidechain, latency compensation) and `src/engine/events.ts` (notes and duck ramps for a window of the song).
  - `src/host/`: `ring.ts` (the shared memory: 64-bit cursors, epochs, parameter block), `render-ahead.ts` (the Worker's loop), `player.ts` (the audio-thread copy loop). They have no DOM in them, so Node tests drive them.
  - `src/host/browser/`: `transport.ts` (`createTransport`, imported by the app as `@creation-studio/synth/browser`), `transport-worker.ts`, `transport-player.ts`. `npm run bundle -w packages/synth` bundles them into `apps/web/public/wam/_runtime/`.
  - Still to come in `src/host/`: `meter.ts`, `midi-in.ts`, `mic-capture.ts`.
  - `src/node/` (server): `store.ts` (atomic, versions), `render.ts` (continuous export + render identity), `faust.ts` (loads the committed modules).
- **`packages/synth-dsp`**: Faust sources in `dsp/*.dsp`.
  - `scripts/build.ts` compiles one module at a time (hash-skipped) into `apps/web/public/wam/<id>/`, including the shared-memory build. The output is **committed**, so the phone never compiles during a build.
  - The build also records WASM imports and a measured CPU cost per voice/instance in `descriptor.json`, and fails on new per-sample JS math imports (**B**).
  - `scripts/audition-*.ts`: offline listening tools (filter A/B matrix, kick/bass low-end fixture).
  - `runtime/`: the M1 spike runtime and `faust-wam.js` (the optional WAM2 adapter). The engine itself now lives in `packages/synth`.
- **`packages/analysis`**: DSP measurements (essentia.js, ffmpeg), the release report, and from PC day the **local analysis service** (beats and downbeats, stems, chords) as a separate Python process.
- **`packages/*-gpl/`**: optional packs for GPL-licensed code. They are left out of the `sellable` profile.
- **Web:** `apps/web/src/pages/Synth/`:
  - Page: `index.tsx` with the sub-tabs Rack | Playlist | Mixer | Patch | Mod, and the Edit/Play lock.
  - Views: `Rack.tsx`, `Playlist.tsx`, `PianoRoll.tsx` (SAG port), `StepGrid.tsx`, `Keys.tsx`, `Sing.tsx`, `Mixer.tsx`, `PatchView.tsx` (lazy-loaded `@xyflow/react`), `ModView.tsx`.
  - Controls: `controls/{Knob,ModRing,EnvelopeCurve,XYPad,EqCurve}.tsx`. Ranges come in as props, and the styling uses the `styles.css` tokens.
  - A `synth` entry is added to `PAGES` in `App.tsx`.
- **Server** (`apps/server/src/app.ts` holds the routes, `index.ts` opens the listener):
  - `/api/songs`: commands with base revision + idempotency key; `/versions`; render jobs (`render_region`, status, cancel); export route `POST /api/songs/:id/export` (WAV, MP3, stems, MIDI); project packages are `.csp`/`.cspz` (P1.4), which supersede the `export.json/zip` idea.
  - `POST /api/assets/upload` → `addAsset`.
  - COOP/COEP headers today only for `/synth-spike*` and `/wam/*`; **app-wide in task B1**, after checking every asset, worker and entry point.
  - `/api/dev/bridge` (task B2): the secure agent bridge. Loopback or `STUDIO_TOKEN` only, off unless `STUDIO_DEV_BRIDGE=1`, a fixed list of verbs, **no spend verbs**, edits through the revision envelope.

## Song model and time (F01, F21)

- **Time is in beats**, snapped to 1/960. **MIDI export uses PPQ 960**, so every position survives exactly.
- **Tempo/meter map**: a list of `{beat, bpm, meter}` events. v1 edits one constant tempo, but the format is reserved now, and `unroll` goes through the map.
- **Sections** with names and roles (intro, build, drop, break…) for arranging, AI features and RealTime.
- `patterns`:
  - `midi`: notes `{id, pitch, start, duration, velocity, sourceSpan?, expressionRef?}`, keyed by channel as in FL, plus `lengthBeats`.
  - `audio`: `assetRef`, `srcIn/srcOut` (seconds), loop, stretch (a cached derived asset), filter.
  - **Boundary rules:** windows are half-open; a note that crosses the block or loop end is clipped with a note-off at the end; pattern offsets are clip-relative; swing moves notes and doesn't stretch them.
  - A **derived pattern** records its source pattern/revision, transform, settings and seed, and stores the resulting notes so they can be edited.
- `lanes[{blocks[{patternId,start,length,offset}]}]`. "Make unique" clones a pattern.
- `channels[{source, inserts, volDb, pan, mute, solo, sends[{bus,levelDb,pre}], output, sidechainFrom?}]`, `buses[{kind: return|group, inserts}]`, `master{inserts, volDb}`, `macros`, `swing`, `seed`, `key {tonic, mode, origin, uncertainty}`, `tuningHz`.
- **Automation** (F01): `lanes[{target: ParamAddress, curve points, scope: song|clip}]`.
  - A `ParamAddress` is stable: `{node, param}` by id, never by array index.
  - Precedence, strongest first: live touch > automation > macro > stored value.
  - Automation is interpolated in the DSP (smoothed), not stepped at control rate (F27).
- **Takes** ("Sing an idea", recordings): `{id, assetRef?, sampleRate, frames, clockOrigin, region, transportEpoch, calibrationOffset, interruptions[]}`.
  - Each has an analysis result: `{sourceHash, algorithm+version, settings, suggestedNotes, diagnostics}`.
- **Privacy** on assets and takes: `sensitive: true` and a retention choice. Both carry over to derived assets, and they block cloud calls, cloud backup and export unless the user chooses otherwise per use.

## Module ABI and graph rules (F08)

- **Descriptor:**
  - id and version, category;
  - ports `{name, kind: audio|event|mod, channels}`;
  - parameters `{address, min, max, unit, curve, default, smoothingMs}`;
  - `latencySamples` (Eco and HQ), `tailSeconds`, supported sample rates, and memory size;
  - measured CPU per voice/instance (**B**).
- **Memory:** 16-byte aligned regions in one memory per engine. It is reserved when the graph is built, never during playback; if it must grow, the graph is rebuilt at a controlled boundary and every typed-array view is refreshed.
- **The graph compiler** turns a validated patch into a stable execution order with reused N-channel buffers, sends, sidechain inputs and **latency compensation**, sidechain paths included.
  - It rejects audio cycles with no delay and event cycles with no bound; explicit delayed feedback comes later.
  - It counts the engine memories in use (live, playback and export).
- **Voices:** allocation carries a generation token, so a stale retrigger can't reopen a voice that was reassigned. A voice sleeps only when **every** output is silent, and a sleeping voice freezes its state. An effect is retired only after its tail.

## Transport protocol (F05, F07, F10)

- **Cursors:** audible (what the speaker plays), render (where the Worker is), and edit (the UI). Every change carries a **transport epoch** and a **song revision**.
- **Control path:**
  - A SharedArrayBuffer **parameter block** (Float32 values + dirty bits) that the UI writes and the Workers and worklet read each chunk (**C**).
  - A bounded SharedArrayBuffer **command queue** that the Worker polls between chunks, because the Worker never yields to `postMessage`.
- **Three kinds of edit:**
  1. **Immediate after the buffer:** master volume, mute and panic act in the player, instantly.
  2. **At the render cursor:** parameters and notes. While you touch a control, render-ahead **shrinks to ~100 ms**, and it grows back to 300–600 ms when you only listen (**C**).
  3. **Rebuild:** seek, loop change or graph change. The buffered audio is dropped, and the state (held notes, envelopes, effect tails) is rebuilt by replaying from a checkpoint or preroll.
- **Pre-render while stopped:** the buffer fills from the playhead, so Play starts instantly (**D**).
- **Underruns:** while only playing, the player pauses, rebuffers and resumes with a short fade, and the UI stays in sync. While recording, the affected region is flagged.
  - Waits are bounded; a failed or stalled Worker raises an error; startup times out.
  - Frame counters are 64-bit (BigInt or a hi/lo pair; Int32 wraps after 12.4 h).
  - A Screen Wake Lock is held while playing or recording (**H**).
- **Live input and render-ahead meet** in a small final stage in the worklet: the sum, the master limiter and meters. Heavy playback-only processing stays upstream in the Worker.
  - Recording maps input timestamps to the **audible** cursor.
  - A **loopback calibration** measures the output-to-input latency for each output route (speaker, wired, Bluetooth) (**G**).
  - High-latency HQ processing is bypassed while recording.

## Audio

- Events split the render at their frame, and the **whole graph** (instruments, effects, sidechains) renders per event span (F06).
- Event order is stable: frame, then off before on, then a sequence number. Retriggers are inserted without breaking that order. MIDI message types are dispatched explicitly.
- Modulators (LFO, envelope, MSEG, macro) run at control rate, and the DSP smooths the result.
- Mixer strip: source → inserts → duck gain → fader → pan → sends → bus.
- The sidechain is deterministic by default: `duckPoints` computed from the kick's notes. The compressor also has a real key input.
- A **CPU budget meter** comes from the measured module costs, and suggests Eco or Freeze before an overload (**B**).
- **Auto-freeze** (M11): a channel whose inputs haven't changed plays its cached render. It is keyed by the full upstream dependency hash (**F**).

## Render and export (F09, F28)

1. **Continuous render**: one persistent `EngineCore` renders the song chunk by chunk in a Node worker on the server, streaming to the encoder. There is no preroll-sectioning and no whole-song buffer. Heavy modules switch to HQ with the same musical settings. `OfflineAudioContext` stays only for adapters and comparison tests.
2. **Render identity** = hash of song revision + asset hashes + engine/DSP/compiler versions + flags + sample rate + quality + seeds. It is the key for the **content-addressed derived cache**, which holds renders, stretches, analyses, transcriptions, judgements and freezes, within a byte budget (**E**).
3. **Mastering order**:
   - a float intermediate;
   - master-bus processing (musical);
   - an **unnormalised 24-bit master** is always available;
   - delivery loudness is a separate step: measure first, use static gain when that's enough, and make any limiting explicit;
   - sample-rate conversion and **dither once**, at the final integer step;
   - MP3 is checked after decoding (peaks).
4. The ffmpeg `transcode()` sits next to `exportAudio` (`packages/core/src/ffmpeg.ts`):
   - WAV `s16|s24|f32` at 44.1 or 48 kHz;
   - MP3 CBR 128–320k or VBR q0–9.
5. **Local release report**: integrated and short-term LUFS, true peak, clipping, DC, L/R balance, low-band stereo correlation, tail.
6. MIDI at PPQ 960. The project `.zip` holds `song.json`, the assets (hashes, source, licence, credits, transformations), the NOTICE, and a relink list for missing assets. Voice recordings are left out unless chosen.
7. Bit-identity is promised **within a tested configuration** (the same engine, DSP and settings). Node and browser equivalence has its own test.

## Persistence protocol (F02, F13)

- **Commands** are the only way to change a song. The envelope is `{baseRevision, idempotencyKey, commands[]}` and it returns `{revision, diff, diagnostics}`.
  - A stale base revision is refused.
  - Undo sends the inverse command through the same path.
  - The UI, the CLI, MCP and AI features all use it.
- **Server file** `<data>/songs/<id>.json`: written to a temp file and renamed (atomic), with the last good copy kept.
- **Versions:** on save and every 10 minutes (30 max). They keep their assets alive.
- **Crash draft** in IndexedDB: it stores its base revision. On restore, revisions are compared (not timestamps); a conflict is offered as a branch, never a silent overwrite.
- **Migrations:** the song version and each module version migrate separately. Unknown module state is preserved. If a migration fails, the original is kept.
- **Analysis jobs are separate from edits:** `analyze_take`, `get_job` and `cancel_job` return candidates. Committing one is a command, and a re-analysis never overwrites the user's corrections.

## Cloud policy (F16, F17, F18)

- **Every call that may be billed** goes through one `billedCall` wrapper in `packages/core/src/ledger.ts`:
  - it reserves budget before the request, reconciles the actual usage after, and keeps uncertain charges after an ambiguous failure;
  - **an unknown price blocks the call** instead of counting as $0;
  - it covers Lyria, RealTime, judge, describe, embeddings, TTS and images.
- The MCP `render_realtime` needs `confirm` and has a duration/session cap. Judging "never generates a new take", but it **does** cost money and is labelled so. Judgements are cached (**E**).
- An **endpoint privacy table** in LABS records, for each API surface: whether it supports `store:false`, what payloads it accepts, and the verified policy. Sensitive media (family, the user's voice) is blocked on unverified endpoints and needs consent per use.
- **Measured numbers come only from DSP**: a missing key or BPM stays unknown, and is never filled from Gemini's guess.

## Modules

**First result (M3, lean):**
- **Kick**: pitch envelope, click, sub, drive, tail.
- **PsyBass**: saw/square, filter, AHDSR, glide. The filter choice is settled by an A/B listening matrix.
- **Ducker** (SAG `duck.ts`).
- **Parametric EQ**: 4–6 bands, shelves, cuts.
- **Zita reverb**.
- **Limiter / output guard**.

Each has smoothing, Eco/HQ with declared latency, and supported sample rates.

**Second result (M8):** **Audio Player**, and a **minimal melodic synth** (1–2 oscillators, filter, envelope; brought forward from Poly Synth).

**Expansion (M11):**

| Kind | Modules |
|---|---|
| Instruments | **Poly Synth** (supersaw/FM/PD, Moog/diode/SVF, 2 envelopes, 2 LFOs), **Hats/Perc** (808/909-style), **Sampler** (pads from the library and slices; Lyria one-shots) |
| Note (JS) | Step Sequencer/Drum Machine, Arpeggiator, Psy Bass Pattern, Piano Roll playback, MIDI In, Keys/XY, Event Router |
| Modulation (JS) | LFO, Envelope (SAG AHDSR), MSEG, Macro |
| Reverb | Plate (`re.dattorro_rev`), Space (`re.jpverb`) |
| Distortion | Drive (tanh / soft clip / tube / wavefolder / bitcrush); HQ = oversampled with proper filters and declared latency |
| Delay | Synced or ms, ping-pong, filtered and saturated feedback, tape wow, ducking |
| Dynamics | Compressor (key input, lookahead in HQ) |
| Mod FX | Chorus/Flanger/Phaser, Filter (Moog/diode/SVF) |

**Samples:** bundled CC0 (Sonic Pi, VCSL, Signature Sounds), Freesound CC0 (with credits kept for CC-BY), and "import my packs" with source and licence recorded per sample. **Samples From Mars and Looperman are not used: their terms forbid it.**

## Sing an idea (M8b)

The promise: **"turn a clearly sung phrase into editable notes, with quick fixes"**. It is fully local. Details are in the hum-to-MIDI review.

1. **Capture:** mic capture in an AudioWorklet that only captures and timestamps. A bounded ring buffer feeds one analysis Worker, which resamples to 16 kHz.
2. **Live pass:** McLeod pitch every 10–20 ms, drawn as a live trace.
3. **Full pass on Stop**, in the pure core:
   - segmentation that splits repeated "la" syllables **on attacks**, not only on pitch;
   - vibrato and scoop handling;
   - octave-error penalty;
   - the global tuning offset is found before rounding;
   - key by duration-weighted scoring;
   - timing kept raw, with a grid strength `start + s·(grid − start)`.
4. **Second opinion:** "Try another transcription" runs the on-device Basic Pitch.
5. **Correct:** split/join, octave, pitch arrows, Hear voice / Hear instrument. Committing is one undoable command.
6. **Use as:** lead, bass (−12/−24), chords underneath, or arp source.
7. **Takes:** 30 s max, several takes, pick one. Count-in and click; headphones recommended; a speaker mode with count-in then a silent click. Echo cancellation, noise suppression and AGC off where supported.
8. **Voice privacy:** the recording stays local and temporary unless "Keep voice recording" is chosen; "Keep notes only" deletes the audio. Nothing is sent to a cloud API without consent per use.

## Done so far (2026-09-29)

| Step | What it delivered |
|---|---|
| **M0** | SAG-synth saved to git, private GitHub and the encrypted backup |
| **M1 + M1b** | The spike: Faust compiles on the phone; the shared-memory engine and render-ahead are feasible (LABS §18–19) |
| **S0** | Cloud safety: every paid call goes through `billedCall`; prices with dates; the endpoint privacy table (LABS §20) |
| **M2 part 1, M2a** | SAG ports, RNG, WAV; song/patch/module schemas; commands with undo, revisions and idempotency; validation; migrations; `unroll`; the atomic song store with versions; song tools in MCP and the CLI |
| **M2b parts 1–6** | `EngineCore` in TypeScript with the two timing fixes (F06); the graph compiler; song events with the note-scheduled duck; continuous Node export + render identity; the controllable render-ahead transport; browser bundles; `/synth-spike-transport.html` |
| **Sol-1 … Sol-4** | Export backend + release report; MIDI files at PPQ 960; the sing-to-notes core (ABC golden); the DSP audition tools (LABS §21) |
| **Design** | Claude's design chosen as the base; 11 Stitch ideas kept; `Note.slide` and automation clips reserved in the schema |

**Known defect, from the user's phone test:** moving a slider crackles, and underruns climb to 10–12 (LABS §22). Task **A1** fixed it (confirmed by the user's ears, 2026-09-29).

### Done through 2026-10-11 (phases P1–P2, PC migration and additions; LABS §23–§63)

| Area | Delivered |
|---|---|
| Transport | Click-free parameters, adaptive buffer floor, live values that survive seek, value edits without rebuilds, tempo and loop edits while playing, samples loaded before ready, meters stamped to the audible frame, live note-on, B21 engine-owned control and macro cables (LABS §62) |
| Safety | Origin/Host guard on all of `/api/*`, no spending GET routes, the agent bridge with three locks and no spend verb, the licence audit |
| Instruments | Kick v2, Psy Bass v2 with the tempo-locked AHDSR and link, Drum Kit (native sampler, starter kit), Sample Synth (chromatic, sync envelope, `rootOf`), Lite Synth (14 factory Sounds, LABS §60), Acid (rebuilt from 303 circuit research, panel, Sounds; LABS §52), FM synth (3 operators, OPL waves, four routing depths, LFO, 9 Sounds, Flow plate; LABS §61) |
| Effects | EQ3, delay, compressor, look-ahead limiter, Zita and Space reverbs, send on/off, duck on/off, Vowel effect (LABS §52), Pro EQ in the DAW (58 ports, inserts, wiring chips, XY-band recipe; LABS §58–§59), Pro Filter Stage A (Clean + Ladder, zero latency, 9 ports, XY recipe, LABS §63; approved by user 2026-10-11) |
| App | Design tokens and primitives, Rack, panels built from descriptors, envelope editor with sync mode, Track FX sheet, mixer with meters, Drums view, sample picker (kit, library slices, upload, packs indexed in place), Forge view, prompt designer, Quick plates, long-press menus, Macros tab, shape editor (painted shapes, stamps), wiring mode (mark parameters, tap-tap connect), playlist view, piano roll (TB-303 slide/accent), drum roll |
| Export | Engine export (`node/export.ts`), CLI `studio song export`, API route `POST /api/songs/:id/export` and Export sheet UI (`ExportSheet.tsx`: WAV 24/48, MP3 320, stems, MIDI; `export.json/zip` not built) |
| The patch bay | Schema (`bay.ts`), validation rules (`validate.ts`), shared converter (`convert.ts`), engine-side sources (notes, meters, song motion, modulators, shapes), page-side sources (controls, macros), Sounds carrying cables, B21 engine read-back |
| Reviews & Plan | Connection model, Astra review and docs inventory joined into `docs/reviews/implementation-plan-2026-10-11.md` (Phases 0–6); 2,452 tests pass (130 files, 25 skipped) |

### Done 2026-10-11 to 2026-10-12 (the desk and the engine tracks; LABS §64–§102)

The phase-by-phase status is in `docs/reviews/implementation-plan-2026-10-11.md`; the live state is in `HANDOFF.md`.

| Area | Delivered |
|---|---|
| Persistence | Edit journal with branch on conflict, render jobs, versions, `.csp` and `.cspz` project files with missing-media relink (Phase 1; the `export.json/zip` idea above is superseded by `.cspz`) |
| The desk | 28 floating window types at the time (32 on 2026-10-16), the command registry and palette, the full mixer, routing, wiring mode, a face for every module, Detach, History, play and record (Phase 2, DK1–DK5, WM, Phase 4) |
| Engine | The graph engine (full modular routing), bus latency compensation (LABS §100), shared live monitoring, the analysis feed, freeze, modulators in any patch, insert taps (§98), time-stretch (Signalsmith, MIT), the output guard (§91), the real CPU readout (§93) |
| Instruments | The Wavetable (WT0–WT4, §72, §86), Psy FX with its step sequencer (FX0–FX4, §73, §83, §89–§90), Perc (§99); 173 factory Sounds at the time (188 on 2026-10-16) |
| Effects | Pro Filter B+ (§94), Pro EQ 0.2.0 band listen, the Pro Compressor (§97), Drive with Eco/HQ (§102), Space 3D reverb RV0–RV1 (§74–§75), Phaser, Flanger, Chorus, Shifter (§70) |
| AI | The glassbox surface graph and the grounded Copilot (SG0–SG5, §76–§85), local Qwen or paid Haiku 5.5; listening AL0–AL3 (fingerprints, the Ears window; §88, §92); SAG on every control with the geometry, keys and faces gates |

### Done 2026-10-12 to 2026-10-16 (the FX wave, Wavetable W1–W5, Chain Canvas, Oracle, DAW Waves 1 and 2; LABS §103–§126)

The live state is `HANDOFF.md`; each wave has a plan in `docs/synth/plans/` (below).

| Area | Delivered |
|---|---|
| Effects | 3D Delay, Pro Gate, Pro Multiband, Auto-Pan (§103–§106); Polish and the shared true-peak guard (§114) |
| Instruments | Psy Bass 0.4.0 (§107); the Wavetable W1–W5: envelopes 3/4 and a second filter, four LFOs, the matrix, ten warps, warm banks (§108–§110, §117, §120) |
| Engine | The Chain Canvas (hybrid: tight loops compile through `packages/faust-compiler`; §111–§113, §116); LFO bar sync (§115); the stretch guard (§119); freeze identity with cabled MIDI (§118, §121) |
| Oracle | A grid of cells from Lyria or a local model, played live and recorded to audio: the GPU broker `packages/gpu` (Demucs stems, Groove capture), the server pipeline, the engine's quantised launches, the face (§122, §123, §125) |
| DAW Wave 1 (pushed `6fe214f`) | The selection bus, clip verbs, right-click, FL keys, a hotkey map; key-to-sound latency (§124) |
| DAW Wave 2 (merged, not pushed) | Time ranges and six range verbs, audio onto the playlist with Bake to tempo, hum into the roll, templates, counted refusals, a 10 ms PC monitor floor (§126) |
| Plugin track | `../psy-bass` (separate repo): VST3/CLAP, loads in FL Studio; the face from `packages/plugin-ui` over `docs/design/plugin-webview-protocol.md` |

**Plans:** `plans/how-it-all-fits-2026-10-02.md` (the first overall plan), `plans/wavetable-psyfx-2026-10-12.md` (WT, FX, RV tracks), `plans/oracle-2026-10-13.md`, `plans/daw-wave1-2026-10-14.md`, `plans/daw-wave2-2026-10-15.md` (Wave 2b and G06 are listed in its backlog).

## Roles and file ownership

| Role | Owns (only this role edits these) |
|---|---|
| **Coordinator** (Claude, this session) | `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (the bay rules), `migrate.ts`, `packages/synth/src/index.ts` export lines, `docs/**`, `LABS.md`, `index.md`, `CLAUDE.md`, memory, task briefs, reviews, merges |
| **Worker A: Engine & Sound** (Sonnet) | `packages/synth/src/engine/**`, `src/host/**`, `src/events/**`, `src/node/render.ts`, `src/node/faust.ts`, `packages/synth-dsp/**`, `apps/web/public/wam/**`, `packages/analysis/**` (PC analysis service) |
| **Worker B: App & UI** (Sonnet) | `apps/web/src/**`, `apps/web/public/{sounds,kits}/**` (data), `apps/server/src/**`, `packages/mcp/**`, `packages/cli/**`, `packages/edit/**` (server-side sample processing), `packages/prompt/**` (the designer), `packages/synth/src/node/store.ts`, `packages/labs/**` |

- **Contract changes:** a worker that needs a schema or command change **asks for it in its report**. The coordinator makes the change and tells both workers.
- **Worktrees:** each worker task runs in its own git worktree (Agent tool, `isolation: worktree`, `node_modules` symlinked). The worker first runs `git merge --ff-only master`.
- **Heavy commands:** every heavy command runs under `flock /root/projects/.heavy.lock` on the phone.
- **Task briefs** always contain: goal, files allowed, what to reuse (with paths), tests required, the "done when" check, the licence rule, and the report format.
- **Emergent insights:** every task report ends with an "Emergent insights" section (or "none"). These are unplanned connections, optimisations or features that the work made visible, including **third knowledge**: two components that together make a new third feature that belongs to neither. The coordinator logs the real ones in [`../future/future-upgrades-emergent-insights.md`](../future/future-upgrades-emergent-insights.md), and we read the log together at each phase gate. Nothing is forced.

## Phases and tasks

Each task is one worker run. The order inside a phase is top to bottom. The A and B columns run in parallel.

| Phase | Worker A (engine, sound) | Worker B (app, UI) | Gate (user tests only where marked 🎧) |
|---|---|---|---|
| **P1 Foundation** | **A1** ✅ Crackle fix: parameter glides, integrating envelopes, the adaptive buffer floor (done 2026-09-29, LABS §23). **A1b** ✅ (done 2026-09-29, merged c893f18) Transport follow-ups found in the B1 review: a seek keeps the live parameter values; an edit of a value is not a graph change (no rebuild while playing); a race-free `bind`; duck events computed from the window, not from beat 0. **A2** ✅ (done 2026-09-29, LABS §25) The DSP build records per module: WASM imports, measured CPU, latency, parameters and **licence** into `descriptor.json`; it fails on unlisted per-sample JS math imports; it confirms the licence of Zita. Also in A2: a tempo or loop edit while playing restarts the render at the audible position (left open by A1b) | **B1** ✅ Design tokens, the primitives Key, Tape, Knob and Fader, the Synth tab shell with transport bar, a minimal Rack, undo and redo, the Dev panel, Wake Lock; the app is cross-origin isolated (done 2026-09-29). **B2** ✅ (done 2026-09-29) `/api/songs` routes on the atomic store; `Envelope.source`; the secure dev bridge `/api/dev/bridge` + MCP `synth_live_*` tools; `studio licence-audit`. **B2b** ✅ (done 2026-09-29, LABS §24) An Origin and Host guard on the whole `/api/*` surface (a web page on another site must not be able to call the studio, above all the routes that spend); remove the workarounds in `audio.ts` that A1b made unnecessary; the small save edge cases from the B2 report | 🎧 Sliders move without crackle on the phone (**passed by the user, 2026-09-29**). Claude plays, seeks and edits the running page through the bridge (**passed in Chrome, 2026-09-29**, `~/pw/synth-bridge.mjs`). No spend verb is reachable from the bridge (**passed**) |
| **P2 Lite core** | **A3a** ✅ (done 2026-09-29, LABS §26) Kick v2 and Psy Bass v2 as below, on the TPT filter (the Moog version is kept as `psybass-moog`). **B5-kit** ✅ (done 2026-09-30) the Drums view and Drum Kit panel, the sample picker (kit, library with slicing, upload), the magic recipe (server-side ffmpeg, `packages/edit/src/process.ts`, routes `/api/samples/*`), live meters. **B5-bass** ✅ (done 2026-09-30) the envelope graph in sync mode, Sync and Link keys, the template bass locked to the tempo. **A-startup** (small, Worker A): dropouts in the first seconds after the audio starts when Play is pressed at once (the samples arrive after init and each `addSamples` rebuilds the engine while the player primes): load the song's samples before `ready`, or hold the rebuild until the ring is primed. **A-startup** ✅ (merged 2026-09-30; phone check pending) `addSamples` rebuilds in place with no new epoch while the player primes, once per step. **A5-synth** ✅ (done 2026-09-30, LABS §30) the **Sample Synth**: a chromatic native sampler (one sample, root note, 6 voices, the same sync AHDSR as the bass, TPT filter with link, glide, loop) for the forge's chunks and any wav/mp3 as notes. **A5-tune** ✅ `rootOf(chunk)` root note + confidence from the Sing pitch tracker. **B6-quick** ✅ (done 2026-09-30) Quick plates, four macros per instrument with the connections converter (`connections.ts`: converter from the target's spec, add/set with depth, sum, cycles refused, modulation ring), long-press context sheets (pads, knobs, rack rows). **The patch bay** (decided with the user 2026-09-30, insight T14; schema `packages/synth/src/schema/bay.ts`: `song.connections` rows source → target with converter, `song.surface` controls): **B6-bay** ✅ (done 2026-09-30) the **Macros tab**: a free grid canvas where sliders, knobs, XY pads and pads are added as needed, each cabled to anything through the table; views of the same table on every target knob (ring, "What moves this?"); rules enforced (no structural targets, no self-target, no cycles, master and return targets warned and capped, suggested cables first); a crossfade recipe (one melody on two instruments, one slider fades between them). **A8-sources** ✅ (done 2026-09-30, LABS §31) the engine applies the rows whose sources it owns: note velocity and pitch (per voice), strip meters (level, reduction; smoothed), song motion (section, bar, beat); later LFOs and envelopes as `modulator` sources. **A8-mod** ✅ (done 2026-09-30, LABS §33) LFO (6 shapes, tempo sync, retrigger), envelope follower and seeded random as modulator sources, deterministic at any chunk size and after a seek. **A8-gain** ✅ (done 2026-10-01) the converter curves `gain` and `equal-power`. **A3c** ✅ (done 2026-10-01, LABS §36) the Lite Synth (module `litesynth`): 2 oscillators (saw, pulse, triangle, sine) + sub, 24 dB low/high/band TPT filter with key tracking, sync AHDSR + link, filter ADSR, a per-voice LFO (5 shapes, tempo sync, retrigger or free from song time), pan spread; 1.36% of a core per voice. **B-litesynth** ✅ (done 2026-10-01) Add track on the Rack, the Lite Synth panel from the descriptor's plate tags, two factory Sounds. **A5** ✅ (done 2026-10-01, LABS §39) the audio player: audio channels play their patterns with rate stretch. **Shapes** (decided with the user 2026-10-01, insight T15; schema in `bay.ts`, reader `packages/synth/src/shape.ts`): painted curves as patch-bay sources: layers by hue, an optional second value z drawn as shade and thickness, the song clock (loop = a custom LFO, once = automation) and the note clock (a drawn envelope); painted freehand, with stamps (sine, saw, ramp, square, steps), on a step lane, or recorded from a control; a tile on the Macros canvas with a full-screen editor. **A9-shapes** ✅ (done 2026-10-01, LABS §41) the engine reads shape sources in the bay runtime. **A10** ✅ (done 2026-10-01, LABS §42) four engine gaps: audio voices follow block edits, a volume cable carries into post-fader sends, `keys.missingSamples`, per-voice and unit-wide cables compose. **B9-shapes** ✅ (done 2026-10-01) the editor (draw, points, stamps, steps, record, paint z; the tile with live dots). **B10-polish** ✅ (done 2026-10-01, LABS §43) the gaps list: the nav at 360 px, modulator tiles and panels, display names, Sound-row audition, pad mute, steppers for note values, the Forge's loading state, rings on effect knobs, `Sound.connections`. **A11-free** ✅ (done 2026-10-01, LABS §44: the sellable audit passes; user decision 2026-10-01: be free of licensing constraints): our own reverb in place of Zita, our own tempo/beat/key analysis in place of essentia.js (scored against the 106 library takes' stored results first), ffmpeg in place of lamejs for the voice mp3s, the old Moog bass removed; done when `studio licence-audit --profile sellable` passes. **The notes cycle (decided with the user 2026-10-01, in this order, each wired and checked before the next; separation of concerns):**
1. **Piano roll** ✅ built 2026-10-01 (LABS §46; Chrome and finger checks pending, then B11b wires the live engine in) (Roll tab, melodic tracks): tool keys Draw / Select / Erase, two fingers scroll and zoom; under the notes: velocity bars, slide flags, **accent** marks (`Note.accent`); slide and accent follow the **Roland TB-303** (slide: legato, gate held, about 60 ms glide; accent: louder, more filter envelope, shorter decay, and a build-up over consecutive accents, delivered as cable sources `accent` and `accent_build` and shipped wired in an "Acid" Sound for the Psy Bass); helpers: scale highlighting from the song's key with an optional lock, ghost notes of other tracks and the kick's hits on the ruler, chord and arp stamps, notes sound as they are placed and dragged.
2. **Drum roll** ✅ built 2026-10-01 (LABS §51; loading a pack's MIDI pattern waits for the wiring to `midiToDrumPattern`) (in the Drums tab, under the pads): like the piano roll but the rows are drums (kick, closed hat, open hat, snare, clap, ride…, the kick's own track included), cells off / on / accent, fills, swing, pattern length.
3. **Keys and recording:** a keys strip under the roll with record into the pattern (quantise strength), finger drumming on the pads into the drum roll with tap tempo, Web MIDI keyboards, and Sing an idea's screen. Needs the live input path (A3d) to feel immediate.
4. **Patch view:** components are **nodes**, cables are **embedded edges**: every component (control, modulator, shape, track, effect, return, master) is a node with its ports, and the song's cables and routing are drawn as edges between them; tap a cable to edit it, tap a source then a target to connect, switch cables on and off or solo one, and an **orb moving along each live cable** shows the data flowing. It draws what the song has; audio-rate patching stays for the PC.
**A12-acid** ✅ (engine part merged 2026-10-01, LABS §47; listening rounds, panel and Sounds open) (Worker A, after A3d; user request 2026-10-01): **Acid**, a one-voice acid bass module (`acid`, named Acid in the app; inspired by the Roland TB-303, whose name is a trademark and stays in the docs): saw / square toggle with the square shaped from the saw; a **diode-ladder low-pass** (about 18 dB/oct, resonance that squelches without full self-oscillation; the Faust library's model only if the licence scanner reports it permissive, else our own); cutoff, resonance, envelope amount, one decay envelope on the filter, a gate-shaped amp with a soft tail; accent (louder, more envelope, shorter decay, build-up over consecutive accents through `accent` and `accent_build`); slide (legato, about 60 ms); drive **after** the filter; tuned by ear with the user in listening rounds. Worker B: its panel from the descriptor, factory Sounds, and a "303 feel" switch in the roll (fixed half-step gate unless slid or tied).
**Acid is a melody and pattern synth, not a bass (the user, 2026-10-01).** The user owns a Behringer TD-3 and uses it with no connection to bass: psychedelic acid melodies and patterns, for its distortion, resonance and cutoff movement. The bass stays the Psy Bass with its tempo-locked method. To change (small, Worker B, light days): the name and blurb ("Acid", an acid line synth; never "acid bass" in the app), the Sounds' tags (`lead`, `acid`, not `bass`), the starting riff two octaves up in a lead range, a low cut on the track by default so it stays out of the kick and bass, and the Psy Bass factory Sound called "Acid" renamed or removed (coordinator's recommendation: remove; it blurs the two instruments). Idea for later, not scheduled: a 303-style step view (per step: note, octave, accent, slide, rest or tie), because the odd sequencer is part of the instrument's flavour.
**Superseded (2026-10-11): the current plan is `docs/reviews/how-it-works-2026-10-11.md` with `docs/reviews/implementation-plan-2026-10-11.md`. Historical: the plan approved 2026-10-02 was `docs/synth/plans/how-it-all-fits-2026-10-02.md`.** Nine phases: 1 the sound path (new-song defaults, headroom), 2 wiring mode, 3 the engine owns controls and macros, 4 modulation blocks (a shape placed by blocks; the two unused automation models retired), 5 the playlist (paint with a chosen pattern), 6 the modulation recorder (the control moves by itself on playback), 7 playing and recording notes, 8 the Patch view, 9 export. Pace: rapid development, typecheck and build per merge, the full tests and Chrome checks and a rendered demo at four checkpoints. Tasks: B19 (phases 1–2), A16 (phase 3).

**What sets the studio apart, and what follows from it (the user, 2026-10-02).** A mixer with channels as in FL Studio, *and* chains and connections made on the spot: the macros and the patch bay are the difference. Three consequences, in this order:

1. **Wiring mode (small, page only).** A switch in every panel, FX sheet and the mixer: while it is on, tapping a knob, fader or key marks that parameter "for connection" (Acid's resonance, a reverb's size, a delay's time, a level). In the Macros tab the cable picker then opens on **Marked** first, so setting up a controller is two taps. Marks are kept per song. The same marking is the first half of tap-tap connect (mark a parameter, tap a control: cabled).
2. **The playlist (the next big build).** Piano-roll and drum-roll patterns as blocks to arrange more than a loop; **modulation blocks** (a recorded or painted shape placed on the timeline, the home of the modulation recorder); **Lyria takes as audio blocks**. This is the middle ground between Lyria and the rest of the DAW. The song format already has lanes, blocks and the three pattern kinds; an offline render must carry what controls and macros do (LABS §53), which recorded modulation blocks solve.
3. **The macros belong to the patch bay (the Patch view, cycle step 4).** In the data they already do (one connections table). In the page the Macros tab is where controls are *played*; the Patch view shows the same controls as source nodes beside modulators, shapes and notes, with every cable in one place.

**A14-acid-rebuild, A15-vowel, B15-syllables, B16-parity, B17-acid-panel** ✅ (merged 2026-10-02, LABS §52). **A14-acid-rebuild** (Worker A): rebuild Acid by the 303 circuit research in seven audible steps (`docs/synth/acid-synth-design.md`). **A15-vowel** (Worker A, after A14) and **B15-syllables** (Worker B, now): the first two steps of the Wob (`docs/future/wob-synth-draft.md`, "The plan"): the Vowel insert effect and the three-letter syllable picker; no schema change. Wob steps 3–6 after 2026-10-23.
**A13** ✅ (Worker A, merged 2026-10-01, LABS §51): a song that gains a module type loads it without a reload (the Acid bug); MIDI file import and drum mapping; drum accent (`accent_gain` on the Drum Kit and the kick); the recorder; note repeat on the live engine; tap tempo and MIDI message parsing. The page wiring is cycle step 3.
**B12-roll-touch** ✅ (merged 2026-10-01, confirmed by the user's fingers, LABS §50) (Worker B, after the Acid panel, before the pack; from the user's phone test 2026-10-01): **draw short notes like the default pattern's** (the length key gets "Short" and "½" below one cell, and the last note touched sets the length of the next drawn note, as in FL Studio); Slide / Accent / Delete on a note's long-press sheet; narrow notes (under about 44 px) have no resize grips so any drag moves them, a vertical drag always changes pitch and keeps the start; a double tap on a note deletes it (one undoable change).
**B12-pack: use a sample pack folder** ✅ (merged 2026-10-01, LABS §50) (Worker B, after the Acid panel; user request 2026-10-01, on the pack `ALI3N KIT`: 928 WAVs in 17 type folders, 29 MIDI hat patterns): the obvious twin of the kit chop. A pack is a folder of one-shots already cut and named, so nothing is detected: the **folder name is the type** (KICKS, SNARES, CLAPS, HIHATS, OPENHATS, PERCS, 808, FX…), the **file name carries claims** (key, BPM) that are shown as claims and measured by DSP when the sample is used. The pack is **indexed in place, not copied** (737 MB); a sample is copied into the library only when it is used on a pad, a Sample Synth or the Forge, so songs survive the folder moving. Server: register a folder (only under allowed roots), list, preview, use; all behind the Origin guard, no path escapes. Page: a **Packs** tab in the sample picker (folders → files, tap to hear, Use), "Fill the kit" from a pack, "Save as kit". Licence recorded per used sample as the pack's name with terms unknown. Later, not now: the pack's MIDI hat patterns into the drum roll (cycle step 2).
**Earlier note (superseded): the Piano roll and the Patch view.** Piano roll: notes of a pattern per channel (draw, move, resize, select, slide flag, velocity, quantise strength; portrait and landscape; finger drumming and tap tempo belong with the drum grid beside it). Patch: on the phone, a map of what the song already has (the connections table and the routing tracks → returns → master): sources, targets, cables, tap to edit; audio-rate patching stays for the PC canvas. Question round before the brief. Also: the nav overflows at 360 px (Sing is cut off). **B-rings** (small, Worker B) rings on insert and strip knobs; a modulator panel (lfo/envfollow/random parameters from the descriptors) on the Macros tab or in the instrument's patch. **B6-sounds** ✅ (done 2026-09-30, LABS §34) presets as **Sounds** (instrument + sample + EQ/comp/sends; factory Sounds from the a4 auditions; user Sounds in the data folder; every panel opens on its preset chip). **B6-designer** ✅ (done 2026-10-01, LABS §37) the guided Lyria prompt designer by sound type (abstract sequence, texture, riser/SFX, lead/loop; prompt + lint + price; Generate is the only spend; measured BPM/key shown after; Save as Sound; export mp3/wav). **B6-forge** ✅ (done 2026-10-01, LABS §40) the Forge view: recipe on the whole take, the 1/16 grab window at the song's tempo (heard while dragging, Random), Grab → chunk asset → `rootOf` → a Sample Synth track or Sound. Decisions and the full brief: the plan file of 2026-09-30 ("The forge, Sounds and the simple surface"). **B5-chop** ✅ (done 2026-10-01, LABS §45) **Chop a kit file into hits**: a long file of one-shots (a free drum kit as one mp3) is split on silence into hits, each trimmed to its onset with short fades, typed roughly by cheap measurements (kick / snare / hat / cymbal / other), shown in the picker under the file's name with "Use for pad N" and "Fill the kit"; the chosen pads save as the user's own kit beside the starter kit; the licence is recorded as stated or `unknown`. Test material: the user's two Boom Bap kit files in Download. **A4-sync** ✅ (done 2026-09-30, LABS §28) the tempo-locked bass envelope: one step = 15000/bpm ms, hold in ms, decay and release as shares, forced release, slides re-arm, `env_link` to cutoff. **A3b-fx** ✅ (done 2026-09-29, LABS §27) the Lite effects: `eq3`, `delay`, `comp`, `limiter`, `space`, Zita with a low cut, send on/off, tempo to the delay, meters readable. **A3** Kick v2 (short default decay, click, clipper), PsyBass v2 (Moog/TPT switch with resonance gain compensation, **slide**, sub oscillator, **AHDSR, built-in drive**; user request 2026-09-29), a simple **compressor** for the bass (feed-forward, permissive code; enters Lite only if A2's CPU numbers allow), Ducker, 3-band EQ, limiter, one shared reverb and one shared delay as sends. Golden tests per module. **A3b** **Drum Kit**: a sample player in the engine (8 pads; tune, decay, filter, level, pan; choke groups), with a built-in free kit whose licence is recorded per sample. **A3c** **Lite Synth**: 2 oscillators, filter, AHDSR, one LFO (to cutoff, pitch or volume), 6 voices. **A3d** **Live input**: the instrument being played runs on the audio thread and is mixed with the render-ahead output, so keys answer at once (F07); then **note repeat** on the pads (hold a pad for a tempo-synced 1/16 or 1/32 roll, velocity from the finger's position). **A4** Automation-clip and macro playback in the engine; voice limits | **B3a** ✅ (done 2026-09-29) the Rack with budget line and solo, the Kick and Psy Bass panels built from the module's parameter list, the envelope editor, note names beside Hz, preset A/B. **B3** Rack and instrument panels: Psy Bass, Kick, Drum Kit, Lite Synth (envelope editor, note name beside Hz, preset A/B, the sample picker). **B4** Lite mixer: one strip at a time, the Track FX sheet (3-band EQ, reverb and delay sends, duck with a gain-reduction readout), **MONO/DIM** on the master. **B5** Playlist, piano roll (slide flag, quantise strength), **drum step grid** with **finger drumming** (taps on the pads while the loop runs are quantised into the drum pattern as one undoable take; insight T13) and **tap tempo** on a pad, **on-screen keys** with recording into a pattern, pattern search and filter. **B6** Export sheet, release report, **FL hand-off pack** (stems per channel, MIDI per part, tempo map, key, report; adds fflate), provenance check on export; autosave, versions and the crash draft in the UI | 🎧 Sound design passed by ear 2026-10-01 (kick, bass, drums: LABS §35). **First result:** a track with drums, bass and a synth line, made on the phone, saved, reloaded, exported, and opened in FL Studio with the right tempo |
| **PC migration** (migrated 2026-10-11) | Native Ubuntu 26.04 (migrated 2026-10-11; Ryzen 7 5800XT, 16 threads, 15 GB RAM, RTX 3060; repos in `~/Desktop/codex/my_project/`). Python helpers in `~/.local/bin` (uv, PyMusicLooper, Basic Pitch venv). Windows 11 for FL Studio plugins planned later (direction E) | Companion / FL Studio plugins planned beside FL Studio; direction E after Phase 3 | The studio runs natively on the PC; Windows 11 later for VST3/CLAP |
| **P3 Lite complete** | **A5** Audio Player unit, bounded asset service, stretch to the tempo (signalsmith-stretch live on the PC; a cached ffmpeg stretch on the phone), **Freeze** for a track, loopback latency calibration (**G**). **A6** PC analysis service: beats and downbeats, stems, chords; results cached by content hash. **A7** **Pattern Players** in `src/events/` (bass, arp, chords; seeded; they follow the harmony lane and the sections) | **B7** Lyria blocks: generate with the price chip, fit to the grid (downbeat correction), stems as lanes (PC). **B8** **Sing an idea** UI on the Sol-3 core (record, trace, review, use as). **B9** Harmony lane UI; Lyria prompts read the key and chords; frozen-track states | 🎧 **Second result, and Lite is complete:** a Lyria texture plays in time over the track; Sing an idea works on the phone and no voice leaves the device; a frozen track plays as audio |
| **P4 Full: expression** | **A8** Modulators (LFO, envelope, macro) and Morph support (a blend of four parameter sets, a glide over a musical length). Compressor, Pro EQ (delivered in DAW 2026-10-04, LABS §58–§59) | **B10** Automation editor superseded by painted shapes and modulation blocks (`ShapeEditor.tsx`, stamps, modulation blocks); Morph pad with Ride planned. **B11** Patch canvas (Phase 8: decision between @xyflow/react and custom canvas is still undecided; tap logic in `wire.ts`). **B4b** The full mixer: groups, 8 insert slots, landscape and desktop layouts. **B11b** Input: Web MIDI learn, XY pad, arpeggiator | 🎧 **Third result:** draw a cutoff sweep; morph between four sounds and record it; patch a macro to three targets |
| **P5 Full: FL and PC power** | **A9** Faust → CLAP and VST3 builds of Kick and PsyBass (the same `.dsp`). **A10** **Sound match** (a search over a patch's parameters against a reference; go/no-go on three references). **A11** **Local generator** experiment (go/no-go: useful risers and textures on the RTX 3060) | **B12** FL bridge: map our commands to FL through the MCP server where the API allows. **B13** Sound match and local generator UI (only if their go/no-go passed) | 🎧 Our Psy Bass loads as a plugin in FL. The go/no-go results decide what ships |

Roadmap items that are not scheduled here stay in the **Roadmap** below (R1 mix assistant, R2 AI producer, R3–R8, R10 extra cloud generators).

## The licence switch (built in P1, enforced from then on)

- `descriptor.json` for every module and `AssetRef` for every asset carry a `licence`.
- GPL code goes only into `packages/*-gpl/` packs or into separate helper processes (Python tools).
- `studio licence-audit --profile personal|sellable` lists what each profile contains, and fails if a GPL item is in the sellable profile.
- The coordinator checks every worker diff for new dependencies and their licences.

## Earlier milestone numbers → phases

The M-numbers stay as references (the review checklist at the end uses them).

| Milestone | Status, or where it lands now |
|---|---|
| M0, M1, S0, M2a | Done |
| M2b Engine hardening | Done, except: the transport follow-ups (**A1b**), the build measuring CPU and imports (**A2**), the live-input stage (**A3d**), and loopback calibration (**A5**) |
| M3 Lean DSP | **A1** (done), **A3**, **A3b**, **A3c**. The filter A/B and low-end fixtures are done (Sol-4) |
| M4 Synth tab | **B1**, **B2**, **B3** |
| M5 Mixer | **B4** (Lite), **B4b** (Full). The engine side is done in the compiler |
| M6 Playlist, piano roll, step grid | **B5** |
| M7 Export + save | **B6** (the backends are done: Sol-1, `render.ts`, `store.ts`) |
| M8 Lyria + synth | **A5**, **A6**, **B7** |
| M8b Sing an idea | **B8** (the core is done: Sol-3) |
| M9 Input | **A3d** (live input), **B5** (on-screen keys), **B11b** (Web MIDI learn, XY pad, arpeggiator) |
| M10 Patch canvas + macros | **A8**, **B11** |
| M11 Expansion | The Drum Kit and the Lite Synth moved to P2, and Freeze to P3, because Lite needs them. The rest comes after P5, driven by profiling: more effects, Poly Synth, Hats synthesis, auto-freeze (**F**), Worker partitioning |
| M12 Docs + samples | The coordinator keeps the docs current after every merge; the CC0 sample packs come with the Sampler |

**Memory rules (phone):**
- One studio server and one headless Chrome at 1× at a time.
- Every heavy command (tests, typecheck, builds, Faust compiles, renders) runs under `flock /root/projects/.heavy.lock`.
- Never `vite dev` and a build together.
- Stop the server before a heavy install.

## The yardstick: four gaps to a full mobile production app (2026-10-01)

From comparing honestly with FL Studio Mobile. The user's reading: this is the short goal list, and each item is done **our way** (the song is the bus, the patch bay, the tempo-locked method), not copied.

| Gap | What "done" means here | Where it is in the plan |
|---|---|---|
| **Arrangement** | The playlist: patterns as blocks on lanes, FL Studio model | after the notes cycle (B5 playlist) |
| **Export** | A full song rendered to WAV/mp3, plus the FL Studio hand-off (stems, MIDI) | "first result" |
| **Synths** | Subtractive with real Sounds, FM, then wavetables; Acid and the Wob as our own characters | Lite Synth Sounds and the FM synth done 2026-10-10 (LABS §60–§61); wavetables and the Wob (after 2026-10-23, on `fm.lib`) remain; `docs/future/notes-for-future.md` |
| **Effects rack** | EQ, compressor, limiter, drive, delay, reverbs at production quality | PC week (proper EQ, overdrive, limiting) |

Pro EQ delivered in the DAW (2026-10-04, LABS §58–§59): FX editor, channel/return/master inserts, wiring chips, atomic XY-band recipe, 58 ports, zero added latency, 4.335% per phone core. Handles show engine-applied values via B21. Standalone player remains in `tools/proeq/` (port 5180). Re-render of `proeq-daw-sweep.wav` on PC for user listening remains (Q10).

What is already different and stays the centre: the kick and bass method as an instrument, the patch bay with shapes, Lyria and the Forge. **The test of the whole list is one full song exported from this app.**

**Who the comparison is for (the user, 2026-10-01):** psytrance producers, not every mobile musician. A general app has to serve every genre; this one can be built around one genre's method (the 1/16 grid, the kick and bass relationship, acid lines, tempo-locked movement), so "as good" and then "better" are serious claims for that audience within a reasonable time of serious work. The way there is the usual one: do not reinvent the wheel; find other ways to use it, or change it.

## Roadmap: AI features (nothing spends without a click)

Items marked **scheduled** are tasks in the phases above. The others come after the three results.

| # | Feature | Idea | Effort / API cost (from the review) |
|---|---|---|---|
| **R1** | **Mix assistant** (first candidate) | "The bass is muddy" → a few bounded, reversible candidate changes (gain, envelope, duck, broad EQ), each with a loudness-matched before/after render and the parameter diff; you choose | L; DSP-only $0, optional Gemini comments ~$0.02–0.20 |
| **R2** | **AI producer** | "Make the second drop more intense, keep the bass motif" → validated command proposals over sections, roles and locked regions, rendered in context, one undoable accept | L; local $0, new Lyria clips only as priced proposals |
| **R3** | **Linked versions of an idea** | A Lyria phrase + its corrected MIDI + a synth version, with provenance, A/B and transformations | L; $0 for existing takes |
| **R4** | **Lyria takes → one-shots and exact fills** | Extract stabs, attacks and textures; sequence them locally; exact fills from fragments | M; $0 existing, $0.04 per new clip |
| **R5** | **Fit-and-audition** | Rank takes by fit in the arrangement: region analysis, half/double-time, downbeat correction, a loudness-matched preview in context | M; local $0 |
| **R6** | **Call-and-response** | Summarise a local phrase into a brief → a contrasting Lyria answer placed in gaps (text-mediated, not audio continuation) | M; ~$0.08 per two clips |
| **R7** | **RealTime conducted by sections** | Section plan or macro performance drives weighted prompts, density and brightness; recorded, then conformed | L; the RealTime price must be verified and capped first |
| **R8** | **Reference-track compare** | Loudness-matched regions, mono and quiet checks, spectral trends, a headphone check | M; $0 |
| **R9** | **Sing an idea, extensions** | Harmonise; bass/chords under the melody (local, seeded); beatbox → drums (user templates); sing → automation; sing a variation; "backing inspired by this idea" (a text brief shown with its price); a CREPE-tiny experiment | M each; local $0 |
| **R10** | **More generators behind one gate** ([`../future/multi-provider-music-generators.md`](../future/multi-provider-music-generators.md)) | Official APIs only (ElevenLabs Music first, then Stable Audio 2.5) as provider adapters behind `billedCall`: **inpainting** (repair 4 bars instead of a retake), **real stems** as audio blocks, exact length, a composition plan from our sections. No cookie proxies, no Suno/Udio until an official API exists. Starts after M8; M2a reserves `provider`/`licence`/`parentAsset` on assets now | PoC ~$2 with the user's click; then ~$0.10–0.30 per take (UNVERIFIED) |
| **R11** | **Draw automation** | **Superseded by painted shapes and modulation blocks** (decided 2026-10-02; `schema/song.ts` accepts and drops legacy `automation` clips; shapes are painted freehand or with stamps, and placed on lanes as modulation blocks; `ShapeEditor.tsx`) | M; local, $0 |
| **R12** | **Morph pad** (from the Claude design). **Scheduled: A8, B10** | Four stored sounds on the corners of an XY pad; dragging blends every knob live, tapping a corner glides over a musical length, "Ride" records the movement as automation. Built on macros and shapes (R11 automation clips superseded by shapes; Morph pad not built yet) | M; local, $0 |
| **R13** | **Harmony lane + Pattern Players.** **Scheduled: A7, B9** | A chord and key track for the song. Pattern Players are rule-based, seeded generators (bass, arp, chords) that follow it and the section markers, and write MIDI you can edit. Lyria prompts read the same key and chords | M; local, $0 |
| **R14** | **Sound match.** **Scheduled: A10, B13** (go/no-go) | "Make my synth sound like this": a search over one of our patches' parameters for the closest match to a reference (a Lyria pad, a sample). The result is an editable preset. It is approximate: good for layering, not exact clones. PC only | L; local, $0 |
| **R15** | **FL hand-off pack.** **Scheduled: B6** | One zip that FL Studio opens cleanly: stems per channel, MIDI per part, the tempo map, the key and the release report | S; local, $0 |
| **R16** | **Local generator on the PC.** **Scheduled: A11, B13** (go/no-go) | A free local engine beside Lyria (Stable Audio Small or ACE-Step on the RTX 3060) for risers, impacts, textures and repainting part of a take. Licence of the weights is checked before use | M; local, $0 |
| **R17** | **Lyria stems + grid fit (PC).** **Scheduled: A6, B7** | Local stem separation (an MIT-licensed checkpoint) and beat/downbeat tracking: a Lyria take becomes drums/bass/other stems as lanes, snapped to the grid | M; local, $0 |
| **R18** | **Claude drives the studio.** **Scheduled: B2**, then **B12** for FL | The secure bridge and MCP `synth_live_*` tools: Claude plays, seeks, edits and tests the running Synth tab. Later the same commands reach FL Studio where its API allows | M; $0 |

**What Lyria can't take:** it takes text (and images) only, not audio or MIDI melodies. So "inspired by my melody" means a text brief built from the notes. There is no exact duration, grid alignment, faithful motif or stems (LABS §4–7).

## Risks and fallbacks

| Risk | Fallback |
|---|---|
| Android pauses the render Worker for seconds | Pause/rebuffer/resume policy, adaptive ahead, Wake Lock, "audio lost", Freeze |
| Phone CPU too low | Measured budget meter, Eco, voice caps, auto-freeze |
| Faust won't compile on arm64 | Compile elsewhere; artifacts are committed |
| Eco/HQ difference is audible | Same musical settings; HQ region audition before export; golden tests per mode |
| Sing-to-notes looks sure but is wrong | Keep the performance; show uncertain notes; fast fixes; never an "AI accuracy %" |
| A cloud call slips past the budget or privacy rules | One `billedCall` wrapper; unknown price blocks; sensitive flag blocks |
| GPL code ends up in the sellable build | Licence recorded per module and asset; GPL only in packs or helper processes; `studio licence-audit --profile sellable` fails on it |
| The agent bridge becomes a way to spend or to reach the network | Loopback or token only; off by default; a fixed verb list with no spend verbs; a test asserts it |
| Two workers edit the same file | File ownership per role; contract changes only by the coordinator; one worktree per task |
| FL Studio's scripting API can't do what we need (it can't write notes from a device script) | The PC-day side experiment finds the limits early; the hand-off pack works without any FL API |

## Verification

**Every task**
1. The worker commits on its branch.
2. The coordinator reviews the diff: scope, licences of anything new, no spend paths.
3. The coordinator runs typecheck, the task's tests and the full suite (under the lock), then merges.
4. For a UI task, a Playwright screenshot at 412×900 (one browser at a time) goes to the user with the status report.
5. The coordinator updates this plan, LABS and memory.

**Phase gates:** the user tests only what needs ears or hands (🎧 in the phase table).

**Standing checks**
- `npm test` and `npm run typecheck` are green. The engine tests run in Node, with no Chrome (**A**):
  - schemas, commands, migrations, unroll, generators, SAG ports, determinism;
  - engine fixtures: event spans, retriggers, chunk sizes, seek, render-ahead == direct render, rebuffer;
  - golden audio per module (a DSP change updates a golden on purpose, with `UPDATE_GOLDENS=1`);
  - the sing-to-notes fixtures, including the ABC golden;
  - export transcodes checked with ffprobe; the release report checked against ebur128;
  - cloud policy (an unknown price blocks; RealTime needs confirm).
- Security and privacy:
  - the API stays loopback-only; no keys in `dist/`;
  - the bridge exposes no spend verb;
  - no voice or sensitive media leaves the device without consent;
  - SAG code carries Apache-2.0 headers;
  - `studio licence-audit --profile sellable` passes.

## Checklist: where each review finding lands

The M-numbers below map to tasks in **Earlier milestone numbers → phases**.

| Id | Lands in | Id | Lands in |
|---|---|---|---|
| F01 time/automation | Song model; M2a | F16 spending policy | Cloud policy; S0 |
| F02 recovery/undo | Persistence; M2a, M7 | F17 privacy table | Cloud policy; S0 |
| F03 accessibility | M4 | F18 doc contradictions | S0; M1 row |
| F04 invariant tests | Verification; M2a, M2b | F19 AI producer | R2 |
| F05 transport | Transport; M2b | F20 mix assistant | R1 |
| F06 event order | Audio; M2b | F21 linked versions | R3; derived patterns |
| F07 live + playback | Transport; M2b | F22 RealTime conducted | R7 |
| F08 module ABI | Module ABI; M2a, M2b | F23 one-shots/fills | R4 |
| F09 continuous export | Render; M2b | F24 call-and-response | R6 |
| F10 underruns | Transport; M2b | F25 fit-and-audition | M8 basics; R5 |
| F11 filter A/B | M3; Sol-4 | F26 kick/bass fixture | M3; Sol-4 |
| F12 scheduling perf | M2b; M11 | F27 smoothing/quality | Song model; M3 |
| F13 command API | Persistence; M2a | F28 mastering order | Render; M7; Sol-1 |
| F14 asset service/Freeze | M8; M11 | F29 release report | M7; Sol-1; R8 |
| F15 milestone re-cut | Milestones | Hum-to-MIDI review | Sing an idea; M2a, M2b, M8b; R9 |
| **A** Node engine tests + golden audio | M2b | **E** content-addressed cache | S0, M2b, M8 |
| **B** measured CPU + meter | M2b, M4 | **F** auto-freeze | M11 |
| **C** parameter block + adaptive ahead | M2b | **G** loopback calibration | M2b, M8b |
| **D** pre-render while stopped | M2b | **H** Wake Lock | M4 |
