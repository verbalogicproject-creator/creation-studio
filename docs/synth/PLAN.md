# Plan: Synth tab, a modular synth and DAW in Creation Studio (Faust + shared-memory engine)

## Context

Creation Studio (`~/projects/creation-studio`, S0–S8 done and pushed) makes music with Lyria, voices and images, and has an ffmpeg Edit timeline. Lyria can't hold an exact grid (LABS.md), so the grid-exact parts are synthesised locally: kick, psytrance rolling/gallop bass, hats and arps. Lyria takes become audio blocks. The author wants a **Lyria + DAW hybrid**, built **modular-synth / VST style**: every instrument, effect, sequencer and modulator is a self-contained module that can be added, removed and patched.

**Re-planned 2026-09-29** after an outside review by GPT-6 Astra: [`reviews/astra-2026-09-29.md`](reviews/astra-2026-09-29.md) (findings F01–F29) and [`reviews/astra-hum-to-midi-2026-09-29.md`](reviews/astra-hum-to-midi-2026-09-29.md). Every must-include and should-include finding is in the milestones below. Feature ideas are in the **Roadmap**. Improvements A–H are our own, prompted by the review. The checklist at the end maps each one to where it lands.

**User decisions (2026-09-29):**
- **Engine: Faust DSP in our shared-memory engine.** Every Faust module type is instantiated once in one WASM memory, and each voice or effect is a region of it. Playback renders ahead on Workers. This replaces the first choice, one WAM2 node per module: Chrome on the phone allows only about 7–14 WASM memories per page (LABS.md §18–19). Modules stay self-contained, with a descriptor, ports and parameters. WAM2 stays only as an optional adapter for outside plugins.
- A new **Synth** tab inside Creation Studio.
- **Better-quality effects with many parameters:** a clean, configurable reverb, better distortion, delay. Heavy effects get **quality modes**: Eco for live playback on the phone, HQ for export. The musical settings stay the same across modes.
- A **mixer** with volume, pan, insert FX, sends/returns and groups, for real routing.
- An **FL-style playlist** of reusable audio blocks and piano-roll MIDI pattern blocks, placed many times on free lanes.
  - It is **the one arranger**. The Edit tab stays for quick audio edits, and its renders become audio blocks.
- **Save and export:** full song state with autosave and versions.
  - Mixdown **WAV + MP3 with quality settings**, **MIDI**, and the **project** as `.json`/`.zip`. No stems.
- **Input:** touch piano roll and step grid, on-screen keyboard and XY pad, USB/Bluetooth MIDI keyboard, Lyria → MIDI.
  - **New: "Sing an idea"**: sing or hum a melody into the mic, and it becomes editable notes, used as lead, bass, chords or arp. It is fully local. It arrives right after the second result (**M8b**).
- **Reuse from SAG-synth, each part made modular:** envelope, drive, duck, note scheduler, psy patterns, and the Knob, EnvelopeCurve, XYPad and PianoRoll controls (Apache-2.0 headers + NOTICE).
- **Order of the three first results:** psy kick + rolling bass, then Lyria + synth, then the patch canvas.

Research: `research/research-engine-stack.md`, `research-ui-samples.md`, `research-lyria-hybrid.md`, `research-sag-synth.md`.

## Recommended order, and why

1. **Safety and contracts first (S0, M2a, M2b).** The cloud spending and privacy rules must hold before more features are added. Song time, automation, commands, the module ABI and the transport are expensive to change once the UI depends on them.
2. **Psy kick + rolling bass.** This vertical slice goes through the engine, mixer, playlist and export with a **lean** module set: Kick, PsyBass, Ducker, EQ, one reverb, a limiter.
3. **Lyria + synth.** It needs the playlist, audio blocks and tempo sync. It adds stretching, loops and Lyria → MIDI, and a minimal melodic synth is brought forward for it. **Sing an idea** follows directly, because it uses the same piano roll and melodic synth.
4. **Patch canvas + macros.** A second view of the proven graph, built on real modules. Nothing about the modular design is postponed: only the canvas UI is.
5. **Expansion** (more effects, Poly Synth, Freeze, parallel Workers), driven by profiling and musical need.

