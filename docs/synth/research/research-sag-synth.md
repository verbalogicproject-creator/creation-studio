# SAG-synth: analysis for Creation Studio

Researched 2026-09-29, read-only. Local copy: `~/projects/SAG-synth`. Remote: `github.com/verbalogicproject-creator/SAG-synth` (public, Apache-2.0).

## 1. What it is

**Stack.** React 19, Tone.js 15 (Web Audio), zod 4, idb, @tonejs/midi, Vite 8, TypeScript 7 and Vitest 4, with browser tests run through Playwright/Chromium. It uses no AudioWorklet and no WASM. Decision D5 explicitly says "no AudioWorklet in v0.1", and the `custom` wave shape is rejected by the validator for that reason. zustand and zundo are installed but unused.

**Architecture.** Four layers, and a test enforces them (`src/tests/contract.test.ts`):
- `src/core/`: pure domain code that uses only zod. It holds commands (a union of verbs), zod schemas (`schemas.ts` defines about 125 finite `PARAM_PATHS` with range specs), a pure reducer, undo/redo history, a pure voice allocator, the event journal and the pure sequencing logic.
- `src/runtime/`: the only code that imports `tone`. It contains `ToneRuntime`, `SynthInstrument`, `ChannelStrip`, the AHDSR envelopes and offline rendering.
- `src/app/`: the dispatcher (validate, then reduce and record history, then allocate, then runtime, then journal, then persistence), IndexedDB persistence, MIDI import, and dev/native command bridges. On the remote there is also an MCP server in `scripts/sag-mcp.mjs`.
- `src/clients/`: the React UI. `debug/` holds the old debug UI and `synth/` the designed phone UI.

Every state change is a journaled command, and replaying the journal rebuilds the state exactly. That was designed so an AI agent can play the synth through the same command surface as the UI.

**Local vs remote: which is newer.**
- **The local copy is newer in code but is not a git repo.** It is a snapshot copied on Sep 27 with no `.git`, and it is missing `scripts/`, `fixtures/`, `public/`, `README`, `ROADMAP`, `arch/` and `design/`.
- Local `src` is about 39k lines. The remote HEAD `243f719` (last push 2026-09-17) is about 27k lines.
- The local copy has unpushed work that is not on the remote: AHDSR envelopes, the kick channel, the psytrance pattern and preset, channels/mixer strips, the transport pump, the piano roll and sequencer view, WAV export, the session/library and sidechain duck. Among the files it adds are `core/ahdsr.ts`, `core/patterns/psy.ts`, `core/schedule.ts`, `core/duck.ts`, `runtime/channel-strip.ts`, `runtime/render-song.ts` and `clients/synth/roll/*`.
- The remote has 1 branch, 0 PRs and 0 issues. Commits run from 2026-07-30 to 2026-09-17.
- Because `vite.config.ts` imports `scripts/`, the local copy does not build as-is. Restore `scripts/` and `fixtures/` from the remote first.

**Size and tests.** There are about 794 `it()` cases across about 70 test files, in three projects: `core` runs in Node, and `audio` and `dom` run in real headless Chromium. In an earlier run, done in a scratch copy and not in the repo:
- `tsc` passed.
- `vite build` succeeded (a 737 kB JS bundle).
- The `core` project had 492 of 499 passing. All 7 failures were from `fixtures.test.ts`, because I had used the remote's older fixtures against the newer local schema.
- The audio tests `ahdsr`, `transport` and `channels` passed 30 of 30.
- The full audio+dom run was stopped for memory reasons.

**Last activity.** The remote was last pushed on 2026-09-17. The local snapshot's files date from 2026-09-27, but the underlying work is probably from around 09-18 to 09-26, judging by in-code notes such as "Eyal, 2026-09-18".

## 2. Feature inventory against the wish list

