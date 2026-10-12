# Psy FX CPU optimisation — 2026-10-12

Checkout `cs-fxopt`, branch `codex/fxopt`; baseline `a0dba9be74dbd1a09206ef47b2c90911377bc6dd`. No network, spend, push, browser, server, Sound data, parameter IDs or plugin UI changes.

| Part | Status | Evidence |
|---|---|---|
| 1. Profile first | Done | Existing FX1 stage probes before editing; additional source/curve/filter/LFO/sequence/sub probes below |
| 2. Cut cost, preserve sound | Done | Omit four identically zero-weight stages in each of three fixed-eight-stage phasers |
| 3. Sound proof | Done | All 40 FX4 Sounds, 7 engine auditions, 2 FX2 auditions, existing sequencer golden and 2 tails sample-identical |
| 4. CPU and descriptor | Done | 8.418% → 7.224% phone per voice; descriptor stores phone units |
| 5. Gates | Blocked | Build, typecheck, licence audit and DSP/sequence/safety tests pass; three ffprobe launches denied by sandbox |

The only retained DSP optimisation is in `packages/synth-dsp/dsp/psyfx.lib:45`, called from `packages/synth-dsp/dsp/psyfx.dsp:162` and `packages/synth-dsp/dsp/psyfx.dsp:165`. The variable-stage FX0 kernel calculates twelve stages even when stages 9–12 have constant zero weights. Psy FX always requests eight. Their allpasses and audio-rate coefficient warps can be deleted while retaining the first eight stages' exact arithmetic, phase, feedback and state. The original FX0 library is unchanged. The module shrinks from 75,983 to 69,716 bytes.

I kept the per-sample curves, noise/oscillator paths, filter branches and effect states. Holding a computed curve with `sAndH` still computes its input; changing the curve's actual clock or bypassing a dynamic wet branch would need a separate sound/state contract. The sequencer already writes its values at host step boundaries with DSP smoothing. There are no audio-rate JS `pow`/`exp` imports to remove. No cheaper approximations, frozen inactive effects, or cross-voice state sharing are claimed here.

CPU uses `measure.ts`/`runner` in EngineCore: Node 22, Ryzen 7 5800XT, 48 kHz, 128-frame blocks, four held Texture notes minus the same program asleep / 4, five alternating 20-second runs after two seconds' warm-up. Before/after order reverses on alternate pairs. Three active matrix lanes, swing 0.3 and gates/probabilities at 1 exercise sequencing without quiet voices. Pro EQ is measured in the same session and its descriptor is preserved. See `packages/synth-dsp/scripts/profile-psyfx-opt.ts:32`, `packages/synth-dsp/scripts/profile-psyfx-opt.ts:50`, `packages/synth-dsp/scripts/profile-psyfx-opt.ts:99`.

| Measurement | Before PC % | After PC % | Before phone % | After phone % |
|---|---:|---:|---:|---:|
| Pro EQ reference, per instance | 2.280 | 2.280 | 4.335 | 4.335 |
| All FX, sequencer off, per voice | 4.464198 | 3.806872 | 8.488 | 7.238 |
| All FX, sequencer on, per voice | 4.427587 | 3.799231 | 8.418 | 7.224 |
| Four sequenced voices | 17.710349 | 15.196926 | 33.673 | 28.894 |

Conversion: `new_pc × 4.335 / 2.280`. **14.19% less CPU** in the sequenced comparison. Paired PC savings are [0.604735, 0.575398, 0.630059, 0.627522, 0.946077]; all five are positive. The shipped prior descriptor was 8.577% per voice, but the comparable baseline here is 8.418%, measured against this session's reference. These are phone-core estimates, not new phone measurements. The earlier FX1 aspiration of roughly 8% for four voices remains unmet.