## Architecture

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
  - `src/host/` (DOM): `engine-graph.ts`, `transport.ts`, `meter.ts`, `midi-in.ts`, `mic-capture.ts`.
  - `src/node/` (server): `store.ts` (atomic), `render.ts` (continuous export in a Node worker).
- **`packages/synth-dsp`**: Faust sources in `dsp/*.dsp`.
  - `scripts/build.ts` compiles one module at a time (hash-skipped) into `apps/web/public/wam/<id>/`, including the shared-memory build. The output is **committed**, so the phone never compiles during a build.
  - The build also records WASM imports and a measured CPU cost per voice/instance in `descriptor.json`, and fails on new per-sample JS math imports (**B**).
  - `runtime/`: the worklet and Worker glue around `EngineCore`, and `faust-wam.js` (the optional WAM2 adapter).
- **Web:** `apps/web/src/pages/Synth/`:
  - Page: `index.tsx` with the sub-tabs Rack | Playlist | Mixer | Patch | Mod, and the Edit/Play lock.
  - Views: `Rack.tsx`, `Playlist.tsx`, `PianoRoll.tsx` (SAG port), `StepGrid.tsx`, `Keys.tsx`, `Sing.tsx`, `Mixer.tsx`, `PatchView.tsx` (lazy-loaded `@xyflow/react`), `ModView.tsx`.
  - Controls: `controls/{Knob,ModRing,EnvelopeCurve,XYPad,EqCurve}.tsx`. Ranges come in as props, and the styling uses the `styles.css` tokens.
  - A `synth` entry is added to `PAGES` in `App.tsx`.
- **Server** (`apps/server/src/index.ts`):
  - `/api/songs`: commands with base revision + idempotency key; `/versions`; render jobs (`render_region`, status, cancel); `export.mid|json|zip`.
  - `POST /api/assets/upload` → `addAsset`.
  - COOP/COEP headers today only for `/synth-spike*` and `/wam/*`; **app-wide in M4**, after checking every asset, worker and entry point.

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

## Milestones (each ends with tests, a commit and memory-safe verification)

