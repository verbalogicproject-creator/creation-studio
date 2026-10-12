# INV-035 Hats and Perc — worker report

Branch `codex/perc`; checkout `/home/eyaln/Desktop/codex/my_project/cs-perc`. No network, spend, browser or push.

| Part | Status | Evidence / remaining gate |
|---|---|---|
| 1. Instrument | Done | `perc` 0.1.0, eight models, four voices, velocity→level/tone, shared choke groups and optional host-written 1/16 decay. `packages/synth-dsp/dsp/perc.dsp:4`, `packages/synth/src/engine/core.ts:517`, `packages/synth/src/engine/events.ts:18`. |
| 2. Quality | Blocked | Click/finite/determinism and alias suppression checks implemented and pass; measured four-voice CPU is 4.520% phone-equivalent, above the requested <2% target. Owner listening remains unverified. |
| 3. Face | Done | Compact one-page family face with eight glyph keys, static envelope/filter response, applied traces, all 12 musical controls and key strip. `packages/plugin-ui/src/instruments/perc/PercFace.tsx:18`, `packages/plugin-ui/src/layouts/instruments.ts:10`, `apps/web/src/desk/windows/plugins.tsx:35`. Add track and its velocity line: `apps/web/src/pages/Synth/addtrack.ts:23`. No browser check under this brief. |
| 4. Sounds | Blocked | All 16 Sounds generated, objectively measured and rendered solo/Kick-only/against init; owner listening and placement in Downloads remain incomplete because this worker cannot write outside the checkout or /tmp. `apps/web/scripts/make-sounds.mjs:657`, `packages/synth-dsp/scripts/audition-perc.ts:29`. |

## DSP and integration

Hat and Ride share the six-square bank (inharmonic ratios 1, 1.483, 1.8, 2.546, 2.634, 3.902 before Metal spread). Bell weights its low oscillators more heavily and uses a longer linear envelope. Noise hat and shaker use squared/cubed tight noise envelopes. Clap has 0/10/20 ms bursts and a tail beginning at 30 ms. Snare mixes tuned sine body and noise; Tom uses the sine body with transient pitch drop. Tune is a semitone offset of the model’s internal oscillator bank/body, like Kick’s own tuning; MIDI pitch drives deterministic pan position. Normal note-off lets a one-shot finish. Choke is separate and fades in 3 ms. Group 0 is off; groups 1–8 are shared across Perc nodes, so a closed-hat track cuts a released open-hat tail on another track. A group is captured at note-on, preserving a ringing voice’s membership across subsequent group changes. Choke is bidirectional, as on Drum Kit. No sample pads or extra pad outputs are added; this is a stereo synth voice, and Drum Kit’s pad outputs remain untouched.

No envelope/phase resets to zero on retrigger. A reused voice rises from its current level; the choke multiplier also ramps from its current level. Model weights, velocity, output gain, pan, oscillator steps/edge coefficients and filter coefficients glide. Control-rate divisions/exp/pow are outside the oscillator loop. `packages/synth-dsp/dsp/perc.dsp:34`, `packages/synth-dsp/dsp/perc.dsp:41`, `packages/synth-dsp/dsp/perc.dsp:61`.

`sync=1` ends inside `15 / bpm` seconds using `sync_decay`, including the 1 ms attack. Tempo arrives through existing `songEvents`, at window start/seek and at tempo points. The existing core/runtime owns choking identically offline and live; bundles rebuilt. No forbidden schemas, `commands.ts`, `validate.ts`, host sources, `engine/compile.ts`, or other DSP sources changed.

## CPU

Frozen reference: `packages/synth-dsp/test/fixtures/proeq-v0.1.0.dsp`, compiled locally under ignored `artifacts/perc/reference/proeq`. Reference **2.348% PC/instance**. Conversion is `PC × 4.335 / 2.348`. `packages/synth-dsp/scripts/measure-perc.ts:15` and `:26`. Five alternating 20-second held-minus-asleep runs after two seconds of warm-up, Node 22, 48 kHz, 128 frames; choke group explicitly disabled so all four held voices compute. Instruments’ option params now reach the measurement program; standard Perc probes also disable choking.

| Model | PC / one voice | Phone / one voice | PC / voice at four | Phone total / four |
|---|---:|---:|---:|---:|
| Hat | 0.615% | 1.135% | 0.598% | 4.416% |
| Noise hat | 0.621% | 1.147% | 0.598% | 4.416% |
| Shaker | 0.621% | 1.147% | 0.599% | 4.424% |
| Ride | 0.618% | 1.141% | 0.606% | 4.475% |
| Bell | 0.612% | 1.130% | 0.601% | 4.438% |
| Clap | 0.616% | 1.137% | 0.596% | 4.401% |
| Snare | 0.614% | 1.134% | 0.599% | 4.424% |
| Tom | 0.616% | 1.137% | 0.612% | 4.520% |

