# INV-044 — Drive worker report (2026-10-12)

**Functional implementation delivered; admission is blocked by the requested aliasing bar.** The required build/test/audit commands pass, but none of the five shaping modes reaches −60 dB folded partials at a full-scale 5 kHz sine and +24 dB drive. This report does not label that audio-quality gate Done. The checkout remains uncommitted because `.git` is read-only in this worker sandbox.

| Part | Status | Evidence |
|---|---|---|
| 1. `drive` 0.1.0 insert | Done | Six modes, all requested controls, two extra Bit controls, shared pre/post band cuts, first-order ADAA |
| 2. Quality gates | Blocked | Exact dry, finite/normal 60-second outputs, smooth mode changes and CPU target pass; −60 dB aliasing fails |
| 3. Integration and presets | Done | Descriptor, complete AutoFace/layout, desk catalogue test, six presets, twelve soloed engine auditions with loudness and difference measurements |
| 4. Licences | Done | Original mathematics implementation, permissive Faust helper licences recorded, sellable audit passes |

No schema, command, validator, host, Psy FX or Pro Filter source was changed. No network, spending, browser, push, sample-pack files, full test suite or flock. No server was started; nothing from the worker remains running.

## DSP and host contract

The 11 parameter IDs are `mode`, `drive`, `tone`, `bias`, `mix`, `output`, `auto`, `low_cut`, `high_cut`, `bits`, `rate`. All have a layout place. `mode` maps 0..5 to Soft/Tube/Tape/Hard/Fold/Bit. Drive is 0..24 dB; output −24..+12 dB; tilt −6..+6 dB around 1 kHz; bias ±0.8; cuts 20..2000 Hz and 2000..20000 Hz. Bit depth is 2..16, rate 1..48 kHz.

Soft is a bounded cubic tanh-like knee, with unity slope at zero. Tube has unequal saturation voltages (1 positive, 0.65 negative), producing even harmonics; its second harmonic is tested. Tape adds a 9 kHz one-pole high loss to Soft. Hard clips at ±1. Fold is a period-four triangle with a periodic primitive. Bit rounds then holds samples; the 48 kHz setting correctly updates every sample. No GPL shaper code was used.

A first-order high/low pair precedes the shaper. The same pair filters the **distortion difference** afterward; the clean residual keeps material outside the chosen drive band. Tilt follows shaping; a 10 Hz DC blocker removes biased operating-point DC. `auto` is optional fixed compensation by `1/sqrt(driveGain)`, not a loudness tracker. Output acts on the processed branch, so `mix=0` remains exact dry even at nonzero output gain.

The ADAA clean reference is a half-sample average, aligned with its linear-region response. Descriptor latency is 0 because the first output answers the impulse at frame 0; there is a fractional wet phase delay, not lookahead. At Nyquist the averaged wet reference has loss; this is a known first-order ADAA tradeoff. Filters are 6 dB/oct per stage, not brick-wall mid isolation.

Source cites: `packages/synth-dsp/dsp/drive.dsp:8` (stable IDs), `:27` (10 ms mode gates), `:34` (shared primitive), `:36` (exact dry/normal output), `:38` (band/shaping), `:47` (tilt), `:50` (post filter/residual). Math: `packages/synth-dsp/dsp/drive.lib:13`, `:19`, `:24`, `:29`, `:48`.

## Antialiasing choice and the failed gate

**Chosen: first-order ADAA at 48 kHz for Soft/Tube/Tape/Hard/Fold.** For each interval the shaper is `(F(x[n]) − F(x[n−1])) / (x[n] − x[n−1])`; a safe midpoint limit covers small differences. One set of current crossfade weights enters both primitive endpoints, sharing the divided difference across the shaping modes. Tape keeps its low-pass history separately.

Compared against an original 2× polyphase prototype: cubic midpoint interpolation, a symmetric 17-tap halfband decimator, with either ordinary shaping or ADAA between adjacent 96 kHz points. The prototype is an FX0/Acid-style budget implementation, **not an exhaustive search over all possible 2× oversampling filters**. Each candidate has an appropriately aligned clean residual. The unused prototype function is retained as measurement source, not called by the shipped DSP.