Stage figures are diagnostic and **not additive**: isolated sources include their pitch/curve/LFO prerequisites; the filter is an increment over sounding sources; wet FX are increments over a sounding dry chain. Small unchanged-stage variations are timing noise, not optimisations. "Share" divides the probe by the paired all-FX/off PC medians 4.464198 / 3.806872; it is an indicative ratio, not exclusive attribution. The component probes use a separately measured Pro EQ reference 2.147% PC. The original and after FX1 stage runs use Pro EQ 2.154% and 2.145% PC, respectively.

| Stage/probe | Before PC % / voice | After PC % / voice | Before share | After share |
|---|---:|---:|---:|---:|
| Sources (with prerequisites) | 0.607835 | 0.626815 | 13.62% | 16.47% |
| Five per-note curves | 0.150103 | 0.153746 | 3.36% | 4.04% |
| Filter + pre-drive increment | 1.255451 | 1.074707 | 28.12% | 28.23% |
| Two LFOs | 0.154619 | 0.157417 | 3.46% | 4.14% |
| Sequencer DSP gate/values | 0.022287 | 0.021337 | 0.50% | 0.56% |
| Sub + decay/burst prerequisites | 0.232306 | 0.236818 | 5.20% | 6.22% |
| Stereo phaser | 1.360660 | 1.020617 | 30.48% | 26.81% |
| Stereo flanger | 0.066950 | 0.145081 | 1.50% | 3.81% |
| Stereo chorus | 0.211080 | 0.312699 | 4.73% | 8.21% |
| Stereo shifter | 0.065939 | 0.172468 | 1.48% | 4.53% |
| Comb/vox tail: comb | 0.119602 | 0.026650 | 2.68% | 0.70% |
| Comb/vox tail: vox alternative | 0.058390 | 0.076146 | 1.31% | 2.00% |
| Sources/filter/output, whole dry chain | 2.393552 | 1.930070 | 53.62% | 50.70% |

Sequencer host+DSP enabled-minus-disabled on the optimised binary is below this timing resolution: median paired delta −0.014596% PC/voice. That is not evidence that sequencing saves CPU. Isolated sequencer gate/values cost about 0.02% PC/voice; the host computes step values already at control rate. Probe definitions: `packages/synth-dsp/scripts/profile-psyfx-opt.ts:68`; FX stages: `packages/synth-dsp/scripts/audition-psyfx.ts:132`.

`count-imports.ts psyfx` returns `pow 0.023 tan 0.023 calls per frame`, before and after: **3 pow + 3 tan per 128-frame block**, **0 post-init exp**, no sin/cos/tanh/log/sqrt JS calls. The pow calls are output/drive dB and Vowel Q; the tan calls are the three fixed Vowel formants. `exp` remains an init import for glide poles. DSP build import allow-list passes. Squares in the specialised kernel still use FX0's `mfx_sq` through `mfx_apCoeff`.

Difference is `10 log10(sum((after-before)^2) / sum(before^2))`, over both full-length channels, with no time alignment, gain fitting or noise reseeding. Zero difference is −∞ dB; every below row exceeds the required 60 dB margin. All comparison hashes match, all peak deltas are zero. Factory Sounds use the existing FX4 solo phrase, the full applied Sound (inserts/modulators included), 145 BPM, stereo float32/48 kHz and a 1.5-second tail. See `packages/synth-dsp/scripts/verify-psyfx-opt.ts:20`, `packages/synth-dsp/scripts/verify-psyfx-opt.ts:66`, `packages/synth-dsp/scripts/verify-psyfx-opt.ts:90`.