Descriptor stores **1.147% phone/voice**, the conservative worst per-voice result across both configurations; its runs are converted too. Direct four-voice worst is **4.520%**, not a measured fresh phone value. **The <2% target is missed.** All eight DSP model paths currently compute; a future CPU step should specialize model paths or reduce the metallic-bank cost while preserving glides and alias suppression. No claim of completing this budget gate. The full DSP build rebuilt inherited Psy Bass/Psy FX outputs; every other descriptor and generated module output was restored byte-for-byte from HEAD. See commit/permission notes below.

## Aliasing and quality

Choice: original **PolyBLEP squares**, no oversampling. The nearest-edge quadratic corrects both transitions without audio-rate JS calls. Measure the actual compiled `square(freq)` against a naive square at coherent 16,384-point Hann bins, excluding ±3 bins around legal odd harmonics; after two seconds settling. This residual includes f32 phase/window leakage. Linear bank summation and one-pole filtering do not introduce oscillator intermodulation. The test is an oscillator probe at final 48 kHz, not a proof of every sample-rate/extreme modulation case. `packages/synth-dsp/scripts/alias-perc.ts:24`.

| Hz | PolyBLEP unwanted power / total | Naive | Reduction |
|---:|---:|---:|---:|
| 55.66 | -46.42 dB | -30.39 dB | 16.03 dB |
| 208.01 | -40.77 dB | -24.58 dB | 16.19 dB |
| 506.84 | -37.10 dB | -20.74 dB | 16.36 dB |
| 1022.46 | -34.27 dB | -17.73 dB | 16.54 dB |
| 2000.98 | -30.68 dB | -14.72 dB | 15.96 dB |
| 3688.48 | -25.91 dB | -11.74 dB | 14.16 dB |
| 6999.02 | -32.57 dB | -10.03 dB | 22.54 dB |

`count-imports.ts perc`: pow 0.016/frame and exp 0.016/frame = two calls each per 128-frame block; no sine, cosine, tanh or other audio-rate JS imports. `sq()` avoids the repeated-multiply/pow trap. Licence: our source MIT; descriptor closure `LicenseRef-STK-4.3`, permissive.

Tests: all eight models at low/high control settings with metallic/noise extremes for **60 seconds** (24 renders), bounded/finite/non-subnormal output and exact-zero tails; current-level retrigger and 3 ms choke envelope probes; same/other/off groups across nodes after note-off; velocity level/brightness; tone and pan; sync at 70/145/250 BPM; host tempo-point writes; fast repeated hats/four overlapping voices sample-identical across 1/17/128/63-frame event-span chunks. `packages/synth-dsp/test/perc.test.ts:27`, `:39`, `:50`, `:71`, `:82`. This proves envelope continuity/output contracts, not owner approval by ear or CPU-denormal behavior on actual phone hardware.

## Sounds and auditions

Generator section reads the instrument version from its descriptor. No inserts are needed, so it uses no hard-coded effect versions. Original synthesized assets only, no sample-pack material. Each Sound was trimmed against the same 32-hit 145 BPM line with velocities 0.9/0.45/0.7/0.5. Mono BS.1770 via ffmpeg ebur128, peak measurement and power-spectrum centroid; normalized spectral Hellinger distance 0–1. Common-line loudness range **−24.1…−23.8 LUFS** (0.3 LU spread). Raw init: **−33.3 LUFS / −13.02 dBFS peak**.

| Sound | LUFS / common line | Peak dBFS | Kick groove peak | Centroid Hz | Distance from init |
|---|---:|---:|---:|---:|---:|
| perc-bell-psy | -24.0 | -9.33 | -10.09 | 1670 | 0.789 |
| perc-clap-psy | -24.0 | -8.78 | -8.26 | 6809 | 0.530 |
| perc-hat-air | -24.0 | -7.87 | -6.91 | 12588 | 0.670 |
| perc-hat-dark | -24.0 | -3.07 | -4.21 | 1897 | 0.739 |
| perc-hat-open-noise | -24.0 | -13.16 | -12.54 | 9224 | 0.575 |
| perc-hat-open | -24.0 | -9.62 | -11.31 | 4687 | 0.753 |
| perc-hat-rolling | -24.1 | -4.31 | -3.91 | 6444 | 0.615 |
| perc-hat-tight | -24.0 | -2.42 | -2.71 | 5789 | 0.557 |
| perc-ride-bright | -24.0 | -9.11 | -10.09 | 6087 | 0.802 |
| perc-ride-dark | -24.0 | -10.23 | -10.07 | 2333 | 0.841 |
| perc-shaker-sand | -24.0 | -8.37 | -6.73 | 6253 | 0.517 |
| perc-shaker-tight | -24.0 | -8.36 | -6.83 | 11486 | 0.640 |
| perc-snare-body | -23.8 | -9.96 | -7.77 | 730 | 0.869 |
| perc-snare-tight | -24.0 | -7.99 | -6.98 | 6594 | 0.625 |
| perc-tom-high | -24.0 | -11.36 | -8.87 | 335 | 0.940 |
| perc-tom-low | -24.1 | -11.61 | -9.09 | 112 | 0.986 |

