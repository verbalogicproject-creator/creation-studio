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