| Audition / existing golden | Difference relative to signal | NaN/Inf | Denormals |
|---|---:|---:|---:|
| psyfx-4bar-riser | −∞ dB (identical) | 0 | 0 |
| psyfx-2bar-downlifter | −∞ dB (identical) | 0 | 0 |
| psyfx-zap-1 | −∞ dB (identical) | 0 | 0 |
| psyfx-zap-2 | −∞ dB (identical) | 0 | 0 |
| psyfx-zap-3 | −∞ dB (identical) | 0 | 0 |
| psyfx-impact | −∞ dB (identical) | 0 | 0 |
| psyfx-8bar-texture | −∞ dB (identical) | 0 | 0 |
| psyfxseq-off | −∞ dB (identical) | 0 | 0 |
| psyfxseq-on | −∞ dB (identical) | 0 | 0 |
| fx-down-exhale | −∞ dB (identical) | 0 | 0 |
| fx-down-flanger | −∞ dB (identical) | 0 | 0 |
| fx-down-noise | −∞ dB (identical) | 0 | 0 |
| fx-down-pitch | −∞ dB (identical) | 0 | 0 |
| fx-down-reverse | −∞ dB (identical) | 0 | 0 |
| fx-down-sequence | −∞ dB (identical) | 0 | 0 |
| fx-impact-boom | −∞ dB (identical) | 0 | 0 |
| fx-impact-crash | −∞ dB (identical) | 0 | 0 |
| fx-impact-metal | −∞ dB (identical) | 0 | 0 |
| fx-impact-reverse | −∞ dB (identical) | 0 | 0 |
| fx-impact-sub | −∞ dB (identical) | 0 | 0 |
| fx-impact-tight | −∞ dB (identical) | 0 | 0 |
| fx-riser-phaser | −∞ dB (identical) | 0 | 0 |
| fx-riser-ring | −∞ dB (identical) | 0 | 0 |
| fx-riser-sequence | −∞ dB (identical) | 0 | 0 |
| fx-riser-snare | −∞ dB (identical) | 0 | 0 |
| fx-riser-sub | −∞ dB (identical) | 0 | 0 |
| fx-riser-tone | −∞ dB (identical) | 0 | 0 |
| fx-riser-vox | −∞ dB (identical) | 0 | 0 |
| fx-riser-white | −∞ dB (identical) | 0 | 0 |
| fx-texture-breath | −∞ dB (identical) | 0 | 0 |
| fx-texture-chatter | −∞ dB (identical) | 0 | 0 |
| fx-texture-comb | −∞ dB (identical) | 0 | 0 |
| fx-texture-cosmic | −∞ dB (identical) | 0 | 0 |
| fx-texture-crackle | −∞ dB (identical) | 0 | 0 |
| fx-texture-flanger | −∞ dB (identical) | 0 | 0 |
| fx-texture-glitch | −∞ dB (identical) | 0 | 0 |
| fx-texture-gurgle | −∞ dB (identical) | 0 | 0 |
| fx-texture-rain | −∞ dB (identical) | 0 | 0 |
| fx-texture-steps | −∞ dB (identical) | 0 | 0 |
| fx-texture-water | −∞ dB (identical) | 0 | 0 |
| fx-texture-wind | −∞ dB (identical) | 0 | 0 |
| fx-zap-bubble | −∞ dB (identical) | 0 | 0 |
| fx-zap-burst | −∞ dB (identical) | 0 | 0 |
| fx-zap-fall | −∞ dB (identical) | 0 | 0 |
| fx-zap-pew | −∞ dB (identical) | 0 | 0 |
| fx-zap-pingpong | −∞ dB (identical) | 0 | 0 |
| fx-zap-ring | −∞ dB (identical) | 0 | 0 |
| fx-zap-rise | −∞ dB (identical) | 0 | 0 |
| fx-zap-short | −∞ dB (identical) | 0 | 0 |
| tail--0.95 | −∞ dB (identical) | 0 | 0 |
| tail-0.95 | −∞ dB (identical) | 0 | 0 |
| golden-psyfxseq | −∞ dB (identical) | 0 | 0 |

The sole file currently under `packages/synth-dsp/test/goldens/` is `psyfxseq.json`. Both binaries reproduce its original SHA-256 `43ee0ec159f62ff28d4fc5725545b37e81fe82c532f350aebd3b412f875d7198`; the normal chunk-size golden test also passes (37/100/128/4096). `UPDATE_GOLDENS=1` was never used and no golden changed. The separate Vowel legacy-source golden in the focused DSP suite also passes.