All 120 pairwise distances/loudness deltas are in `auditions/perc/measurements.json`. Closest pair by spectrum: Psy clap / Sand shaker, 0.0976; different burst/envelope shapes distinguish their time behavior. Measurements do not substitute for listening. Solo/Kick groove placements: fast hats/shakers 1/16, open hats/rides/bells offbeats, snare/clap backbeats, tom fill. Only Kick and the tested Perc Sound play in the groove. No bass, limiter or other instruments.

Existing WAVs (48 kHz float, safe to audition now):

- `/home/eyaln/Desktop/codex/my_project/cs-perc/auditions/perc/init-solo.wav`
- `/home/eyaln/Desktop/codex/my_project/cs-perc/auditions/perc/perc-<id>-solo.wav`
- `/home/eyaln/Desktop/codex/my_project/cs-perc/auditions/perc/perc-<id>-kick-groove.wav`
- `/home/eyaln/Desktop/codex/my_project/cs-perc/auditions/perc/perc-<id>-init-matched-then-sound.wav` (init first, gain-matched, then Sound on the identical velocity line)
- `/home/eyaln/Desktop/codex/my_project/cs-perc/auditions/perc/open-closed-choke.wav`

Files/JSON remain ignored. **Not copied to `~/Downloads/`: filesystem grants only this checkout and /tmp.** Coordinator can copy `auditions/perc/` to `~/Downloads/inv035-perc-auditions/`, or regenerate directly with `AUDITION_DIR=~/Downloads/inv035-perc-auditions node --import tsx packages/synth-dsp/scripts/audition-perc.ts` outside this sandbox. Listen for closed-hat cutoff of the open tail, click-free rolls, three-burst clap, tuned tom pitch drop, model separation and Kick timing. **Owner listening is unverified.**

The app build is ready, but no server was started (brief requires nothing left running). App hand testing is **not announced safe** until the coordinator merges, builds and starts its server. Then Add track → Hats and Perc, vary velocities, load Sounds, and test an open-hat track/closed-hat track sharing group 1; set group 0 to hear independent tails.

Reproduce:

```sh
node --import tsx packages/synth-dsp/scripts/measure-perc.ts
node --import tsx packages/synth-dsp/scripts/alias-perc.ts
node --import tsx packages/synth-dsp/scripts/audition-perc.ts --levels
node apps/web/scripts/make-sounds.mjs
node --import tsx packages/synth-dsp/scripts/audition-perc.ts
```

## Gates

- `npm run typecheck`: **pass**.
- `npm run build -w packages/synth-dsp`: **pass**. Other descriptors/generated modules restored byte-for-byte; Perc recalibrated afterward against the frozen reference. The required checkout command was denied by read-only Git metadata, so the equivalent byte restoration used `git show`; see execution gaps.
- Required focused Vitest selection, plus Add track and runtime freshness checks: **35 files, 691 passed, 30 existing skipped**. First run found the old explicit custom-face roster; its expectation now includes Perc and the final complete selection passes. No full suite was run.
- `npm run build`: **pass**; ordinary inherited chunk/dynamic-import warnings only.
- Sellable licence audit: **pass**, 32 modules, zero GPL/AGPL. Executed the CLI through Node's tsx loader because the npm/tsx wrapper's IPC socket is denied.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: **pass**, 7 tests; regenerated exactly once at the end.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: **pass**, 12 tests; regenerated exactly once after SAG.
- `git diff --check`: **pass**. Every other module descriptor matches HEAD. Forbidden source paths have no changes. Nothing was left running.

## Commits and execution gaps

**Commits: none; never pushed.** `.git` is read-only in this session. Both the required `git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json` and `git add packages/synth-dsp/dsp/perc.dsp` failed with `Unable to create .../.git/index.lock: Read-only file system`. Rather than leave other descriptors mutated, restored their bytes with `git show HEAD:<path>` and wrote them only to allowed working-tree paths. The sandbox cannot stage, create objects or update branch refs, so the requested per-step commits cannot be made here. No bypass attempted.

Proposed coordinator commit subjects (not real hashes):

1. `INV-035: add four-voice synthesized Hats and Perc with shared choking`
2. `INV-035: add compact Perc face, velocity starter line and sixteen measured Sounds`
3. `INV-035: record qualification and regenerate SAG and surface graph`

A complete binary review patch is saved at `/home/eyaln/Desktop/codex/my_project/cs-perc/artifacts/perc/inv035-perc.patch`; it includes new/generated files and excludes the pre-existing brief. It is ignored and must not be committed.

Use this trailer on each: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. Existing untracked `docs/workers/briefs/inv035-hats.md` was provided before this turn and is left alone.

The `npm run studio -- licence-audit --profile sellable` wrapper hit tsx IPC `listen EPERM`; the same CLI run via `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` passes. No spend or server call was made. Runtime bundles were regenerated; source imports under forbidden host/compiler paths were not edited.
