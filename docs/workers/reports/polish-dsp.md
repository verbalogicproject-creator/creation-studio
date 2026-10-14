# Polish DSP delivery — 2026-10-13

Branch: `codex/polish-dsp`, only this worker clone. All six requested implementation parts are done, with subjective tuning left for the user. Work is intentionally uncommitted; no push, network, browser, spend, schema, command or validation edits. Pro Multiband and all other modules are unchanged. No server is left running.

| Part | State | Delivery |
|---|---|---|
| Shared true peak | Done | `truepeak.lib`, original four-phase/24-tap-per-phase Blackman sinc FIR, linked gain computer and look-ahead limiter |
| Limiter mode | Done | 0.3.0, permanent appended `true_peak`, default off, exact 0.2.0 captured-build audio regression, actual-mode reduction meter, detection gated off in default mode |
| Polish DSP | Done | 0.1.0, LR4 bands, linked up/down soft-knee gain, ADAA, mono lows/mid width, glue, true-peak guard, Amount macro, one character table, closed-loop level matching |
| Registration | Done | Built binaries/descriptors/facts/licence records, eight factory presets/index, AutoFace manifest and complete placeholder map |
| Tests | Done | Compiled-WASM null/peak/mono/noise/silence/level/glide/latency/import-rate regressions; focused host gates |
| Auditions | Done | Offline engine kick, rolling Psy Bass, built-in drums and Acid melody; four characters × Amount .5/1 plus dry, constant-gain BS.1770 matches |
| User's ear | Pending | Starting constants are original assumptions, not ear-qualified |

The desk's effect catalogue comes from descriptors (`apps/web/src/desk/catalog.ts:4` and `:13`), including the FX strip and insert menus. No hand-maintained effect catalogue line was found. Polish is registered by its descriptor as an effect. The phone's older High-quality FX view has only its existing three modules; its dedicated Polish face is the other lane's work.

`true_peak` is deliberately hidden in the Limiter descriptor: this brief owns the DSP/descriptor and the Polish placeholder, not the existing Limiter layout. It remains a permanent host parameter, settable in a command/preset; default/off compatibility is tested. A visible Limiter switch needs the coordinator/face lane. The module's hidden meters are available as ordinary DSP readbacks; the older channel-level reduction-source selector (`engine/compile.ts` `COMP_TYPES`) does not select Polish yet and was outside ownership.

The true-peak filter and safety argument are documented directly in `truepeak.lib`. `tp_detect` is actual four-phase reconstructed magnitude; the limiter additionally uses an absolute-coefficient bound so time-varying gain cannot defeat that FIR's ceiling. This is deliberately conservative: it can remove more peak level, particularly on cancellation-heavy/high-frequency material. A 0.25 dB reserve and independent longer 8×/64-tap reconstruction stress tests qualify the delivered cases. This is not certified BS.1770 conformance or a proof for every possible continuous-time reconstruction filter.

Amount scales the parallel mix, downward/upward slopes, makeup, drive, mono/width character depth and glue. At settled zero, the input is selected exactly after 102 frames, including startup/subnormal floats. Above zero, the dry shares the crossover and stereo all-passes and the shaping timeline. Crossover coefficients glide before filtering; trigonometry stays at control rate. Character table values and drive-type weights glide. HQ uses the existing `driveos.lib` allpass arms as one 2× stage with adjacent-point ADAA. Eco has first-order ADAA at 1×. Their low-frequency shaping delays align to about 6.5 frames; HQ's IIR phase still varies with frequency. The reported fixed timeline uses exact delayed dry.

Auto gain compares input and actual post-limiter K-weighted powers, both through three-second exponential windows, and changes one stereo gain with a three-second pole, bounded to 0.25…4. It runs inside Faust and before the final peak guard; gain is adjusted from a delayed meter feedback state, so it introduces no further audio latency. It is a short-term level match, not an integrated LUFS gate, and cannot recreate a hot input's level when the ceiling or correction bound makes that impossible. Auditions separately use the repo's BS.1770 gated integrated LoudnessMeter and a final constant-gain match.

## CPU and latency

| Module | Mode / character | PC core % | Reference PC % | Phone-core estimate % |
|---|---|---:|---:|---:|
| polish | Eco 1× / Tight | 5.537 | 2.165 | 11.087 |
| polish | Eco 1× / Warm | 5.824 | 2.151 | 11.737 |
| polish | Eco 1× / Dense | 5.473 | 2.160 | 10.984 |
| polish | Eco 1× / Clean | 5.370 | 2.173 | 10.713 |
| polish | HQ 2× / Tight | 6.811 | 2.168 | 13.619 |
| polish | HQ 2× / Warm | 7.157 | 2.161 | 14.357 |
| polish | HQ 2× / Dense | 6.749 | 2.161 | 13.539 |
| polish | HQ 2× / Clean | 6.638 | 2.150 | 13.384 |
| limiter | Sample peak | 0.112 | 2.148 | 0.226 |
| limiter | True peak | 0.769 | 2.147 | 1.553 |