Measurement: 48 kHz, full-scale coherent 5 kHz sine, +24 dB drive, full wet, neutral tilt/bias/output/auto, default cuts. Render two seconds, analyze the second. True below-Nyquist harmonics are 5/10/15/20 kHz; the other 1 kHz lattice bins from 1..23 kHz isolate folded partials. Aliases coinciding with true harmonics cannot be separated by this probe, so its alias-energy total is a lower bound. Every reported failure is nevertheless unambiguous. Values below are the **largest isolated folded partial in dBc**, relative to the output fundamental.

| Mode | 2× plain | 2× + ADAA | chosen 1× ADAA | chosen folded peak dBFS |
|---|---:|---:|---:|---:|
| Soft | -20.08 | -21.94 | -27.72 | -25.79 |
| Tube | -19.87 | -21.94 | -27.67 | -27.39 |
| Tape | -24.51 | -26.32 | -32.05 | -31.72 |
| Hard | -19.96 | -21.83 | -27.61 | -25.68 |
| Fold | 2.22 | -9.50 | -8.75 | -19.61 |

ADAA beats the tested ordinary 2× path in all five modes, by about 7.5–8 dB for the four saturating knees and 11 dB for Fold. Adding ADAA to that 2× path is still weaker than 1× ADAA on Soft/Tube/Tape/Hard. It improves Fold slightly (0.75 dB peak, 1.60 dB aggregate), at additional cost. A uniform first-order path was selected for its measured saturation rejection and CPU budget; this is not a claim that 1× ADAA gives the best Fold rejection. Bit intentionally makes quantization/rate-reduction aliases and is outside the shaping AA path; its default-rate probe gives −1.85 dBc.

**Gap: the −60 dB gate fails in dBc and in dBFS.** The current full-drive range and hard/folding characters need stronger antialiasing or a revised quality/performance specification before admission. Neither tested low-cost method established that bar; no range restriction or post-EQ trick was used to claim it. This is the main remaining DSP work.

Evidence: `auditions/drive/alias.json` and `quality.json`; `packages/synth-dsp/scripts/drive-probe.ts:41` and `verify-drive.ts:15`. `node --import tsx packages/synth-dsp/scripts/verify-drive.ts --quality-only` deliberately exits **1** for the alias failure, while preserving the measured evidence and phone-unit descriptor. The full verifier measures again; `--cpu-only` only recalibrates CPU.

## Safety and CPU

Exact dry is tested in all modes with maximum drive/output/bias/tilt and narrow cuts. A wet-to-dry edit glides for 10 ms and snaps only below 1e−7; settled dry preserves subnormal input floats too. All 30 directed mode switches pass a constant-input transient test with largest adjacent jump below 0.01; live auditory switching is unverified. All 12 extreme cases run bare compiled WASM for **60 s each** (40 s stereo excitation + 20 s silence), without engine retirement hiding the tail: zero nonfinite and zero subnormal processed-output samples. Largest peak in these stress cases: 8.17540; final-second peak ≤ 2.61e-08. Small normal float residuals remain under bias; exact final silence is not claimed.

Recursive `-ftz 2` alone allowed one output underflow in the prototype. Explicit processed-output flushing fixes it while the dry branch retains the exact input. Tests: `packages/synth-dsp/test/drive.test.ts:5`; flush: `packages/synth-dsp/dsp/drive.lib:10`. `count-imports.ts drive` measures **2 tan and 5 pow calls per 128-frame block**, zero post-init exp; no audio-rate JS math import. Allow-list: `packages/synth-dsp/scripts/facts.ts:18`.

Five alternating 20-second EngineCore runs, after 2-second warmups, behind one held Psy Bass note minus that note alone, at 48 kHz/128 frames. Pro EQ was measured immediately before each mode **in the same Node session**. Phone estimates are `Drive_PC × 4.335 / ProEQ_PC`; these are calibrated estimates, not new phone-device measurements.

