# INV-043: Pro Compressor worker report

Checkout: `../cs-procomp`, branch `codex/procomp`. No network, spending, browser, push or user-library writes. The two pre-existing untracked worker briefs were left untouched.

## Parts 1–4

| Part | State | Delivered |
|---|---|---|
| 1. DSP | Done | `procomp` 0.1.0: feed-forward peak/RMS blend, soft knee, 1–20 ratio and infinite-ratio limit, attack/release, dual-time programme-dependent auto release, 0–5 ms detector lead at 48 kHz, stereo key/HP/listen, stereo link, parallel mix, makeup/reference auto gain, reduction/input/output meters. |
| 2. Quality | Done | Independent compiled-WASM curve/detector/time probes; exact latency-aligned dry; 60 s linked/unlinked loud processing and 60 s silence tail; bounded parameter-change steps; graph compensation and arbitrary-chunk identity. |
| 3. Face | Done | Pewter glass/bezel face, transfer knee/ratio/set-applied curves/live peak point, scrolling reduction history, detector/key controls, registry/HQ integration; all 15 editable controls placed, four hidden host/meter parameters declared. |
| 4. Presets | Done | Six factory presets; twelve isolated offline-engine WAVs (preset and bypass), measured BS.1770 loudness, crest factor and reduction. Bass duck renders from a real Kick key, with only bass in the audible mix. |

Optional Clean/Punch/Glue styles were not added. The six named presets set the single clean compressor’s controls.

## Timing and CPU

Attack/release are 63.2% time constants of **gain reduction in dB**. The raw-WASM probe holds main audio at 0.1, steps the external key from 0.01 to 0.5 and back, and measures the gain crossing on each output sample. RMS averaging is separate (5 ms).

| Attack set / measured (ms) | Release set / measured (ms) |
|---|---|
| 0.1 / 0.10417 | 10.0 / 10.02083 |
| 10.0 / 10.02083 | 120.0 / 120.02083 |
| 100.0 / 100.00000 | 500.0 / 500.04167 |

All are within 10%; the fastest attack differs by one 48 kHz sample. Static checks span hard/6/24 dB knees, ratios 1/3/20, infinite ratio and input levels −54 to +6 dB; error is below 0.005 dB at the tested points.

CPU: PC Pro Compressor **0.962%**, PC Pro EQ **2.150%**. Phone-core estimate **1.940%** = compressor PC × 4.335 / same-session Pro EQ PC; below the 2% median target. Five alternating 20 s runs per module, 2 s warmup, `measure.ts` EngineCore method; blended detector, partial stereo link, HP, auto release and max lookahead enabled. Phone-scaled run range is 1.889–2.026%; a phone device re-measure is not claimed.

Only `_expf` and `_powf` are imported: five exp and two pow calls per 128-frame block, zero audio-rate JS math calls. `sq()` prevents audio squares from importing pow. The effective compiled licence is `LicenseRef-STK-4.3` (permissive); original code is Apache-2.0.

Audio pipeline latency is always **240 frames** (5 ms at 48 kHz), including mix zero. Lookahead moves the detector within that fixed pipeline; the graph/export receives the same descriptor latency at every knob value. This avoids changing graph compensation through live automation. All 31 other descriptors were restored byte-for-byte to HEAD after measurement and after the full DSP build. The build also recompiled the existing Psy Bass because the checkout’s committed source/hash differ; its generated binary/metadata side effects were restored too.

## Preset measurements

Four bars at 145 BPM, 48 kHz stereo float export, no master limiter, no returns, no peak normalization. Loudness is ffmpeg `ebur128=peak=true` integrated BS.1770; crest is sample peak over whole-file stereo RMS; reduction is the mean/max of each 128-frame raw DSP meter read (silent blocks report zero). Values describe these fixtures, not universal preset loudness.

| Preset | Bypass LUFS | Processed LUFS | Bypass crest dB | Processed crest dB | Reduction mean / max dB | Processed peak dBFS |
|---|---:|---:|---:|---:|---:|---:|
| Bass sidechain duck | -17.3 | -20.1 | 10.86 | 12.65 | 2.56 / 13.74 | -7.41 |
| Bus glue | -14.6 | -14.6 | 13.07 | 14.09 | 0.42 / 1.93 | -1.14 |
| Drum punch | -15.2 | -16.9 | 13.81 | 17.58 | 1.65 / 5.70 | -0.47 |
| Limiter safety | -8.6 | -11.1 | 13.45 | 11.44 | 0.86 / 4.87 | -2.57 |
| Parallel smash | -15.2 | -14.9 | 13.81 | 13.51 | 7.03 / 23.51 | -2.19 |
| Vocal-style leveler | -12.5 | -12.9 | 14.19 | 11.52 | 2.63 / 10.20 | -4.95 |

Bus glue uses the isolated kick/Psy Bass/drums bus. Drum punch and Parallel smash use an isolated kick/drums bus. Bass sidechain duck uses solo Psy Bass, with the Kick at −96 dB and tapped pre-fader (`key_on=1` confirmed). Vocal-style leveler uses a generated voiced phrase, not a human vocal. Limiter safety uses 997 Hz with 25 ms +1.94 dBFS bursts. Drum punch intentionally increases transient crest; Parallel smash raises loudness by 0.3 LU and lowers crest by 0.30 dB on this fixture; the leveler lowers crest by 2.68 dB. These were measured renders; no claim that a human has heard them.

