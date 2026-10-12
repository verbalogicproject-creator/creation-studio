# INV-044 — Drive aliasing continuation (2026-10-12)

**The aliasing gate now passes in all five shaping modes. Admission remains blocked by CPU: the maximum is 6.351% in phone-core units, above the allowed 2.5%.** Exact compensated dry, 60-second safety, the switching test, factory auditions and the required build/test/licence gates pass. This is not a completed quality admission.

Continued the committed WIP `378e2481` in the same `cs-drive` clone and `codex/drive` branch. Its characters, 11 stable parameter IDs, band controls, tilt, output semantics, catalogue, layouts and six factory presets remain. This report supersedes the first-pass status; its measured 1x alias results appear below as the baseline.

| Part | Status | Evidence |
|---|---|---|
| 1. Oversampled insert | Done | All five shaping modes at 4x; generated original polyphase allpass halfbands; Bit remains intentional aliasing |
| 2. Quality admission | Blocked | Aliasing, dry/PDC, safety and measured switching pass; every steady mode exceeds 2.5% CPU |
| 3. Integration/presets | Done | Seven-frame compensation, Bit note in descriptor and visible face, twelve re-rendered soloed auditions |
| 4. Licences | Done | Original equations and coefficient design; permissive Faust helpers; sellable audit passes |

## Aliasing: before and after

48 kHz stereo, full-scale coherent 5 kHz sine, +24 dB drive, full wet, neutral tilt/bias/output/auto and default cuts. Analyze one second after one second of settling. True below-Nyquist harmonics are 5/10/15/20 kHz; the other 1 kHz lattice bins from 1..23 kHz isolate folded partials. The gate is the **largest isolated partial in dBc**, not total alias energy. Aliases coinciding with true harmonics cannot be separated by this probe, so total measured alias energy is a lower bound. This establishes the specified probe, not a universal -60 dBc bound for every input or parameter setting.

| Mode | before: 1x ADAA dBc | chosen 4x peak dBc | alias energy dBc | worst Hz | -60 dBc gate |
|---|---:|---:|---:|---:|---|
| Soft | -27.72 | -65.16 | -64.26 | 17000 | Pass |
| Tube | -27.67 | -61.22 | -59.18 | 17000 | Pass |
| Tape | -32.05 | -73.64 | -70.32 | 17000 | Pass |
| Hard | -27.61 | -61.90 | -60.57 | 17000 | Pass |
| Fold | -8.75 | -63.24 | -60.01 | 17000 | Pass |
| Bit | -1.85 | -1.31 | 1.69 | 7000 | Exempt |

Bit's aliasing is the quantization/rate-reduction effect. It bypasses the nonlinear oversampling path, keeps the same compensated dry timing, and is explicitly labeled in `licenceDetail.notes` and the face's Bit plate. No drive-range restriction or additional post-EQ was used to meet this gate.

Sources: `packages/synth-dsp/scripts/drive-probe.ts:41`, `test/drive.test.ts:49`; descriptor notes from `scripts/licence.ts:242`; face label `packages/plugin-ui/src/layouts/effects.ts:116` (rendered by `faces.tsx:119`). Evidence: `auditions/drive/alias.json`, `quality.json`. Current compiled source hash: `3e36897ae0aea789`.

## Phase and oversampling choice

**Chosen: 4x cascaded minimum-phase allpass halfbands, four original phase-fitted sections per arm.** Each 2x stage interpolates through its even/odd arms, shapes adjacent high-rate lanes, then decimates through the matched polyphase arms. High-rate history crosses host-frame boundaries correctly; the host sample rate is not relabeled.

Soft/Tube/Tape/Hard retain first-order ADAA. A two-tap average after ADAA removes its half-high-rate-sample alignment problem; the high-rate padding makes their low-frequency delay match Fold. Fold uses a stable, triangle-specific second divided difference: sorted endpoints, bounded periodic second primitive, exact single-segment linear average and repeated-node limits. This lets Fold pass at 4x. The generic second-order prototype was less numerically stable, and 8x was also measured before selecting 4x.

The final comparison uses the same current signal path and chosen ADAA order in each phase candidate. Values are isolated peak alias dBc; the impulse column is the neutral, low-level full-wet **peak**, not compensation derived from the first pre-ring sample.