| # | Milestone | Done when |
|---|---|---|
| **M0** ✅ | SAG-synth safety: git, private GitHub, encrypted backup | Done 2026-09-29 |
| **M1** ✅ | **Spike** (`/synth-spike.html`) + M1b (engine core, sleeping voices, render-ahead). Result: **feasible**. Compile 150–205 MB; offline renders bit-identical; 12 voices + 6 Zita sounded good on the phone with render-ahead. **Still open**: the ring ran dry for 4.5 s in 60 s when Android paused the Worker (handled in M2b) | Done 2026-09-29 |
| **S0** | **Cloud safety** (F16–F18):<br>• the `billedCall` wrapper + reservations; unknown price blocks;<br>• RealTime needs `confirm` + a cap; honest tool wording;<br>• judgement cache (**E**);<br>• endpoint privacy table;<br>• `describe()` never falls back to Gemini's numbers;<br>• superseded advice marked in LABS and the research docs;<br>• the `toMidi` wrapper gets a unique job directory, an explicit result path and cancellation | Tests: an unknown-price call is refused; RealTime without `confirm` is refused; the ledger records judge calls; a cached judgement costs nothing; `npm test` green |
| **M2a** | **Contracts** (F01, F02, F04, F08, F13):<br>• schemas: song + tempo map + sections, automation, patch graph + validator, module descriptor, assets, takes, privacy, commands, migrations;<br>• `commands.ts` with revisions and diffs; `unroll.ts`; `midi.ts` at PPQ 960 (Sol-2);<br>• the atomic `store.ts`;<br>• minimal MCP/CLI: `validate_song`, `apply_commands`, `inspect_region`.<br>(M2 part 1 is done: SAG ports, RNG, WAV, 22 tests) | vitest: schema round-trip, migrations, cycle rejection, command diffs + stale-revision refusal, unroll fixtures (loop crossings, same-pitch overlaps, swing, tempo map), MIDI round-trip |
| **M2b** | **Engine hardening** (F05, F06, F07, F09, F10, F12; **A–E, G**):<br>• `EngineCore` moves into `packages/synth`, with Node tests and golden audio;<br>• the whole graph renders per event span; stable order; generation tokens; MIDI dispatch;<br>• the graph compiler: routing, sidechain, latency compensation;<br>• the transport protocol: cursors, epoch, parameter block, command queue, adaptive ahead, pre-render;<br>• the underrun policy;<br>• the live + playback final stage;<br>• the loopback calibration API;<br>• continuous Node export + render identity;<br>• the build measures CPU and imports | Fixtures: a param change at frame 64 affects effects from 64; retrigger order; any chunk size gives identical PCM; seek during a release; a loop crossing; render-ahead PCM == offline PCM; a stalled Worker raises an error; the golden hashes are stable |
| **M3** | **Lean DSP** (F11, F26, F27):<br>• Kick, PsyBass, Ducker, EQ, Zita, limiter;<br>• smoothing; Eco/HQ contract; sample rates;<br>• the **PsyBass filter A/B matrix** (Sol-4) → the user listens;<br>• the **kick/bass low-end fixture** (Sol-4) | Each module renders; the EQ is within 0.5 dB of Faust; the user approves the filter and the low end by ear |
| **M4** | **Synth tab** (design source: `design/HANDOFF.md`, Claude design @ d00335ea55; Stitch design to compare) (F03, **B** meter, **H**):<br>• frontend-design pass; Rack; transport UI with "audio lost", Stop/Panic and the CPU meter;<br>• COOP/COEP app-wide after checks; an unsupported-browser screen;<br>• knobs with number entry and ± buttons; a tap alternative for every drag; page zoom kept;<br>• Wake Lock | Playwright 412×900: add kick + bass + reverb, play, reload, same state; accessibility checks |
| **M5** | **Mixer:** strips, inserts, sends/returns, groups, solo/mute, meters, sidechain matrix (on the M2b compiler) | Muted = silent; a send reaches its return; impulse routing/latency tests |
| **M6** | **Playlist, pattern blocks, piano roll, step grid, Psy Bass Pattern, basic on-screen keys** (keys moved earlier to expose hybrid latency) | A 16-bar kick + rolling bass song plays; editing a pattern updates all copies; "make unique" works |
| **M7** | **Export + save** (F28, F29; Sol-1):<br>• the mastering order; WAV/MP3 quality settings; MIDI; the project zip;<br>• autosave + versions + crash draft per the protocol;<br>• the release report.<br>→ **First result** | ffprobe per format; round-trips; the report matches ebur128; a draft conflict is offered as a branch |
| **M8** | **Lyria + synth** (F14, F25 basics):<br>• the Audio Player; the **bounded asset service** (chunked, peak summaries, byte budget);<br>• manual downbeat correction; cached stretch; audio → MIDI;<br>• the **minimal melodic synth**.<br>→ **Second result** | A conformed Lyria phrase plays on the grid and resynthesises through the melodic synth |
| **M8b** | **Sing an idea v1** (Sol-3 core + UI; **G** calibration UI) | The ABC golden passes; one real sung phrase becomes an editable lead + bass on the phone; a network check shows no voice leaves the phone |
| **M9** | **Input:** Web MIDI (USB and BLE tested separately), XY pad, arpeggiator, recording with calibration | Recorded phrases land quantised in a pattern |
| **M10** | **Patch canvas + macros:** React Flow canvas and macro matrix over the proven graph; one LFO; one event-routing action.<br>→ **Third result** | Tap-to-connect makes a typed edge; one macro drives several parameters; a note press triggers an action |
| **M11** | **Expansion** (F12, F14; **F**): the modules in the expansion table, **Freeze + auto-freeze**, Worker partitioning only after profiling (independent voices before shared effects, fixed summation order) | Profile-driven; the golden tests stay green |
| **M12** | **Docs + samples:** README, CLAUDE.md, architecture.mmd, LABS, NOTICE, the CC0 packs | `npm test` green; full E2E passes |

