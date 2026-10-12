# WT1 continuation report — 2026-10-12

Continued `codex/wt1` in `/home/eyaln/Desktop/codex/my_project/cs-wt1` from **e7c0515**, “WT1 work in progress”. The saved implementation was reviewed and retained. The WT1 notes already embedded here were replaced with this verified continuation report; the original WT0 history below is retained. No commit or push was attempted.

## Parts 1–3 and interruption provenance

| Part | Final status | Already done before interruption | Completed now |
|---|---|---|---|
| **1. Wavetable instrument** | **Blocked for shipping**: complete instrument exceeds the plan's FM budget; host tempo/export identity registrations remain outside WT1 ownership | Bend LUT; two oscillators and all seven warps; sub/noise; SVF/ladder; two ADSRs; two LFOs; eight matrix slots; mono/legato/glide; four macros; 16 generated tables and cached mips; asset refusal; 91-parameter native descriptor; compiler/core, auto face, layout, gates and starter track | Fixed unison copy retirement and seeded phases for copies enabled during a note; removed control-cache string allocations; corrected stale benchmark and modulation-order metadata; remeasured CPU and updated descriptor; rebuilt runtime |
| **2. Tests and gates** | **Blocked for gate completion**: five existing ffprobe tests fail with sandbox EPERM; all WT and registry/face contracts pass | All brief-mandated WT tests and generic layout/registry/face gates existed | Added unison retirement and host-written BPM regressions; reran required focused gate, both typechecks, extra strict scripts/tests check, runtime freshness and production build; passed sellable licence audit |
| **3. Audition** | **Done** | Six-example engine audition script, songs and WAVs existed | Regenerated all six into git-ignored `auditions/`, measured their decoded WAV levels, saved fresh benchmark JSON there |

Part 1 question for the coordinator: **Should the complete voice move to WASM before WT1 ships?** Part 2 question: **Can the coordinator rerun the specified focused gate outside this sandbox to complete the five ffprobe checks?** Neither gap stopped the other lane work. No schema change was needed or made.

The oscillator bend target passes. The broader plan's **complete-engine** target does not (`docs/synth/plans/wavetable-psyfx-2026-10-12.md:31`). Initial BPM and direct BPM parameter events work, but automatic tempo changes/seek/live handover require `wavetable` in `TEMPO_SYNCED` and the native-kind checks (`packages/synth/src/engine/events.ts:18`, `packages/synth/src/engine/events.ts:188`, `packages/synth/src/host/live.ts:374`). Export identity currently hashes `sampler.ts` for this native instrument: it must hash `wavetable.ts` **and** `wt.ts` (`packages/synth/src/node/render.ts:53`). These files were not edited because they are outside this lane's ownership.

## Implementation and tests

The bend surface is built once at load: 257 × 2049 float32 values (~2 MiB), indexed with a fourth-root phase transform and bilinear interpolation. It replaces the warp's sample-rate power/exp calls while preserving both bend signs within the tested 0.00002 phase error (`packages/synth/src/engine/wt.ts:114`, `packages/synth/test/wavetable.test.ts:150`). Listening remains unverified.

The existing native instrument remains in `packages/synth/src/engine/wavetable.ts:218`. Every editable continuous parameter smooths; modes/unison use their existing fades. The stereo ZDF SVF and four-pole ZDF ladder remain behind `WavetableFilter` for FX0 replacement (`packages/synth/src/engine/wavetable.ts:136`). Matrix generators use the preceding sample's per-voice control values, advance the envelopes/LFOs, then evaluate all destinations without recursive evaluation (`packages/synth/src/engine/wavetable.ts:294`).

The continuation fixes a saved-kernel bug: `setUnison` could decrease gains but retained the largest rendered copy count forever. Copies now retire only after the glide settles (`packages/synth/src/engine/wt.ts:245`, `packages/synth/src/engine/wt.ts:308`), so lowering unison releases that ongoing oscillator work. Numeric cached controls replace a per-update string, and inactive copies receive deterministic seeded phases for later activation. No parameter ID, table generator or factory audition setting changed.