| Mode | Drive PC % | Pro EQ PC % | estimated phone-core % |
|---|---:|---:|---:|
| Soft | 0.553 | 2.187 | 1.096 |
| Tube | 0.554 | 2.185 | 1.099 |
| Tape | 0.557 | 2.218 | 1.089 |
| Hard | 0.568 | 2.202 | 1.118 |
| Fold | 0.551 | 2.209 | 1.081 |
| Bit | 0.552 | 2.195 | 1.090 |

All modes are below the 1.5% phone-unit target. The descriptor stores the conservative maximum **1.118% per instance**. Similar mode costs are expected: their primitive/filter histories stay running for smooth switching. Existing descriptors, including Pro EQ, were restored after the required DSP build. Source: `packages/synth-dsp/scripts/verify-drive.ts:47`; descriptor `apps/web/public/wam/drive/descriptor.json:291`; complete medians/runs: `auditions/drive/cpu.json`.

## Catalogue, presets and auditions

The desk discovers descriptors with `import.meta.glob` (`apps/web/src/desk/catalog.ts:3`); no additional handwritten effect list is needed. The explicit catalogue test confirms Drive is an effect (`apps/web/src/pages/Synth/presets.test.ts:11`). All 11 controls are placed (`packages/plugin-ui/src/layouts/effects.ts:109`, `layouts/instruments.ts:666`) and the manifest supplies an AutoFace (`packages/plugin-ui/src/manifest.ts:46`). The plugin gate verifies complete placement. The preset date assertion now accepts an ISO date instead of hardcoding the old factory day. Presets use existing `character`, `bass`, `lead` tags; no schema changed.

Auditions use the real song compiler and EngineCore, **soloed Psy Bass with the 145 BPM 1/16 rolling pattern**, and **Acid as a lead** with its internal distortion off. Four bars plus a one-second tail, 48 kHz stereo float WAV, no master limiter or peak normalization. The factory output trims were fitted to the mean of the two source loudness errors; source-specific matched files additionally apply a listening trim.

Final loudness uses the existing tested BS.1770/R128 stereo meter, summing channel powers with 400 ms windows, 100 ms hops, −70 LUFS/relative −10 LU gates and 0.1 LU histogram bins. It is not a waveform-average estimate. The sandbox rejected direct `spawnSync ffmpeg` with EPERM when checking stereo, so final measurements use the in-repo meter. Its independent calibration tests pass. RMS difference is processed minus bypass, at the same frame positions, in dB relative to bypass RMS; it includes phase change as well as distortion. Source cites: `packages/synth-dsp/scripts/audition-drive.ts:22`, `:35`, `:47`, `:79`; meter `packages/analysis/src/live/loudness.ts:24`.

| Preset | Source | bypass LUFS | processed LUFS | Δ LU | difference / bypass dB | listening trim dB | matched LUFS |
|---|---|---:|---:|---:|---:|---:|---:|
| Warm | bass | -17.47 | -17.43 | +0.04 | -10.94 | -0.04 | -17.47 |
| Warm | lead | -14.82 | -14.84 | -0.01 | -15.84 | +0.01 | -14.82 |
| Tube push | bass | -17.47 | -17.66 | -0.19 | -5.65 | +0.19 | -17.47 |
| Tube push | lead | -14.82 | -14.42 | +0.41 | -6.11 | -0.41 | -14.82 |
| Tape glue | bass | -17.47 | -16.91 | +0.56 | -6.95 | -0.56 | -17.47 |
| Tape glue | lead | -14.82 | -15.27 | -0.45 | -8.08 | +0.45 | -14.82 |
| Crunch | bass | -17.47 | -21.08 | -3.61 | -3.85 | +3.61 | -17.47 |
| Crunch | lead | -14.82 | -11.31 | +3.51 | -2.40 | -3.51 | -14.82 |
| Fold growl | bass | -17.47 | -19.10 | -1.62 | -8.87 | +1.62 | -17.47 |
| Fold growl | lead | -14.82 | -13.06 | +1.76 | -6.56 | -1.76 | -14.82 |
| Lo-fi | bass | -17.47 | -16.92 | +0.55 | -10.90 | -0.55 | -17.47 |
| Lo-fi | lead | -14.82 | -15.22 | -0.40 | -4.05 | +0.40 | -14.82 |

