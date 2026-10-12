# P3.4 Pro Filter Stage B+ — completion report

Worker clone `cs-pf-b`, branch `codex/pf-b`, 2026-10-12. No network, spending, browser, push or persistent server. No schema, command, validator, host or `dsp/psyfx*` edits.

## Parts 1–7

| Part | Status | Evidence |
|---|---|---|
| 1. Version and compatibility | Done | Sole module bump: `profilter` 0.2.0; descriptor `compatibleVersions: ["0.1.0"]`. Original defaults, parameter IDs and existing choice IDs retained. All 20 legacy character/type/slope combinations AND stepped parameter automation/mix-to-dry fades are bit-identical to compiled v0.1.0. Existing four factory presets remain byte-identical, including their 0.1.0 references. `packages/synth-dsp/dsp/profilter.dsp:4`; `packages/synth-dsp/scripts/build.ts:120`; `packages/synth-dsp/test/profilter-b.test.ts:46`. |
| 2. Types | Done | Append type 5 Comb, 6 Formant, 7 Phaser. Comb uses FX0 interpolated delay and ±0.95 feedback, cutoff tuning and `comb_polarity` (0 positive, 1 negative). Formant uses the shared bass vowel rows. Phaser specialises the FX0 allpass structure to six static stages, cutoff centre and resonance feedback; no internal LFO. `packages/synth-dsp/dsp/profilter.dsp:98`; `packages/synth-dsp/dsp/profilter.dsp:112`. |
| 3. 6 dB | Done | Append slope value 2 after 12/24 dB. LP/HP use one-pole TPT, independent of resonance/character; other classic shapes retain their 12 dB tap for this choice. Impulse/transfer checks pass. `packages/synth-dsp/dsp/profilter.dsp:93`; `packages/synth-dsp/test/profilter-b.test.ts:138`. |
| 4. Stereo/Mid/Side | Done | Two cores total; half-sum/half-difference encoding, clean decoding. Unselected component bypasses filtering AND output gain. Original L/R remains the dry reference. Mix 0 is bit-exact in all 24 type/mode combinations, including +12 dB level. `packages/synth-dsp/dsp/profilter.dsp:120`; `packages/synth-dsp/test/profilter-b.test.ts:81`. |
| 5. Vowel morph | Done | `vowel`, `vowel_a`, `vowel_b`, `morph` 0..1. A's default choice 5 (“Selected”) follows `vowel`; A/B choices 0..4 are A/E/I/O/U. Frequencies, bandwidths and relative dB levels interpolate. Block-rate TPT coefficients and gains glide for 10 ms, avoiding audio-rate JS math. Cutoff 1000 Hz is the unshifted table. A/B endpoints and midpoint, edits and impulse curves verified. `packages/synth-dsp/dsp/vowel.lib:53`; `packages/synth-dsp/src/vowel-tables.mjs:5`; `packages/synth-dsp/test/profilter-b.test.ts:95`. |
| 6. Gates and CPU | Done | Four new goldens, chunk determinism (37/100/128/512/1000), 24 extreme 60 s impulse tails with no NaN/Inf/float32 denormal, exact dry, M/S preservation, click guard and response/impulse agreement. Worst tested CPU 3.105% phone equivalent. All required gates pass; final surface graph status below. `packages/synth-dsp/test/profilter-b.test.ts:69`; `packages/synth-dsp/test/profilter-b.test.ts:101`; `packages/synth-dsp/scripts/measure-profilter-b.ts:17`. |
| 7. Presets and face | Done | Six factory presets, all 15 ports placed. Shape selector has the new types; M/S, Comb polarity and conditional formant/morph plate use family segments/knobs/ports. Inapplicable character/slope controls are disabled for new types; display shows the processed M/S component. Six solo engine auditions against bypass plus an engine-owned morph ride, measured below. `apps/web/scripts/make-presets.mjs:21`; `packages/plugin-ui/src/layouts/instruments.ts:328`; `packages/plugin-ui/src/profilter/ProFilterFace.tsx:155`; `apps/web/scripts/audition-profilter-b.ts:12`. |