Factory refs use `node.data.osc1Table` / `osc2Table`; mips cache by factory id and sample rate in the Worker. Asset refs are collected like samples and explicitly refused with a WT2 import message, as permitted by the brief (`packages/synth/src/engine/wavetable.ts:117`, `packages/synth/src/engine/wavetable.ts:127`, `packages/synth/src/engine/compile.ts:71`). The 16 factories are analog, harmonic, formant-tenor, formant-bass, fm-1/2/3, digital, pwm, metallic-1/2, growl-1/2/3/4 and sine (`packages/synth/src/engine/wt.ts:440`).

Compiler/core registration and the initial tempo are already present (`packages/synth/src/engine/compile.ts:481`, `packages/synth/src/engine/core.ts:220`, `packages/synth/src/engine/index.ts:14`). The auto face and complete layout are already present, with factory presets deferred to WT4 (`packages/plugin-ui/src/manifest.ts:39`, `packages/plugin-ui/src/layouts/instruments.ts:472`, `packages/plugin-ui/src/gates.ts:12`). Add Track already creates explicit analog refs and the sixteenth-note starter line (`apps/web/src/pages/Synth/addtrack.ts:17`, `apps/web/src/pages/Synth/addtrack.ts:84`, `apps/web/src/pages/Synth/addtrack.wavetable.test.ts:7`).

Required contracts were implemented before the interruption and reverified now: held-note autocorrelation pitch (`packages/synth/test/wavetable.test.ts:33`); bounded position/warp deltas (`packages/synth/test/wavetable.test.ts:38`); measured LFO→position motion (`packages/synth/test/wavetable.test.ts:45`); mono legato/glide (`packages/synth/test/wavetable.test.ts:60`); deterministic stereo unison (`packages/synth/test/wavetable.test.ts:73`); continuous-control glide/macros/CC1 (`packages/synth/test/wavetable.test.ts:101`); four-bar chunk-independent offline render (`packages/synth/test/wavetable.test.ts:167`); descriptor parameter IDs (`packages/synth/test/wavetable.test.ts:180`). Layout and registry/face gates run against every installed descriptor (`packages/plugin-ui/test/gates.test.ts:45`, `packages/plugin-ui/test/faces.test.tsx:29`). New regressions cover retiring unison copies (`packages/synth/test/wavetable.test.ts:79`) and BPM-driven synced LFO behavior across arbitrary chunks (`packages/synth/test/wavetable.test.ts:92`). No test pins measured CPU or audition levels.

## Parameters (91 final IDs; 90 visible plus host-owned BPM)

Source specs and ranges, labels, units and enum mappings: `packages/synth/src/engine/wavetable.ts:13`, `apps/web/public/wam/wavetable/descriptor.json:22`. Every visible parameter is placed; hidden `bpm` is host-owned.

| Prefix / group | Parameter suffixes or full IDs |
|---|---|
| `osc1_`, `osc2_` (24) | `pos`, `warp`, `warp_amt`, `octave`, `semi`, `fine`, `level`, `pan`, `unison`, `detune`, `spread`, `blend` |
| Sub / noise (5) | `sub_shape`, `sub_octave`, `sub_level`, `noise_level`, `noise_colour` |
| Filter (6) | `filter_mode`, `filter_cutoff`, `filter_resonance`, `filter_drive`, `filter_keytrack`, `filter_env_amt` |
| `amp_`, `mod_` (8) | `attack`, `decay`, `sustain`, `release` |
| `lfo1_`, `lfo2_` (12) | `shape`, `rate`, `sync`, `beats`, `phase`, `retrigger` |
| Voice / output / macros (12) | `mono`, `legato`, `voices`, `glide`, `level`, `velocity`, `mod_wheel`, `macro1`, `macro2`, `macro3`, `macro4`, hidden `bpm` |
| `mod1_` … `mod8_` (24) | `source`, `target`, `depth` |

Warp indices: none, bend, sync, pwm, mirror, fm, quantise. Sources: off, env2, lfo1, lfo2, velocity, key, mod_wheel, macro1…4. Targets: off plus the 51 continuous parameters declared before the matrix, except BPM. Depth is −1…1, as a fraction of the destination's linear/log range. Source/target enum indices are automation contracts: append, never reorder. Table refs remain structural node data, not numeric ports (`packages/synth/src/engine/wavetable.ts:65`).

## CPU before and after the bend fix