| Wish | Status | Where / notes |
|---|---|---|
| Oscillators | **Have** | Up to 3 slots per voice. Shapes are sine, triangle, saw, square, pulse, pwm and noise, plus fat/unison (count, spread), octave, detune, level, pan and pulse width. `runtime/synth-instrument.ts`, `core/types.ts`. There are no wavetables. |
| EQ | **Partial** | A fixed 5-band peaking EQ at 250/530/1120/2360/5000 Hz, with gain per band only. It has no movable frequency or Q and no low or high cut. |
| AHDSR envelopes | **Have (good)** | Attack, hold, decay, sustain, release, with a linear, exponential or logarithmic decay curve. There are amp and filter envelopes, and the filter envelope can be linked to the amp. Both envelopes can also be used as modulation sources. The UI has draggable handles on a fixed time axis. `core/ahdsr.ts`, `runtime/ahdsr-envelope.ts`, `clients/synth/controls/EnvelopeCurve.tsx`. |
| Filters | **Have** | `Tone.Filter` with 8 types, slopes of -12 to -96 dB, Q, drive before the filter (tanh), and a filter envelope applied in cents on `detune` so changes ramp instead of clicking. |
| Kick synth | **Partial** | A `Tone.MembraneSynth` with tune, punch (real octaves), pitch decay, decay and level (`runtime/tone-runtime.ts` ~L167-210, `clients/synth/KickPanel.tsx`, `core/song-params.ts`). The "C6 real kick" with click, drive, sweep curve and tail was planned but not built. |
| Psytrance rolling bass | **Have** | A "Psy Roll" preset (`core/state.ts` `psyRollPreset`, with its sources cited). There are roll and gallop pattern generators (`core/patterns/psy.ts`), a note-scheduled sidechain duck (`core/duck.ts`) and a 1/16 filter "mod rate" (`core/mod-rate.ts`). |
| Arpeggiator | **Missing** | It exists only as a Stitch mockup on the remote (`design/stitch/roadmap/arpeggiator`). |
| Step sequencer | **Partial** | A 16th-note grid inside the piano roll, with `STEPS_PER_BEAT = 4` and `patternLength` up to 64. There is no dedicated drum-step UI; only a mockup exists. |
| Piano roll | **Have** | `clients/synth/roll/PianoRoll.tsx` (895 lines) is a DOM-based, touch-first, landscape editor. It has a velocity lane, pinch-zoom, and commits one command per gesture. |
| Song / timeline | **Partial** | A linear song with tracks, a loop region, swing, mute and solo, and a `Tone.Transport` pump (`core/schedule.ts`, `core/seq-voices.ts`). It has no playlist of pattern blocks and no arrangement view ("SAG-DAW" was only planned). |
| Effects | **Partial** | A fixed serial chain: distortion (tanh), chorus, delay, Freeverb reverb, EQ, then a master limiter and safety clip. There is one shared chain, so there are no per-channel inserts ("C7"/Phase G were planned). |
| Persistence | **Have** | IndexedDB session autosave, a preset library, and file export/import with schema migration. `core/session.ts`, `app/persistence/idb-persistence.ts`, `app/session-sync.ts`, `clients/synth/LibrarySheet.tsx`. There is also offline WAV export (`runtime/render-song.ts`). |
| Macros (one knob to many params; node canvas) | **Missing** | Only a mockup exists (`design/stitch/roadmap/macro-performance`, marked "undecided"). The closest existing thing is the mod matrix: 4 LFOs, velocity and the 2 envelopes as sources, up to 8 routes with signed depth, and 13 of 31 destinations actually wired. Effect and EQ destinations are declared but not wired. |
| Note press triggers other things | **Missing** | Note-on only feeds velocity and the per-voice envelopes. There are no event-to-event links. |
| MIDI | Partial | MIDI file import exists (`app/midi/`) but has no UI. There is no Web MIDI input. |
| Extras | Have | An XY pad (continuous pitch, with Y mapped to any parameter), a mixer-style channel rack (`ChannelBar.tsx`) and audio telemetry. |

## 3. Quality assessment

**Strong and reusable:**
- **Engineering discipline.** Almost every design decision is backed by a measurement and a test that runs against rendered audio. The file headers document real Tone.js traps:
  - MembraneSynth's `octaves` is actually a frequency multiplier.
  - `Tone.Distortion`'s `amount` behaves mostly as a volume knob.
  - `FrequencyEnvelope.baseFrequency` cannot be ramped, so the cutoff is moved onto `detune`.
  - A Panner collapses the signal to mono and costs 3 dB at centre.
  - `Tone.Limiter` adds a 6 ms lookahead delay.

  These notes alone are worth a lot.
- **Click-free parameter writes.** Patches are diffed by section (`runtime/patch-sections.ts`), every audio-rate write is a 20 ms ramp (`runtime/tone-shared.ts` `writeParam`), and the client sends at most one dispatch per animation frame (`clients/synth/param-coalescer.ts`).
- **Pure and portable sequencing core.** `core/schedule.ts` implements a lookahead pump that snaps windows to the grid. That fixed real double-trigger and dropped-note bugs seen on the phone. `core/seq-voices.ts` handles allocation at schedule time, and `core/duck.ts` computes the sidechain curve. All three are free of Tone and are tested.
- **AHDSR** envelope maths plus the Tone subclasses.
- **Modulation-depth model.** Depth is signed, and each destination has its own curve (linear, octaves or dB). `core/modulation.ts` warns when summed routes overflow a parameter's range.
- **Phone UI components**: a vertical-drag Knob (a second finger switches to fine mode), `EnvelopeCurve`, `XYPad` and `PianoRoll`. All of them take their ranges from the parameter specs and meet a 44 px touch minimum. Research notes on Android touch audio are in `synth-research/final/4c9cb5bb/lp2-*` on the remote.

**Weak or limiting:**
- **Performance ceiling.** Tone.js runs on the main thread. A disabled effect chain costs the same CPU as an engaged one, because `wet` is only a crossfade: about 0.24x realtime on the phone for a single chain. The limiter adds 6 ms of latency. `latencyHint` is left at its default. Heavy Tone node graphs per voice limit polyphony on a 3.5 GB phone.
- **Rigid, deeply coupled contract.**
  - The frozen, finite parameter-address union (at most 3 oscillators, 4 LFOs and 8 routes) makes any structural change a schema bump plus edits to an 822-line contract test.
  - The journal/replay/agent machinery is a heavy fit for Creation Studio's needs.