The largest processed sample peak is -2.46 dBFS. No factory audition sample clips. Crunch changes source loudness most; use its matched files to assess character without the volume advantage. Match deltas are ≤ 0.000 LU. Full levels, differences, output trims and paths: `auditions/drive/presets.json`.

**Audition directory:** `/home/eyaln/Desktop/codex/my_project/cs-drive/auditions/drive/` (ignored, 38 WAVs). Bypasses: `bass-bypass.wav`, `lead-bypass.wav`. For each source and slug `warm`, `tube-push`, `tape-glue`, `crunch`, `fold-growl`, `lo-fi`: `<source>-<slug>.wav`, `<source>-<slug>-matched.wav`, `<source>-<slug>-difference.wav`. Start with the bypass and matched file; difference files are unnormalized and can be quiet. Factory presets: `apps/web/public/presets/drive/*.json`.

**Safe to audition the offline WAVs.** A server is not running, as the brief requires. Human listening and browser checks remain unverified. Files stay in the authorized worker clone; this sandbox cannot write `~/Downloads/`, so the coordinator must copy them there for the owner.

## Licences

Written from the mathematical first-antiderivative method described by Parker/Zavalishin/Le Bivic (DAFx 2016), and Esqueda/Bilbao/Välimäki's wavefolding/wavewrapping antialiasing work (DAFx 2017), plus standard bounded cubic, clip and triangle waveshapers. These are method references, not copied source code. No papers or code were downloaded in the network-free lane. References are recorded at `packages/synth-dsp/scripts/licence.ts:242`; the equations are original source in `drive.lib`.

Own source is `LicenseRef-Creation-Studio-Original`, consistent with the repository's current own-code policy. The compiled module's effective licence is **LicenseRef-STK-4.3** from permissive Faust helpers; the descriptor records their declarations and the LGPL compiled-code exception. Sellable audit passes. Descriptor: `apps/web/public/wam/drive/descriptor.json:192`.

## Validation and delivery

| Command | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run build -w packages/synth-dsp` | Pass; other descriptor rewrites restored |
| `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts` | 28 files, 718 passed, 30 pre-existing skips |
| `npm run build` | Pass; existing Vite chunk/dynamic-import warnings |
| `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` | Pass |
| `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` | 12 passed, run once at the end |
| `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` | 7 passed, run once at the end |
| `npx vitest run packages/analysis/test/live.test.ts` | 21 passed; independent loudness calibration included |
| `verify-drive.ts --quality-only` | Exit 1: strict aliasing gate failed, safety and CPU pass |

Logs: `/tmp/inv-044-{focused,typecheck,dsp-build,web-build,licence,surface-graph,sag-surface,loudness,quality,audition,verify}.log`. No audio goldens changed. Generated surface inventories now include Drive and its 11 parameter IDs.

**Commits: none.** Both the finished DSP-step staging attempt and `git restore --worktree` failed with `fatal: Unable to create .../.git/index.lock: Read-only file system`. There is no permission escalation available. The generated non-Drive descriptors were restored from `git show HEAD:<path>` into the working files. All intended changes remain reviewable in this branch's working tree, including the untracked Drive sources/modules/presets/scripts. No push was attempted.

The coordinator must create the required commit(s) after review, with the exact trailer:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

Suggested subject: `INV-044: add measured six-mode Drive insert and factory presets`. The failed alias gate is a release/admission blocker, not a claimed finished quality step. Do not describe the module as −60 dB alias-qualified.