Files: `auditions/procomp/<preset-id>.wav` and `<preset-id>-bypass.wav`; machine data: `auditions/procomp/{measurements,cpu}.json`. The directory is git-ignored and no samples/artifacts are staged. Repeat with `node --import tsx packages/synth-dsp/scripts/audition-procomp.ts`.

## Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run build -w packages/synth-dsp` | Pass; all other descriptors and Psy Bass generated side effects restored to HEAD |
| `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts` plus directly changed bridge/HQ tests | **32 files, 755 passed, 30 existing skips** |
| `npm run build` | Pass (existing Vite chunk-size/dynamic-import warnings only) |
| Sellable licence audit | Pass via `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` (tsx wrapper limitation below) |
| `UPDATE_SAG_SURFACE=1` once | Pass, 7 tests; regenerated `apps/web/public/sag-surface.json` |
| `UPDATE_SURFACE_GRAPH=1` once | Pass, 12 tests; regenerated `packages/synth/surface-graph.json` |

The web assets were rebuilt after the surface refresh; the built SAG/preset/Pro Compressor descriptor files match current public assets byte-for-byte. No whole-suite run, no flock, no golden-level updates. No process is left running after completion.

## Gaps and coordinator checks (reported only here)

- **Commits blocked by filesystem policy:** `.git` is mounted read-only. Git checkout failed with “Unable to create …/.git/index.lock: Read-only file system”. No sandbox escalation or Git-directory workaround was attempted. Commits created: **none**. Working-tree changes remain in this clone. Commit subjects should separate DSP/quality, face/integration, and presets/reports, each with `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. Nothing was pushed.
- The requested `git checkout HEAD -- <other descriptors>` cannot write the Git index under that policy. Safe restoration used `git show HEAD:<path>` to rewrite allowed working-tree files; all other descriptors and build side effects match HEAD exactly.
- The `npm run studio -- licence-audit --profile sellable` wrapper hit tsx CLI’s denied local IPC listen (`EPERM` on `/tmp/tsx-1000/*.pipe`). The exact licence-audit entry point was run successfully with `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`, which needs no listening socket.
- Browser appearance, 100%/200% face scale, touch/wiring interactions and audible real-song behaviour are unverified, as browser/server runs were forbidden. No persistent server is running; it is **not yet safe to claim live testing is ready**. Coordinator: build/start the coordinator server, add Pro Compressor in High-quality FX, compare bypass/mix zero, try a Kick key and Key listen, and check live meters/history and undo.
- Downloads is outside the sandbox’s writable roots. Audible exports remain in this checkout’s ignored `auditions/procomp/`; the coordinator can copy the twelve WAVs to `~/Downloads/` and open them for the user.
- The 0–5 ms lookahead labels are calibrated to **48 kHz**. Audio latency is always 240 frames; at another sample rate its physical duration changes, like the existing limiter. Other rates are not verified for timing/lead labels in this 0.1.0 lane.
- Limit is infinite ratio with a finite attack, not a guaranteed brickwall/true-peak ceiling. The safety fixture’s −3 dB threshold yielded a −2.57 dBFS sample peak. Preset description says to retain the master safety limiter last.
- The factory Bass sidechain duck recipe finds a separate channel whose head module is `kick`, excludes its own owner and writes `set_key` in the same undo envelope. If none exists, it applies settings and preserves existing routing; the preset description directs the user to choose a kick source. An extracted Drum Kit kick channel can be selected manually in the High-quality FX key picker. The plugin face uses the host’s Routing view for arbitrary key wiring. Plain CLI/command `apply_preset` keeps routing unchanged; the automatic Kick recipe is in ParamBridge, while the audition uses explicit `set_key`.
- Auto gain predicts static loss at −12 dBFS, capped at +12 dB; it does not continuously normalize LUFS. The transfer curve is the steady internal-detector curve. Its live point shows actual held input/output peaks, which can depart from the curve under an external key, attack/release, detector HP, RMS or key listen.

## Evidence (`path:line`)

- DSP timing, controls and lead: `packages/synth-dsp/dsp/procomp.dsp:1`, `:25`, `:44`, `:62`, `:75`; silence/level meters `:87`.
- Compiled raw-WASM arithmetic/timing: `packages/synth-dsp/scripts/procomp-fixture.ts:37`, `:47`; static/detector/60 s/change contracts `packages/synth-dsp/test/procomp.test.ts:6`, `:43`, `:96`; graph compensation/chunk/key contracts `packages/synth-dsp/test/procomp-graph.test.ts:28`.
- CPU calibration: `packages/synth-dsp/scripts/measure-procomp.ts:7`; imports/key declaration: `packages/synth-dsp/scripts/facts.ts:105`, `:313`.
- Face and read-only meters: `packages/plugin-ui/src/procomp/ProCompFace.tsx:40`, `:78`, `:82`; math/history: `packages/plugin-ui/src/procomp/model.ts:7`; complete layout: `packages/plugin-ui/src/layouts/procomp.ts:3`.
- HQ entry: `apps/web/src/pages/Synth/hqfx.ts:5`; shared editor/key picker: `apps/web/src/pages/Synth/parts/ProCompEditor.tsx:16`; meter bridge readback `apps/web/src/pages/Synth/pluginbridge.ts:342`; atomic factory key recipe `:571`.
- Preset offline audition/metrics: `packages/synth-dsp/scripts/audition-procomp.ts:54`, `:74`, `:88`; six factory preset files: `apps/web/public/presets/procomp/`.
- Attribution: `apps/web/public/wam/procomp/THIRD_PARTY.md:1`; measured finding: `LABS.md:1246`; handoff entry: `HANDOFF.md:155`.