Current command: `node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5 --json --write-descriptor`. One Node render Worker, Ryzen 7 5800XT, Node v22.23.3, 48 kHz / 128 frames. Two seconds of audio warm-up, five active-minus-baseline runs of 20 seconds, medians; no concurrent test/build jobs. Full instrument cases use the DAW's `runner` from `measure.ts` (`packages/synth/scripts/bench-wt.ts:67`, `packages/synth-dsp/scripts/measure.ts:40`). Pro EQ brackets all scenarios: **2.244% PC before / 2.276% after**, pooled **2.258%**. Phone estimates = PC × **4.335 / 2.258**, following `CLAUDE.md`. Direct phone measurement is unverified; this calibration assumes TS and Faust scaling agree. Raw current runs are in git-ignored `auditions/benchmark.json`.

| 8 voices × 4 unison bend | PC µs/block | PC block % | Estimated phone-core % |
|---|---:|---:|---:|
| WT0 power kernel, before fix (historical) | 324.56 | 12.171 | 24.840 |
| Saved WT1 LUT, before interruption (historical) | 151.78 | 5.692 | 11.277 |
| Current continuation, LUT retained | 144.40 | 5.415 | 10.396 |

The current oscillator is below FM's eight-voice **14.424%** budget (`apps/web/public/wam/fm/descriptor.json:733`). Different runs/calibrations explain some variation; do not attribute all the difference between WT1 runs to copy retirement, since these cases hold unison fixed.

| Current oscillator: voices × unison | Warp | PC µs/block | PC block % | Estimated phone % |
|---|---|---:|---:|---:|
| 8 × 1 | none | 37.95 | 1.423 | 2.732 |
| 8 × 1 | bend | 54.77 | 2.054 | 3.943 |
| 8 × 4 | none | 91.65 | 3.437 | 6.598 |
| 8 × 4 | bend | 144.40 | 5.415 | 10.396 |
| 8 × 8 | none | 163.25 | 6.122 | 11.753 |
| 8 × 8 | bend | 263.65 | 9.887 | 18.981 |

| Complete EngineCore instrument (two enabled oscillators, eight held notes) | PC block % | Estimated phone % | Saved WT1 phone % before interruption |
|---|---:|---:|---:|
| One copy each, LP | 11.779 | 22.614 | 23.825 |
| Four copies each, bend + ladder + LFO matrix | 29.052 | 55.774 | 60.248 |

`descriptor.cpu` now records **2.827% per phone voice** for both oscillators, one copy each, LP, amp sustain 1, output −10 dB. The heavy case remains in `cpuScenarios` (`packages/synth/scripts/bench-wt.ts:148`). Neither full-engine case meets the FM budget; the oscillator pass does not qualify the complete instrument.

## Audition levels — regenerated now

Command: `node --import tsx packages/synth/scripts/audition-wt.ts auditions/`. Six solo engine renders, float32 stereo, 48 kHz, eight beats at 145 BPM plus 1.5 seconds of tail (230,897 frames / 4.81035 s each). No post-render normalization. Peak/RMS are measured from the decoded WAV, with RMS including tails (`packages/synth/scripts/audition-wt.ts:31`, `packages/synth/scripts/audition-wt.ts:33`).

| WAV in `auditions/` | Peak dBFS | RMS dBFS |
|---|---:|---:|
| 01-saw-lead.wav | -13.31 | -23.61 |
| 02-moving-pad.wav | -10.56 | -23.46 |
| 03-formant-bend-growl.wav | -11.92 | -23.21 |
| 04-sync-lead.wav | -14.02 | -24.63 |
| 05-sub-bass.wav | -14.25 | -23.43 |
| 06-supersaw-chord.wav | -7.87 | -23.19 |

All samples are finite and below full scale. RMS spread is 1.45 dB. These levels match the saved pre-interruption results to two decimals. WAVs, songs, levels and benchmark JSON are ignored and excluded from proposed commits. **Safe to listen offline** in `../cs-wt1/auditions/`; no server is running. Downloads is outside the writable roots, so the coordinator can copy them there. Browser/live playback, phone deadlines and human ear checks (bend, sync aliasing, macro/unison gestures) remain unverified. Base mip alias tests pass; warped output has no alias-free guarantee (`packages/synth/src/engine/wt.ts:147`).

## Gates and cleanup