| Method | impulse peak frames | peak delay ms | Soft | Tube | Tape | Hard | Fold |
|---|---:|---:|---:|---:|---:|---:|---:|
| linear-fir-4x | 137 | 2.854167 | -65.08 | -61.16 | -73.56 | -61.87 | -63.52 |
| minimum-fir-4x | 7 | 0.145833 | -65.10 | -61.17 | -73.57 | -61.87 | -63.51 |
| minimum-allpass-4x | 7 | 0.145833 | -65.16 | -61.22 | -73.64 | -61.90 | -63.24 |
| minimum-allpass-fold8x | 7 | 0.145833 | -65.16 | -61.22 | -73.64 | -61.90 | -67.64 |

The linear FIR uses a 257-tap outer and 33-tap inner Kaiser halfband (beta 10). A 33-tap outer stage failed mainly because the 25 kHz harmonic leaked into 23 kHz after decimation; increasing the factor alone did not fix that leak. The minimum-phase FIR is a homomorphic conversion of the same halfband magnitude response. The allpass candidate is designed from the two arms' phase equations, with mathematical stop rejection 74.33 dB outside the 23/25 kHz transition at 96 kHz. All coefficients and DSP are original mathematics; no external code or tables were copied.

The allpass choice gives comparable measured rejection with fewer filter operations and an impulse peak at seven frames. Linear FIR compensation would be 137 frames (2.854167 ms). Minimum-phase FIR also has a short peak but loses the sparse symmetric FIR structure. The allpass choice still misses CPU admission; it is not presented as budget-qualified.

**Declared compensation latency: seven host frames in every mode and at every mix, 0.145833 ms at 48 kHz.** The selected 4x path's low-frequency group delay, including one frame of padding, is 6.81725 frames. Its wet phase varies with frequency; one integer delay cannot remove all IIR phase. Full-wet clean/residual references use the same resampler and bulk phase so unrelated dry-phase residue does not artificially strengthen the probe's fundamental. The common clean reference has the first-order/two-tap averaging response; Fold's second-order three-point average has a slightly different magnitude response, with the same high-rate center delay. Mix 0 is exactly `x@7`, including subnormal input, and the real graph test trims the declared latency to prove bit-identical bypass output in all six modes. Partial mixes can retain frequency-dependent phase interaction, a minimum-phase tradeoff that remains for listening.

The latency build probe now sets Drive `mix=0`, measuring the exact timeline delay rather than counting an early wet impulse response. `installedModules()` reads `descriptor.latency`, so the existing graph/export compensation consumes seven frames without schema or host changes. Sources: `dsp/drive.dsp:34`, `:39`, `:43`, `:53`; generated `dsp/driveos.lib:1`; `scripts/generate-drive-os.ts:1`, `drive-oversampling.ts:1`, `design-drive-allpass.ts:1`; `scripts/facts.ts:324`; `test/drive.test.ts:66`.

## Safety, switching and CPU

All 12 extremes run raw compiled shared WASM for **60 seconds each**: 40 seconds of driven stereo excitation, then 20 seconds of silence. Zero nonfinite and zero subnormal processed-output samples. Largest extreme sample peak: 8.17571735; largest final-second peak: 2.24e-08. These extreme stress levels are not factory listening levels. Recursive `-ftz 2` and explicit final-output flushing are retained.

All 30 directed switches pass the settled constant-input transient test. Maximum adjacent-sample jump: **2.1904707e-06**, under the 0.01 bar. Each branch warms under its 10 ms crossfade, stays active through fade-out, then freezes retained state below 1e-7. Live switching by ear remains unverified.

A cube written as `x*sq(x)` became audio-rate `powf` calls in one compiled candidate despite the square helper. Distinct bounded factors fixed it. A regression counts math calls under a driven sine **in every mode**, rather than only at default Soft/silence: powers remain at control rate (five calls per 128-frame block), with no audio-rate JS math. Sources: `dsp/drive.lib:35`, `:58`; `test/drive.test.ts:18`, `:27`, `:38`, `:52`. Evidence: `stability.json`, `switching.json`.