**Memory rules:**
- One studio server and one headless Chrome at 1× at a time.
- Faust compiles one at a time.
- Never `vite dev` and a build together.
- Stop the server before a heavy install.
- **One Sol task at a time.**

## Parallel work with Sol (`codex exec --model gpt-6-sol`, effort medium)

Self-contained tasks in files I don't touch run in parallel with my milestones.

**Safety rules:**
- Each Sol task gets **its own git worktree and branch**: `git worktree add ../creation-studio-sol -b sol/<task>`, then `codex exec -C ../creation-studio-sol -s workspace-write`.
- The prompt lists the only files Sol may create or edit.
- Sol runs only its own vitest paths and typecheck: no servers, no Chrome, no paid APIs.
- It commits on its branch. I review the diff, run the full `npm test` + typecheck, then merge.

| # | Task | Sol's files | Runs during |
|---|---|---|---|
| **Sol-1** | Export backend: `transcode()` (formats, SRC, dither once, decoded-MP3 peak check) + `releaseReport()` | `packages/core/src/ffmpeg.ts` (new functions only), `packages/core/test/transcode.test.ts`, `packages/analysis/src/report.ts`, `packages/analysis/test/report.test.ts` | S0 |
| **Sol-2** | MIDI files at PPQ 960 (tempo/meter map, a track per channel, note-id sidecar) with `@tonejs/midi` | `packages/synth/src/midi.ts`, `packages/synth/test/midi.test.ts`, `packages/synth/package.json` | M2a |
| **Sol-3** | Sing-to-notes pure core + a seeded synthetic "la la la" fixture + the ABC golden test | `packages/synth/src/sing/*`, `packages/synth/test/sing.test.ts` | M2a/M2b |
| **Sol-4** | DSP audition tools: the PsyBass filter A/B matrix + the kick/bass low-end fixture (WAVs + report) | `packages/synth-dsp/dsp/psybass-tpt.dsp`, `packages/synth-dsp/scripts/audition-*.ts` | M2b |

## Roadmap: AI features (after the three results; nothing spends without a click)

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

| **R11** | **Draw automation** (FL-style automation clips) | Drawn curves for any parameter (channel volume, filter cutoff, reverb wet, macros), placed and repeated on the playlist like patterns. "Right-click a knob → Create automation clip"; tap to add points, drag to move, curve tension handles, a pencil tool whose freehand line is simplified to points. Foundations already in the core: stable parameter addresses and `automation` clips in the song schema (M2a), sample-accurate parameter changes and smoothed ramps in the engine (M2b). Needs: transport playback of clips (engine ramps), DSP smoothing (M3), and the editor (after M6) | M; local, $0 |

| **R12** | **Morph pad** (from the Claude design) | Four stored sounds on the corners of an XY pad; dragging blends every knob live, tapping a corner glides over a musical length, "Ride" records the movement as automation. Built on macros (M10) and automation clips (R11) | M; local, $0 |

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

## Verification

- `npm test` (vitest, Node; no Chrome needed for the engine thanks to **A**):
  - schemas, commands, migrations, unroll, generators, SAG ports, determinism;
  - **engine fixtures**: event spans, retriggers, chunk sizes, seek, loop, render-ahead == offline, a stalled Worker;
  - **golden audio** per module;
  - the sing-to-notes fixtures, including the ABC golden;
  - export transcodes checked with ffprobe; the release report checked against ebur128;
  - cloud policy (an unknown price blocks; RealTime needs confirm).
- Playwright E2E on the built app (412×900, 1×, one browser at a time): Rack → Playlist → Mixer → Export, then a Lyria block, then Sing, then the Patch view. Screenshots are shown before each milestone is declared done.
- The user checks on the phone after M3 (filter and low end), M7, M8, M8b and M10: glitches, sound quality, feel. Warm-device and app-switch runs are done one after another.
- Security and privacy:
  - the API stays loopback-only; no keys in `dist/`;
  - SAG code carries Apache-2.0 headers;
  - no voice or sensitive media leaves the phone without consent.

## Checklist: where each review finding lands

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
