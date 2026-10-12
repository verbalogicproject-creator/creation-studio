# WT1 update — 2026-10-12

The bend fix **passes the oscillator target**: eight voices × four unison now cost **11.277% estimated phone core**, versus the WT0 power kernel's **24.840%** and FM's eight-voice **14.424%**. The complete native instrument is implemented, but **the full-engine FM budget is not met**. The old WT0 report below is retained as measurement history.

Parts: **1 Blocked for shipping** (full instrument CPU exceeds the plan budget; out-of-scope host tempo registration remains), **2 Done** (instrument contracts and focused regression gates), **3 Done** (six measured solo auditions). One question for the coordinator: **Should the complete voice move to WASM to reach the FM budget?** The implementation and auditions are reviewable now; no schema change was needed.

`wt.ts:114` builds a shared 257 × 2049 curve surface (~2 MiB) at load. A fourth-power phase grid resolves the steep negative bend near zero. Runtime lookup uses two square roots and bilinear interpolation, with no per-sample power/exp inside the warps. The shape contract sweeps both signs and bounds phase error below 0.00002 against the original equation (`packages/synth/test/wavetable.test.ts:132`). Discrete warp changes now crossfade for 5 ms; unison count/detune/spread/blend changes glide existing copies. Original WT0 pitch/alias/interpolation contracts remain passing.

`packages/synth/src/engine/wavetable.ts` implements two oscillator voices, sine / band-limited five-harmonic square sub, coloured noise, stereo TPT ZDF SVF and four trapezoidal-pole ZDF ladder behind `WavetableFilter`, two integrating ADSRs, two free/retriggered LFOs (including phased S&H), eight matrix slots, four macros, CC1, mono note priority, legato, glide, eight sounding voices and up to eight 5 ms steal tails. Continuous base controls and matrix destinations smooth for 5 ms; oscillator controls consume matrix results each sample. Matrix sources use previous-sample per-voice values to make internal feedback causal and bounded. Log targets use fractions of the log range. Source/target indices in the descriptor are automation contracts: append, never reorder.

Factory generators are in `wt.ts:432`: analog, harmonic, tenor/bass formants, FM 1–3, digital, PWM, metallic 1–2, growl 1–4 and sine (16). Generated mips are cached by id and sample rate per Worker. Asset refs are collected like samples, but `loadWavetable` explicitly refuses them with a WT2 import message; no substitute table or server route was invented. `compile.ts:481` registers the native unit and writes the initial song BPM. The core shares the Sample Synth's MIDI/render path. The plugin uses an auto face, all 90 visible parameters are placed, BPM is hidden/host owned, and factory Sounds are correctly deferred in PRESETS_NOT_YET. Add Wavetable gives explicit analog refs and a sixteenth starter line.

**Scope gaps for coordinator:** add wavetable to TEMPO_SYNCED (`engine/events.ts:18`) and to the native-kind tests in `engine/events.ts:188` / `host/live.ts:374`. Initial tempo is supplied by the compiler, and incoming BPM events work; tempo changes, seeks to another tempo and live current-tempo handover are incomplete until those registrations land. Also extend native render-code identity hashing in `node/render.ts:55`: its current non-modulator branch hashes sampler.ts for every native instrument; wavetable must hash wavetable.ts **and wt.ts** so later DSP changes invalidate cached exports. Those files are outside WT1 ownership and were left for the coordinator. Two optional scope questions were sent; no approval arrived.

## CPU — complete final source, no concurrent test/build work

Command: `node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5 --json --write-descriptor`. One Node render Worker, AMD Ryzen 7 5800XT 8-Core Processor, v22.23.3, 48 kHz / 128 frames; two seconds of audio warm-up, five active/asleep runs of 20 seconds, medians. Pro EQ brackets all cases with measureCpu: PC median **2.235% before / 2.140% after**, pooled **2.188%**. Phone estimates = PC × 4.335 / 2.188; no direct phone measurement. This calibration assumes TS and Faust device scaling agree. Earlier runs that overlapped tests were discarded.

| Voices × unison | Warp | PC µs/block | PC block % | Estimated phone % |
|---|---|---:|---:|---:|
| 8 × 1 | none | 42.60 | 1.598 | 3.165 |
| 8 × 1 | bend | 59.90 | 2.246 | 4.451 |
| 8 × 4 | none | 95.01 | 3.563 | 7.059 |
| 8 × 4 | bend | 151.78 | 5.692 | 11.277 |
| 8 × 8 | none | 168.13 | 6.305 | 12.492 |
| 8 × 8 | bend | 280.34 | 10.513 | 20.829 |