Final calibration: Node 22, 48 kHz, 128-frame EngineCore blocks; held Psy Bass minus that note alone; five alternating 20-second runs after two-second warmups. Pro EQ is measured immediately before each mode in the same Node session. Conversion is `Drive_PC × 4.335 / ProEQ_PC`. These are calibrated phone-core estimates, not new measurements on the phone.

| Mode | Drive PC % | Pro EQ PC % | phone-core % | 2.5% budget |
|---|---:|---:|---:|---|
| Soft | 2.862 | 2.187 | 5.673 | Fail |
| Tube | 3.020 | 2.214 | 5.913 | Fail |
| Tape | 2.844 | 2.183 | 5.648 | Fail |
| Hard | 2.586 | 2.185 | 5.131 | Fail |
| Fold | 3.172 | 2.165 | 6.351 | Fail |
| Bit | 1.525 | 2.176 | 3.038 | Fail |

The descriptor stores the conservative maximum **6.351% per instance**, with converted runs and an explicit phone-estimate method. Every other module's descriptor, including Pro EQ, is restored byte-for-byte from HEAD. No PC CPU numbers remain in the shipped descriptor set.

**Fold-only 8x comparison:** 4.643% PC against Pro EQ 2.224% PC gives **9.050% phone**, versus 6.351% at chosen 4x. It gains about 4.41 dB on the specified probe at about **42.5% more normalized CPU** in these separately calibrated runs. Both miss budget. Evidence for the complete 8x measurement is preserved in `auditions/drive/comparison-8x/`; the final comparison scripts can rebuild it.

Additional exploratory attempts included branch freezing, shared histories, forced shared interpolation and different FTZ settings. None established the 2.5% limit. Only the original protected FTZ2 build ships. Static per-mode CPU measurements do not bound the temporary cost while two branches crossfade. **CPU optimization is still required before admission.** Source: `scripts/verify-drive.ts:34`; full medians/runs in `cpu.json`. The verifier exits **1** for CPU, with alias/safety/switching marked passed and CPU evidence tied to the current source hash.

## Re-rendered presets

Factory parameter values and output trims are preserved. Twelve fresh real-EngineCore auditions use soloed Psy Bass's 145 BPM 1/16 rolling pattern and Acid as a lead with internal distortion off. Four bars plus a one-second tail, 48 kHz stereo float WAV, no master limiter or normalization. The renderer now removes the graph's declared latency, matching offline export; differences compare the same musical frame positions.

Loudness is the existing stereo BS.1770/R128 meter, with summed channel powers, 400 ms windows, 100 ms hops and absolute/relative gating. Difference is processed minus bypass RMS, relative to bypass RMS; it includes IIR/filter phase change as well as distortion. Matched files apply the listed listening trim only.

| Preset | Source | bypass LUFS | processed LUFS | delta LU | difference / bypass dB | listening trim dB | matched LUFS |
|---|---|---:|---:|---:|---:|---:|---:|
| Warm | bass | -17.47 | -17.43 | +0.04 | -10.86 | -0.04 | -17.47 |
| Warm | lead | -14.82 | -14.74 | +0.08 | -20.24 | -0.08 | -14.82 |
| Tube push | bass | -17.47 | -17.67 | -0.20 | -5.59 | +0.20 | -17.47 |
| Tube push | lead | -14.82 | -14.38 | +0.45 | -6.50 | -0.45 | -14.82 |
| Tape glue | bass | -17.47 | -16.91 | +0.56 | -6.90 | -0.56 | -17.47 |
| Tape glue | lead | -14.82 | -15.15 | -0.32 | -10.23 | +0.32 | -14.82 |
| Crunch | bass | -17.47 | -21.09 | -3.62 | -3.80 | +3.62 | -17.47 |
| Crunch | lead | -14.82 | -11.27 | +3.56 | -2.37 | -3.56 | -14.82 |
| Fold growl | bass | -17.47 | -19.11 | -1.64 | -8.83 | +1.64 | -17.47 |
| Fold growl | lead | -14.82 | -13.01 | +1.81 | -6.83 | -1.81 | -14.82 |
| Lo-fi | bass | -17.47 | -16.89 | +0.58 | -10.83 | -0.58 | -17.47 |
| Lo-fi | lead | -14.82 | -15.31 | -0.49 | -3.72 | +0.49 | -14.82 |