Conservative descriptor CPU: **14.357%** for Polish (Warm HQ), **1.553%** for Limiter (true peak). Worst tested Eco is **11.737%**. HQ exceeds the research estimate of 10–13%; no smaller CPU budget was specified in this brief. `measure-polish.ts` compiles the frozen Pro EQ 0.1.0 fixture into ignored audition evidence, alternates five 20-second held-Psy-Bass-minus-dry runs after two-second warmups, and writes only Polish/Limiter descriptors. Phone equivalent = new PC × 4.335 / same-session reference PC; these are estimates, not phone measurements. Eco/HQ are probed in all four characters with +12 dB advanced band drive. Other descriptors are never overwritten.

Latency: Polish **102 frames** (2.125 ms at 48 kHz), both qualities and all Amount values; Limiter **96 frames** (2 ms at 48 kHz), both modes. FIR detection fits inside the 96-frame look-ahead and adds no further audio delay. The impulse probe through exact dry matches the descriptor; the Limiter probe checks both modes. Offline export compensates the declared timeline.

## Audition LUFS

| Character | Amount | Raw LUFS | Matched LUFS | Match gain dB | File |
|---|---:|---:|---:|---:|---|
| Dry | 0 | -17.56 | -17.56 | +0.00 | `dry.wav` |
| Tight | 0.5 | -18.28 | -17.56 | +0.72 | `tight-50.wav` |
| Tight | 1 | -18.45 | -17.56 | +0.89 | `tight-100.wav` |
| Warm | 0.5 | -18.22 | -17.56 | +0.67 | `warm-50.wav` |
| Warm | 1 | -18.16 | -17.56 | +0.60 | `warm-100.wav` |
| Dense | 0.5 | -18.27 | -17.56 | +0.72 | `dense-50.wav` |
| Dense | 1 | -18.53 | -17.56 | +0.98 | `dense-100.wav` |
| Clean | 0.5 | -18.23 | -17.56 | +0.68 | `clean-50.wav` |
| Clean | 1 | -18.34 | -17.56 | +0.78 | `clean-100.wav` |

All nine files are matched to **−17.56 LUFS**, measured through the repository's BS.1770 meter. Output trims are post-plugin constant gains for listening; they are separate from the plugin's dBTP guarantee. Files and measurement evidence remain in ignored `auditions/polish/`; renders use only repository modules/original starter-kit assets, no pack or user samples. The nine WAV files are ready for offline listening. The worker has no running server and has done no browser validation; a DAW hand test needs the coordinator's merge/build/server.

## Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | Pass |
| DSP build Polish `--no-measure` | Pass; 40 parameters, latency 102 |
| DSP build Limiter `--no-measure` | Pass; 5 parameters, latency 96 |
| Focused DSP, plugin-ui, presets, boundaries | **38 files / 689 tests pass** (12 DSP tests) |
| `npm run build` | Pass (existing chunk/dynamic-import warnings) |
| Sellable licence audit | Pass; 40 modules, no GPL/AGPL |
| SAG regeneration | Pass; 7 tests, regenerated after LABS |
| Surface graph regeneration | Pass; 12 tests, regenerated last |
| Diff check / no other descriptors changed | Pass |

Math imports: Polish two pow, three sin, three cos, six exp calls per 128-frame block in the default programme; Limiter two pow and one exp. Fixed Tape/K-weighting tangent warps are init-only. The compiled regression checks an upper control-rate bound in every driven character/quality, so these are not silent-input-only claims. CPU never uses JS per-sample math. No whole suite, browser or lock was run.

Intermediate findings were corrected: the first preset pass rejected three unsupported tags, now replaced with existing tags; the first feed-forward auto gain missed the limiter's attenuation; the next unweighted closed-loop pass exceeded the pink-noise LUFS bound by 0.016 LU in Clean, so level matching now uses the repository's K-weighting equations in Faust rather than relaxing the ±1 dB test.

## Proposed commits (not made)

- `Add shared true-peak protection and preserve Limiter off audio — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
- `Add Polish master DSP, presets and complete AutoFace registration — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
- `Qualify Polish audio, CPU, auditions and derived surfaces — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

## Listening decisions

Tune Tight, Warm, Dense and Clean by ear with the level-matched dry. Listen for kick attack/low-end continuity, movement between kicks, upward detail, warm distortion, mid-width mono compatibility and the conservative guard's flattening of busy material. Choose their band thresholds/slopes/times/makeup/drive and stereo/glue depths from that comparison. No subjective tuning, no-pumping judgement or live browser/audio behaviour is claimed verified by this worker.