Engine tail comparisons run for 60 seconds after the final note, at both feedback extremes, with high resonance/drive and live filter changes. The new regression also computes the **raw WASM voice** for the entire 60-second tail, so EngineCore cannot retire it and hide a broken tail. It detects zero NaN/Inf, zero subnormals and exact final silence. A kernel regression compares general FX0/eight-stage Psy FX sample by sample through live center/range/feedback/rate/sync/BPM/shape/phase-offset edits. See `packages/synth-dsp/test/psyfx-opt.test.ts:37` and `packages/synth-dsp/test/psyfx-opt.test.ts:55`.

Reproduce with baseline `psyfx/{dsp-module.wasm,dsp-meta.json}` and the five local `.dsp/.lib` sources in `<baseline>/dsp/`, extracted from the baseline commit above:

```sh
node --max-old-space-size=512 --import tsx packages/synth-dsp/scripts/audition-psyfx.ts --cpu --stages
node --max-old-space-size=512 --import tsx packages/synth-dsp/scripts/profile-psyfx-opt.ts <baseline> --components
node --max-old-space-size=512 --import tsx packages/synth-dsp/scripts/verify-psyfx-opt.ts <baseline>/psyfx
node --import tsx packages/synth-dsp/scripts/count-imports.ts psyfx
```

Run the profile script last among CPU writers: it records the sequencer-enabled phone estimate in the descriptor. `--components-only` is read-only for the descriptor. Compile probes are removed from `/tmp` on completion. Full raw timings/hashes and all before/after WAVs are in ignored `auditions/fxopt/`; nothing there is committed.

| Required gate | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run build -w packages/synth-dsp` | Pass; unrelated generated descriptors restored, including Psy Bass's original phone CPU |
| `npx vitest run packages/synth-dsp packages/synth/test/psyfxseq.test.ts packages/synth/test/core.test.ts` | 237 pass, 30 existing skips, 3 blocked ffprobe cases; all 9 DSP/sequence files pass |
| `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` | Pass, no GPL/AGPL in sellable profile |
| Raw 60-second tail at feedback ±0.95 | Pass; zero NaN/Inf or denormals; voice computes throughout |
| No golden/Sound/plugin UI/schema changes | Pass |

The first gate run exposed an omitted Node version in my CPU metadata; I fixed the device string to include `Node 22`. It also exposed an FX1 test that still expected Psy FX to lack Sounds after FX4 had shipped 40 Sounds. The DSP-owned test now expects shipped Sounds; plugin UI files are untouched (`packages/synth-dsp/test/psyfx.test.ts:181`). Both tests pass in the final requested run.

**Delivery gaps (reported here only):**

- The sandbox rejects `spawnSync ffprobe` with `EPERM` in the three existing WAV codec checks (`packages/synth/test/core.test.ts:193`). The required command was run twice; its final result is 237 passed / 30 skipped / 3 failed for that permission error. I did not skip or replace those checks with a fake ffprobe. The coordinator must run the exact command outside this sandbox.
- **Commits: none.** The attempted step commit and `git add` were rejected because `.git/index.lock` cannot be created on this read-only filesystem. No push. Intended subjects: `Reduce Psy FX cost by omitting four zero-weight phaser stages`; `Verify Psy FX optimisation with full Sound differences and tail gates`. Each intended commit trailer is `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. The changes remain in the checkout for the coordinator to commit. A complete binary patch, including all new files, is available at `auditions/fxopt/fxopt.patch`.
- The writable roots exclude `~/Downloads/`. All audible evidence is available in this checkout's ignored `auditions/fxopt/{before,after}/`; it was not copied to Downloads. Offline A/B files are ready for listening. No live testing window is claimed, because the task prohibits a running server/browser.

Emergent insights: the same nominal eight-stage phaser pays for four inaudible stages in both the stereo effect and the filter bank. Static specialisation removes both costs without introducing bypass-state changes or a new sonic approximation. No broader feature is claimed.