Largest factory audition peak: **-2.41 dBFS**; none clips. Matched deltas are under 0.001 LU. Crunch still has the largest source-dependent loudness change; use matched files when comparing its character. Sources: `scripts/audition-drive.ts:47`, `:79`; full evidence and paths: `auditions/drive/presets.json`.

**Safe to audition the offline WAVs:** `/home/eyaln/Desktop/codex/my_project/cs-drive/auditions/drive/`. Bypasses: `bass-bypass.wav`, `lead-bypass.wav`. For each source and `warm`, `tube-push`, `tape-glue`, `crunch`, `fold-growl`, `lo-fi`: `<source>-<slug>.wav`, `<source>-<slug>-matched.wav`, `<source>-<slug>-difference.wav`. Start with bypass/matched files; differences are unnormalized. There are 38 WAVs. The sandbox cannot write `~/Downloads/`; the coordinator must copy them there. A web build is ready, but no server/browser was started under the worker brief. Human listening and live browser behavior remain unverified.

## Validation and delivery

| Command | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run build -w packages/synth-dsp` | Pass; all 31 other descriptors restored from HEAD |
| `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts` | 28 files, 731 passed, 30 pre-existing skips |
| `npm run build` | Pass; existing Vite chunk/dynamic-import warnings |
| `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` | Pass |
| `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` | Pass: 12 tests |
| `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` | Pass: 7 tests; generated SAG surface unchanged |
| `node --import tsx packages/synth-dsp/scripts/verify-drive.ts` | Exit 1: alias, 12 safety cases and 30 switches pass; CPU exceeds 2.5% |
| `node --import tsx packages/synth-dsp/scripts/audition-drive.ts` | 12 fresh measured audition pairs; no clipping |
| `git diff --check` | Pass |

No schema, command, validator, host, Psy FX or Pro Filter source was changed. No network, spend, browser, push, sample-pack files, artifacts, full test suite or flock. No server was started and no worker process remains running. Audible/measurement evidence stays ignored under `auditions/drive/`. The surface-graph refresh includes Drive's previously missing plate associations and provenance changes from the updated DSP/notes; the SAG surface is unchanged.

Own code remains `LicenseRef-Creation-Studio-Original`; the compiled module is `LicenseRef-STK-4.3` through the same permissive Faust helpers and compiled-code exception. Attribution is retained. Parker/Zavalishin/Le Bivic (DAFx 2016) and Esqueda/Bilbao/Välimäki (DAFx 2017) remain method references; no code or papers were downloaded in this lane.

**Commits made: none.** Git staging and the requested `git checkout HEAD -- <other descriptors>` both fail because `.git/index.lock` is read-only in this worker sandbox. Restoration used identical `git show HEAD:<path>` bytes. The initial WIP commit remains intact; new changes are reviewable in its working tree. The pre-existing untracked `docs/workers/briefs/drive-continue.md` was left alone.

Proposed commits, each with `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`:

1. `WIP INV-044: oversample Drive at 4x and qualify its aliasing probe` — original halfband design/generation, stable Fold ADAA2, Faust/WASM, notes and latency facts; explicitly keep CPU admission blocked.
2. `INV-044: verify compensated dry and label Bit aliasing` — six graph dry tests, alias/math regressions, face hint, safety/switching evidence and current-build verifier.
3. `INV-044: refresh Drive auditions, CPU findings and surface inventories` — aligned audition rendering, this report, HANDOFF/LABS and final generated inventories. WAVs and measurement scratch files are not committed.

Logs: `/tmp/inv-044-{dsp-build,drive-build,typecheck,focused,web-build,licence,verify,audition,phase-comparison,surface-graph,sag-surface}.log`. No audio goldens changed. Full phase/order exploration is reproducible through `scripts/compare-drive.ts`, `compare-drive-allpass.ts` and `profile-drive-candidates.ts`; selected source regeneration is `node --import tsx packages/synth-dsp/scripts/generate-drive-os.ts`.