## CPU

DAW method: `measureCpu` / EngineCore, one held Psy Bass note, effect minus source-only cost, 128-frame blocks, 48 kHz, 2 s warm-up, five alternating 20 s renders; median. Same-session Pro EQ **2.248% PC** (runs 2.247, 2.235, 2.252, 2.252, 2.248). Convert every row as **PC × 4.335 / 2.248**. `descriptor.cpu` stores the worst row in phone units, with PC/reference figures and all rows retained; all other descriptors retain their original phone CPU figures.

| Type/configuration | PC core % | Phone equivalent % |
|---|---:|---:|
| LP (Clean) | 1.523 | 2.937 |
| LP (Ladder) | 1.503 | 2.898 |
| HP (Clean) | 1.526 | 2.943 |
| HP (Ladder) | 1.519 | 2.929 |
| BP (Clean) | 1.530 | 2.950 |
| BP (Ladder) | 1.570 | 3.028 |
| Notch (Clean) | 1.555 | 2.999 |
| Peak (Clean) | 1.549 | 2.987 |
| Comb (Clean) | 1.514 | 2.920 |
| Formant (Clean) | 1.512 | 2.916 |
| Phaser (Clean) | 1.511 | 2.914 |
| Comb negative low (Clean) | 1.515 | 2.921 |
| Formant high I/U (Clean) | 1.512 | 2.916 |
| Phaser Mid (Clean) | 1.497 | 2.887 |
| Phaser Side (Clean) | 1.498 | 2.889 |
| LP 6 dB (Clean) | 1.505 | 2.902 |
| HP 6 dB (Clean) | 1.610 | 3.105 |

Worst tested: **HP 6 dB, 3.105%**, under 3.5%. All branches retain state continuously; two-channel M/S routing avoids four filter cores. Before the optimisation, the expanded matrix reached 3.600% (BP Clean); moving new formant coefficient division to block rate and specialising the static phaser to six stages reduced the cost. `artifacts/profilter-b/cpu-before-optimization.json` and `cpu.json` preserve both sessions. CPU is an estimate calibrated against Pro EQ's phone measurement, not a new phone-device measurement. Never pinned in a test.

## Preset measurements and audition paths

Two solo Acid melody voices, distinct 1/16 riffs, pan ±0.7, channel -15 dB; seed 731, 145 BPM, 4 bars + 1 s tail; EngineCore offline float32 stereo 48 kHz. No loudness normalization or limiter.

Bypass: **RMS -30.71 dBFS, peak -12.96 dBFS**. Measurements cover both channels, including the tail. Difference % = RMS(wet − bypass) / RMS(bypass) × 100; differences include phase and level, without alignment or loudness matching. Formant Talk was raised to +9 dB wet level after the initial +1 dB audition lost 7.52 dB RMS; final loss is 1.04 dB.

| Preset | RMS dBFS | Peak dBFS | RMS change dB | Difference RMS dBFS | Difference % |
|---|---:|---:|---:|---:|---:|
| Comb crystal | -33.28 | -14.71 | -2.57 | -35.75 | 55.98% |
| Comb hollow | -32.78 | -14.43 | -2.07 | -37.73 | 44.55% |
| Formant talk | -31.74 | -13.68 | -1.04 | -30.70 | 100.05% |
| Formant side whisper | -31.63 | -12.96 | -0.92 | -38.83 | 39.25% |
| Phaser liquid | -32.57 | -15.60 | -1.87 | -31.27 | 93.76% |
| Phaser mid focus | -32.82 | -14.10 | -2.11 | -35.57 | 57.15% |

Files, all real offline-engine float32 stereo 48 kHz WAVs, **7.62069 s**:

- `artifacts/profilter-b/auditions/bypass.wav`
- `artifacts/profilter-b/auditions/comb-crystal.wav`
- `artifacts/profilter-b/auditions/comb-hollow.wav`
- `artifacts/profilter-b/auditions/formant-talk.wav`
- `artifacts/profilter-b/auditions/formant-side-whisper.wav`
- `artifacts/profilter-b/auditions/phaser-liquid.wav`
- `artifacts/profilter-b/auditions/phaser-mid-focus.wav`
- `artifacts/profilter-b/auditions/vowel-a-i-a-ride.wav` — existing shape/patch-bay contract drives `morph` 0 → 1 → 0 over 16 beats. RMS -36.67 dBFS, peak -21.64 dBFS; difference 99.41%.

Machine-readable measurements: `artifacts/profilter-b/auditions/measurements.json`. Absolute folder: `/home/eyaln/Desktop/codex/my_project/cs-pf-b/artifacts/profilter-b/auditions`. Safe to listen to these offline files. No browser playback or human listening is claimed.

## Validation

- `npm run typecheck` — PASS.
- `npm run build -w packages/synth-dsp` — PASS. CPU measured separately and written back in phone units.
- `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts packages/synth/test/profilter.test.ts apps/web/src/pages/Synth/profilter/profilter.test.ts` — **29 files / 753 passed / 30 existing skipped**. Includes the required selection and additional legacy/phone-model contracts.
- `npm run build` — PASS.
- `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` — PASS, zero nonpermissive modules in this profile. Original Zavalishin TPT/ZDF and textbook allpass/delay methods; no Surge XT or Vital code. Existing shared-library attribution retained; Csound numerical table source retained.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` — **PASS, 12 tests**, executed exactly once after final facts/LABS.
- `UPDATE_GOLDENS=1` used deliberately for the four new-type goldens, then refreshed after the formant/phaser optimisation. Legacy audio fixture remained fixed; the pre-FX0 Vowel extraction golden still passes.

Logs: `artifacts/profilter-b/{typecheck,dsp-build,dsp-facts,tests,profilter-tests,web-build,licence-audit,cpu,surface-graph,final-facts}.log`. All evidence/renders stay uncommitted under `artifacts/`.

## Resolved gaps / remaining verification

- The required test selection exposed a pre-existing Psy FX test expecting an auto face and pending Sounds, although committed HEAD already has a custom face and factory Sounds. Updated only those stale test assertions (`packages/synth-dsp/test/psyfx.test.ts:181`); no Psy FX DSP/host/schema changes.
- Full DSP builds rewrote unrelated descriptor facts/CPU. Unrelated descriptor churn was restored; Vowel/Psy FX keep refreshed source hashes/licence facts because they inline the shared library, with their original phone CPU preserved. Their WASM bytes are unchanged.
- Browser geometry, detached-window/manual controls and human listening remain the coordinator/user's checks; no browser or server was started, as requested. Live UI is not announced as safe to test with a running server.
- The brief restricts all writes to this clone; `~/Downloads/` is outside it and outside this worker's writable roots. The coordinator should copy the eight WAVs to Downloads for the user's listening window. No permission question or out-of-clone write was attempted.
- Phone-equivalent numbers require actual phone remeasurement before being treated as phone device results.

## Commits

**Blocked: no commits created.** The requested `git add` failed with `fatal: Unable to create .../.git/index.lock: Read-only file system`. The sandbox permits source edits but exposes this clone's `.git` read-only; approval is unavailable. No push was attempted. All implementation, tests, measured auditions and documentation remain in the working tree for the coordinator to commit.

A complete binary patch (tracked changes plus all untracked source/preset/report files, excluding ignored artifacts) is prepared at `artifacts/profilter-b/implementation.patch`; the ready commit message is `artifacts/profilter-b/commit-message.txt`:

```text
P3.4: complete Pro Filter Stage B+ with compatible DSP and measured presets

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

## Emergent insights

None; the specialisation and two-core routing are task optimisations, not an unplanned feature.