| Full EngineCore instrument (8 held notes, two enabled oscillators) | PC block % | Estimated phone % |
|---|---:|---:|
| two oscillators, 8 voices x 1, LP | 12.025 | 23.825 |
| two oscillators, 8 voices x 4, bend + ladder + LFO matrix | 30.409 | 60.248 |

Descriptor CPU: **2.978% per phone voice**, measured with both oscillators enabled, one copy each, LP, amp sustain 1, output −10 dB. The descriptor default output is 0 dB; Add Track starts its fader at −3 dB. The heavy case uses bend .65 on both four-copy oscillators, ladder at 6 kHz and LFO 1 → position. Full engine cost exceeds 14.424% even in the one-copy case; do not describe the oscillator pass as a complete-synth budget pass. CPU numbers are facts, never pinned by tests.

## Parameter IDs (91)

- `osc1_` and `osc2_`: `pos`, `warp`, `warp_amt`, `octave`, `semi`, `fine`, `level`, `pan`, `unison`, `detune`, `spread`, `blend`.
- `sub_shape`, `sub_octave`, `sub_level`, `noise_level`, `noise_colour`.
- `filter_mode`, `filter_cutoff`, `filter_resonance`, `filter_drive`, `filter_keytrack`, `filter_env_amt`.
- `amp_` and `mod_`: `attack`, `decay`, `sustain`, `release`.
- `lfo1_` and `lfo2_`: `shape`, `rate`, `sync`, `beats`, `phase`, `retrigger`.
- `mono`, `legato`, `voices`, `glide`, `level`, `velocity`, `mod_wheel`, `macro1`…`macro4`, hidden `bpm`.
- `mod1_`…`mod8_`: `source`, `target`, `depth`.

Ranges, units, defaults, labels and enum mappings: `apps/web/public/wam/wavetable/descriptor.json:22`; source of truth: `wavetable.ts:13`. Table refs remain non-numeric node data, not cable ports.

## Auditions — ready to listen

`node --import tsx packages/synth/scripts/audition-wt.ts auditions/` writes six solo engine-rendered float32 stereo WAVs and their songs; output is git ignored, not committed. Each is 8 beats plus a 1.5 s tail, at 145 BPM / 48 kHz. No post-render normalisation. Levels measured from the WAV samples, RMS over the full stereo file including tails:

| Example | Peak dBFS | RMS dBFS |
|---|---:|---:|
| 01-saw-lead | -13.31 | -23.61 |
| 02-moving-pad | -10.56 | -23.46 |
| 03-formant-bend-growl | -11.92 | -23.21 |
| 04-sync-lead | -14.02 | -24.63 |
| 05-sub-bass | -14.25 | -23.43 |
| 06-supersaw-chord | -7.87 | -23.19 |

All are finite and below full scale. RMS spread is under 1.5 dB; the unison chord's crest is larger, so its peak is higher. User/coordinator ear checks (especially bend timbre, sync aliasing and macro gestures), browser/live playback, and phone performance remain unverified. Warps create new harmonics; source mips do not promise alias-free warped output. No server was started; the worker leaves no running test/server process.

## Gates and proposed commits

Repository typecheck, web tsc, strict tsc for the new scripts/tests, runtime bundle/freshness, production web build and sellable licence audit pass (25 modules / 157 production dependencies). Focused plugin/engine/web recheck: 384 tests / 22 files; the final S&H addition adds one test, and the subsequent affected recheck passes 49 tests / 4 files. The requested broad gate originally ran 1387 tests / 74 files: 1375 passed and 12 failed. Seven failures (fixed-count registry assumptions and stale bundles) were fixed and rechecked. **Five existing ffprobe checks remain blocked by sandbox EPERM** in core.test.ts/render.test.ts. They need an unsandboxed coordinator run; no workaround weakened those tests. Existing Vite chunk-size warning remains. No full repository suite or browser was run.

Proposed commits (the coordinator commits; never push from this lane):

1. `WT1: cache bend curves and add procedural table seeds` (wt.ts, validated by the standalone oscillator contracts).
2. `WT1: add the native Wavetable instrument and generic face` (native unit, factories, descriptor, compiler/core registration, layout/manifest/gates, Add Track, benchmark, tests and fresh runtime bundles).
3. `WT1: add six engine auditions and record CPU limits` (audition script and LABS / WT0 update; generated audition files excluded).

Each trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`.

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