- **Rough edges.**
  - 18 of 31 modulation destinations are not wired.
  - There is one shared effects chain.
  - The 737 kB bundle has no code splitting.
  - The local copy is not version-controlled and has not been pushed.

## 4. Modularity against a modular-synth / VST-style contract

The short answer is that it is not modular.
- **No common module interface.** No generic `Module { inputs, outputs, params, process/connect, serialize }` exists. `SynthInstrument` is a monolithic class. It builds a hard-wired voice (`VoiceNodes`: oscillator slots, then drive, filter, amp envelope, gain and panner), plus LFOs and route scalers. `ToneRuntime` owns the fixed effects chain, the master stage, the kicks, the duck and the transport. `RuntimeAdapter` (`core/runtime-contract.ts`) is an instrument-level seam (`applyPatch`, `noteOn`/`noteOff`, `applySong`, transport), not a per-module one.
- **No free patching.** The signal path is fixed by design. The README says the chain "is fixed-shape and never rewired", so that replay stays deterministic and reconnecting mid-note cannot click. The mod matrix is the only routing, and it is limited to 8 routes to a declared, finite list of destinations. Audio routing between modules is not possible.
- **No serializable patch graph.** What gets serialized is a fixed-shape preset document (`SynthPreset`: voice, effects, master) plus a song document. It has no nodes or edges. `arch/bus-routing.ngf.md` on the remote argues for an FL-Studio-style model (channels, then numbered inserts with 10 ordered slots, sends, cycles refused in the UI). That is a mixer model, not a free graph, and it was never built.
- **What would port cleanly into a module contract.** These are all units with clear inputs, outputs and parameters, but each needs a wrapper:
  - The AHDSR envelope (`core/ahdsr.ts` plus `runtime/ahdsr-envelope.ts`) as an envelope/CV module.
  - The tanh drive/distortion curve (`tone-shared.ts`) as a waveshaper module.
  - The kick (the MembraneSynth wrapper plus `KICK_PARAM_SPECS`).
  - The oscillator slot (OmniOscillator, level and pan) as an oscillator module.
  - The filter plus the cents-based cutoff trick as a filter module.
  - The LFO plus the signed-depth scaler as the "edge" semantics for modulation cables.
  - The duck curve as a trigger-to-gain module.
  - Pure note generators and processors: `psyPattern`, `schedule`/swing and `seq-voices`.
- **What would not port.** The dispatcher, journal, finite `PARAM_PATHS` union and contract test. The whole `ToneRuntime` class, whose fixed chain and section diffing assume a fixed shape. `ChannelStrip` (reusable only as an idea).

## 5. Recommendations for Creation Studio

**Port (copy with small edits, keeping Apache-2.0 attribution):**
- `core/ahdsr.ts` and `runtime/ahdsr-envelope.ts`
- `runtime/tone-shared.ts` (`writeParam` ramps and the tanh drive curve)
- `core/duck.ts`
- `core/schedule.ts` (window pump plus swing) and `core/seq-voices.ts`
- `core/patterns/psy.ts` and the `psyRollPreset` values
- `core/scale.ts` (knob taper) and `clients/synth/param-coalescer.ts`
- The controls `Knob.tsx`, `EnvelopeCurve.tsx` and `XYPad.tsx`, plus `roll/PianoRoll.tsx` and `roll-geometry.ts`. Decouple them from SAG's `PARAM_SPECS` by passing ranges in as props.
- `runtime/render-song.ts` pattern (`Tone.Offline` WAV rendering). It fits the existing ffmpeg render path.

**Keep the ideas, reimplement them:**
- Declared parameter specs as the single source of ranges.
- Diff-then-ramp parameter writes.
- A pure core with the audio engine behind an adapter, so tests and offline rendering are headless.
- Commands as the only way to mutate state (useful for the MCP/agent control Creation Studio already has), but without byte-exact journal replay.
- A kick that is scheduled from note times rather than detected from audio.
- The mod-matrix depth semantics (signed depth, per-destination curve). These become the semantics of a macro or modulation edge.

Build the new modular core on a Creation-Studio-owned graph schema written in zod, next to `packages/edit/src/schema.ts`: `{ modules: [{id, type, params}], edges: [{from: {id, port}, to: {id, port}, depth, curve}], macros: [{id, value, targets: edges}] }`. A macro is then just a source node, and a note-on is an event port that can drive other nodes.

**Drop:**
- The byte-identical journal and replay, and the frozen finite address union with its contract test.
- The fixed effects chain and the 3/4/8 slot limits.
- The debug client.
- zustand/zundo (unused).
- The dev/native bridges, unless you want Android-shell control.

**Engine choice.** Tone.js is fine for a prototype and for reusing SAG code. For a real modular or VST-style engine on a phone, the audio should run in an AudioWorklet so it stays off the main thread and a disabled module costs nothing. The DSP could be hand-written JS/TS, Faust compiled to WASM, or Elementary Audio (`@elemaudio/web-renderer`: a declarative graph that fits the node-canvas idea well). Evaluate these before committing. SAG's own measurement shows why: Tone's crossfade-bypassed effects burn CPU even when off.