- `npm run typecheck`: **Pass**.
- `npx tsc -p apps/web --noEmit`: **Pass**.
- Required focused command, `npx vitest run packages/synth/test packages/plugin-ui apps/web/src/pages/Synth/{addtrack,panels,tracks}*`: **1388 pass / 5 fail, 75 files**, 89.26 s. The failures are existing `spawnSync ffprobe EPERM`: three WAV format checks in `packages/synth/test/core.test.ts:193`, two continuous-export checks in `packages/synth/test/render.test.ts:29` / `packages/synth/test/render.test.ts:37`. No tests were weakened or skipped. Gate remains blocked for the coordinator.
- Final affected-contract recheck, `npx vitest run packages/synth/test/{wt,wavetable,runtime-fresh}.test.ts packages/plugin-ui apps/web/src/pages/Synth/addtrack.wavetable.test.ts`: **321 tests / 18 files pass**, 8.82 s, including fresh-runtime checks.
- Strict scripts/new-test check with `tsc --ignoreConfig --types node` and the repository's strict NodeNext options: **Pass**. TypeScript 7 requires both flags for an explicit file-list invocation.
- `npm run bundle -w @creation-studio/synth`: **Pass**, all four runtime outputs regenerated; unchanged `transport.js` needs no diff.
- `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`: **Pass**, 25 modules / 157 production dependencies, no GPL/AGPL in sellable profile.
- `npm run build`: **Pass**, built in 639 ms; existing >500 kB chunk-size warning remains.

Only owned code, descriptor/runtime artifacts, tests and these notes were changed. No unnecessary half-written source file was present after the freeze; no user input was deleted. The stale duplicate WT1 narrative here was replaced. `docs/workers/briefs/wt1-continue.md` was already untracked at entry and was left untouched. No `.env`, sample-pack data, schemas, commands or validation edits; no paid calls, browser, whole-suite run or flock. All invoked tests/benchmark processes have completed; no server was started.

## Proposed continuation commits

The original implementation is already committed as **e7c0515**; do not recreate it or start over. The coordinator would make these additional commits, excluding `auditions/` and the untouched input brief:

1. **`WT1: retire faded unison copies and verify host BPM control`** — `packages/synth/src/engine/wt.ts`, `packages/synth/test/wavetable.test.ts`, `packages/synth/scripts/bench-wt.ts`, and the changed runtime bundles.
2. **`WT1: refresh phone-calibrated CPU and continuation evidence`** — `apps/web/public/wam/wavetable/descriptor.json`, `LABS.md`, and this report, including parameter IDs, provenance, gaps and audition levels.

Each trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. No commit or push was made in this continuation.

---

# WT0 oscillator spike — 2026-10-12

**Decision: NO-GO for this TypeScript power-curve kernel at eight voices × four unison with bend.** Warp off fits; bend exceeds the eight-voice FM budget by 1.72×. This is an oscillator-only measurement, so it does not qualify a complete two-oscillator synth.

Parts **1–3: Done**. The requested standalone kernel, tests and measurement are implemented. No compiler/engine registration, schema, descriptor or coordinator-owned file was changed. Work is uncommitted on `codex/wt0`.

Implementation: `packages/synth/src/engine/wt.ts:57` builds real-input FFT mips with conjugate harmonic cuts; 11 levels at 48 kHz, each one contiguous Float32Array of stacked 2048-sample frames. Harmonics are strictly below Nyquist at each level's ceiling. The richest level covers the 20 Hz octave; the last preserves the fundamental up to Nyquist. No independent mip normalisation changes the level or phase. A 64-frame table uses 5.5 MiB; 256 frames use 22 MiB, shared by all voices.

`packages/synth/src/engine/wt.ts:130` implements a held voice with log-pitch glide, periodic cubic Hermite reads, linear frame interpolation, 10 ms position/amount smoothing, quarter-octave smoothstep mip fades before each unsafe boundary, all seven warp modes and seeded 1–8 copy stereo unison with 1/√N gain. Through-zero FM uses signed frequency increments. Quantised frame selection also smooths. Render adds into existing buffers and allocates nothing. The caller owns pooling, gates and envelopes; detune/count/spread are note-start configuration. Discrete warp changes need a host fade. Generators start at `packages/synth/src/engine/wt.ts:288`; formants use the existing Bass/Tenor Vowel data and transpose with pitch.

Measurement command, from the clone root:

```sh
node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5 --json --audition /tmp/wt0-sweep.wav
```

One Node render Worker, Ryzen 7 5800XT, Node v22.23.3, 48 kHz, 128 frames (2.6667 ms). Five alternating active/baseline runs of 20 seconds after two seconds of audio warm-up; medians. Eight held voices at MIDI 57–71, cubic phase + linear frame reads, a 64-frame analog table, frame targets changing every block, detune 20 cents, spread 0.8. Bend amount 0.65 (exponent ≈2.462); the settled exponent is computed once per render span, with the phase power still evaluated per sample/copy. See `packages/synth/scripts/bench-wt.ts:19`.

| Voices × unison | Warp | PC µs / block | PC block % | Estimated phone core % |
|---|---|---:|---:|---:|
| 8 × 1 | Off | 37.84 | 1.419 | 2.896 |
| 8 × 1 | Bend | 99.48 | 3.731 | 7.614 |
| 8 × 4 | Off | 90.42 | 3.391 | 6.920 |
| 8 × 4 | Bend | 324.56 | 12.171 | 24.840 |
| 8 × 8 | Off | 161.57 | 6.059 | 12.366 |
| 8 × 8 | Bend | 622.10 | 23.329 | 47.613 |

Pro EQ references bracket the six cases, using `measureCpu` and the real EngineCore in the same Worker: PC medians **2.124% before / 2.123% after**, pooled median **2.124%**. Phone estimates = WT PC × **4.335 / 2.124** (`CLAUDE.md:77`). Before runs: 2.180/2.124/2.137/2.121/2.124; after: 2.118/2.175/2.118/2.123/2.140. These estimates assume TS and Faust costs scale like Pro EQ between devices; no phone measurement was performed. No descriptor was written.

The FM descriptor records **1.803% per phone voice**, giving **14.424% for eight voices** (`apps/web/public/wam/fm/descriptor.json:733`, measured 2026-10-09). On this calibration the target is at most **7.067% PC**. Four-unison bend needs at least a **1.72× speedup** to reach that ceiling, plus margin for WT1's second oscillator, filters, envelopes, sub/noise and modulation. The additional bend cost implicates the sample-rate power calculation; it has not been profiled separately.

A WASM follow-up should keep table generation/mip building in TypeScript, upload each table once into the engine's existing shared memory, and process all copies/voices in one 128-frame call with preallocated state/output pointers. It must implement bend inside WASM without per-sample JS `pow` imports, or qualify a phase-curve lookup/approximation for modulated exponents. Preserve periodic cubic reads, frame/mip blends, signed FM, seeded starts, sample-rate smoothing and denormal flushing; consider SIMD over copies. WASM alone is not evidence of a pass: rerun this calibration and the contracts, then budget warp antialiasing/oversampling and the complete WT1 engine.

Validation: **24 focused tests pass**, repository typecheck passes, the bench/test files also pass a strict TypeScript check (the root config excludes scripts/tests), web build passes, and the sellable licence audit passes (24 modules / 157 dependencies). `packages/synth/test/wt.test.ts:79` checks all spur bins on coherent 10 kHz and exact 10.24 kHz mip-boundary renders against the **−80 dBc** contract, with an unfiltered positive control. Other tests check frame-step bounds, the specified warp phase maps, finite/bounded/subnormal-free output, exact one-copy identity, repeatable stereo starts, every mip boundary and bit-identical arbitrary spans. No CPU measurement or golden level is pinned.

The npm CLI wrapper's tsx IPC pipe was denied by the sandbox; the equivalent `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` succeeded. No full suite, browser, server, spending, commit or push was used. Existing build chunk-size warnings remain.

Safe to test the raw offline audition at **`/tmp/wt0-sweep.wav`**: 12 seconds at 220 Hz / four unison, analog position sweeps, warp off for six seconds then smoothly increasing bend. It uses this oscillator directly because registration is out of scope. `~/Downloads` is outside the writable sandbox roots; the coordinator can copy the WAV there. Listening, browser Worker deadlines and live integration are unverified. Source mips control aliasing with warp off; warped spectra require separate qualification, including sync resets and FM sidebands.

Proposed commits, each with `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`:

1. `WT0: add mipmapped wavetable voice, warps and generated tables` — `wt.ts`.
2. `WT0: verify alias rejection, smoothing and deterministic unison` — `wt.test.ts`.
3. `WT0: benchmark render Worker and document bend CPU no-go` — `bench-wt.ts`, this report.
