# FX lane A: 3D Delay 0.1.0 — delivery report, 2026-10-12

Implementation and numerical qualification are complete in `cs-fx-delay3d`, branch `codex/fx-delay3d`. **Integration readiness is blocked by four shared test expectations outside this lane's ownership.** Nothing was pushed, spent, or run in a browser. No server is left running. The dataset's raw WAVs stay under git-excluded `.hrir/`; auditions stay under git-excluded `auditions/delay3d/`.

1. **Binaural basis — Done.** Deterministic 2048-point cepstral minimum-phase conversion, separately retained fractional 20%-peak-onset ITD, mirrored magnitude/ITD calibration for exact centre symmetry, generated coefficient/ITD/angle table and `.d.mts`, constant-coefficient unrolled Faust FIRs, distance/air ring encoder, two-mode decoder. See `packages/synth-dsp/scripts/bake-hrir.ts:53`, `packages/synth-dsp/scripts/bake-hrir.ts:62`, `packages/synth-dsp/dsp/binaural.lib:1`, `packages/synth-dsp/src/hrir-sadie-ku100.mjs:2`. The selected ring is six speakers at 0, ±60, ±120, 180°, 64 taps, four delay taps retained. The eight-speaker/128-tap first build was 14.417% headphones / 3.690% speakers in phone units and was rejected for CPU. The six-speaker ring preserves front/rear and mirror symmetry with a larger angular interpolation gap. Worst selected truncation: 0.522 dB RMS, 4.582 dB peak notch error, discarded energy ≤-25.527 dB over 211 Hz–20 kHz. Errors compare full/truncated **minimum-phase mirrored magnitude**, not the discarded original all-pass phase. The 8×128 bake's corresponding worst RMS error was 0.229 dB. This is an explicit CPU/colour compromise.

   SADIE II D1 (Neumann KU100), modified minimum-phase horizontal HRIRs. Copyright 2018 University of York. Apache-2.0. Armstrong, Thresh, Murphy and Kearney (2018), Applied Sciences 8(11), 2029, doi:10.3390/app8112029. Full Apache licence text and the required notice ship in the table and descriptor notes; see `packages/synth-dsp/scripts/licence.ts:242` and `LABS.md:1359`. No network download or raw WAV addition was made.

2. **delay3d DSP/descriptor — Done.** Version 0.1.0, 43 parameters including the hidden host/key/orbit fields; permanent `tap1..4_*` families. Four mono lines, ping-pong/circular/parallel permutations, coefficient-smoothed loop HP/LP/tone, drive and two allpasses, smoothed tap count/gains/azimuth/distance/spread/width/mix/return, synced or millisecond timing, stereo key duck with self fallback, binaural/speakers decode. Time changes use the existing two-read crossfade copied into this DSP. Orbit changes angle, never time, so no modulated fractional read or wow/Doppler is implemented. Static time and baked fixed ITD reads are linearly interpolated. See `packages/synth-dsp/dsp/delay3d.dsp:42`, `packages/synth-dsp/dsp/delay3d.dsp:56`, `packages/synth-dsp/dsp/delay3d.dsp:91`, `packages/synth-dsp/dsp/delay3d.dsp:122`.

   Stereo input is summed for the wet source; dry stereo stays intact. Azimuth is ±180° (research initially proposed ±90°) to allow the rear ring. Delay times clamp to 8 s at 48 kHz; the face ruler follows the same clamp. A one-tap ping-pong has no enabled partner and therefore no feedback repeats; parallel is the one-tap recirculating route. The 0–10 orbit table's longest period is two beats, so Tape orbit uses two beats rather than the research's unsupported one-bar setting. Mode/mix smoothing takes place before parked decode paths stop; mix zero is bit-exact on initialization and after the fade settles. Fixed 48 kHz HRIR/ITD samples are not resampled or qualified at other sample rates.

3. **Automated quality — Done; headphone perceptual approval — Blocked.** Centre L/R is exact, mirrored placement agrees within float32 summation error, all 33 sync/tempo fractional impulse arrivals are within 0.05 frame, key/self duck and recovery pass, latency probe and descriptor both say zero, 60 s extremes in all routes/modes have zero nonfinite/subnormal samples. Maximum stress peaks are 12.662 headphones / 12.507 speakers (+6 dB return, width 2, every tap at max level/min distance/min time, 8×noise burst followed by tail). The deliberately hot stress case is not a recommended listening level. Time/tempo/azimuth/orbit/mode/mix/filter changes on a 0.1-amplitude 233 Hz source have max adjacent delta 0.003050 versus baseline wet 0.001318. See `packages/synth-dsp/test/delay3d.test.ts:57`.

   At 15/30/45/60/90°, low-frequency (500 Hz) interaural **phase delay** is 0.158/0.333/0.519/0.685/0.747 ms, broadband ILD 4.35/7.99/12.46/17.40/17.62 dB; positive-right placement is earlier/louder on the right. At intermediate ring angles, a shared front component can keep the largest impulse peaks aligned (45° peak lag = 0); the phase delay measures the low-frequency time cue. ILD is frequency-dependent and not strictly monotonic at every finely sampled angle (75° versus 90° differs slightly). Human front/rear externalisation is unverified. Question for the coordinator/user: does the KU100 horizontal placement read correctly on the user's headphones?

   Mono impulse-sum dB versus mean stereo channel power:

   | Azimuth | Headphones | Speakers |
   |---:|---:|---:|
   | 0° | 0.000 | 0.000 |
   | 45° | −1.662 | −0.602 |
   | 90° | −3.013 | −1.249 |
   | 135° | −2.087 | −0.602 |
   | 180° | 0.000 | 0.000 |

   Speaker mode has zero interaural delay and positive equal-power gains, so it has no ITD comb cancellation. The six-speaker ring does not contain a hard-left/right 90° speaker; its extreme pan is consequently narrower. Headphones mode can comb in mono by frequency; the table is broadband energy, not a per-frequency loss bound. Imported JS math per block: exp 1, pow 5, tan 3 in both driven modes, with no audio-rate imports. Six ten-second silent-tail windows: slowest above median 1.53% headphones / 1.59% speakers. See `packages/synth-dsp/scripts/facts.ts:115`, `packages/synth-dsp/scripts/audition-delay3d.ts:57`.

   | Mode | PC core % | Pro EQ 0.1.0 PC % | Calibrated phone-core % |
   |---|---:|---:|---:|
   | Headphones | 3.686 | 2.152 | **7.425** |
   | Speakers | 1.840 | 2.151 | **3.708** |

   Both modes meet the under-8% target. Same-session `measure.ts` method: real EngineCore behind a held Psy Bass, baseline subtraction, 48 kHz, 128 frames, four taps, orbit/drive/diffusion on, feedback .95, five alternating 20-second runs after two-second warmups. Formula `new_pc × 4.335 / reference_pc`; reference compiled from `test/fixtures/proeq-v0.1.0.dsp` in /tmp, never today's Pro EQ 0.2.0. Descriptor stores the higher phone number, not PC units. All other descriptors were untouched.

   **Aliasing:** isolated actual compiled rational shaper, drive 1, coherent 5 kHz/0.5-peak probe: the 25 kHz fifth harmonic folds to 23 kHz at **-21.26 dBc**. There is no −60 dBc or general antialiasing claim. This is one folded partial, not total alias energy or the filtered full loop. Loop filtering reduces subsequent passes. See `packages/synth-dsp/dsp/delay3d.dsp:66`, `packages/synth-dsp/scripts/audition-delay3d.ts:74`.

4. **Face/layout — Done; browser verification — Blocked.** Top-down listener, four draggable rings, actual DSP orbit dots (no UI oscillator), angle/distance paired gestures, pointer capture/cancel/unmount cleanup, keyboard moves, clamped beat-grid ruler, Time & taps / Loop / Space / Output plates, headphones/speakers selector and caption, all writable ports present through kit controls/SAG. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:12`, `packages/plugin-ui/src/delay3d/model.ts:4`, `packages/plugin-ui/src/layouts/delay3d.ts:5`, `packages/plugin-ui/src/faces.tsx:40`, `packages/plugin-ui/test/delay3d.test.tsx:11`. Browser is forbidden for workers. Question for the coordinator: can Chrome verify resized/detached-face polar drags, pointer cancel/one undo, keyboard/SAG geometry, and live orbit/key/mode readback?

5. **Eight presets and auditions — Done; factory discoverability — Blocked until coordinator index regeneration.** `apps/web/public/presets/delay3d/` contains all eight research presets (Tape orbit honestly omits wow). Real song compiler and EngineCore render Psy Bass and Acid **lead**, both modes, source soloed, with a muted kick pre tap for key duck. 32 preset/source/mode measurements plus 14 spread/orbit/diffusion/self/key/tempo cases; raw, LUFS-matched, mono and difference listening files for each preset. Every extra render is also measured against its own bypass, including the matching tempo map. See `packages/synth-dsp/scripts/audition-delay3d.ts:33`, `packages/synth-dsp/scripts/audition-delay3d.ts:106`, `packages/synth-dsp/scripts/audition-delay3d.ts:126`.

   Evidence lives at `/home/eyaln/Desktop/codex/my_project/cs-fx-delay3d/auditions/delay3d/`: `presets.json`, `extras.json`, `cpu.json`, `alias.json`, `silent-tail-cpu.json`, `LISTEN.txt`. The raw presets are quieter than bypass because of the linear dry/wet mix; gain is not factory-loudness-calibrated. Matched variants are for fair listening and do not change preset parameters. Worst raw preset peak -3.90 dBFS; all 32 raw renders are below full scale. Bypass Psy Bass -17.47 LUFS, Acid lead -16.53 LUFS. Question for the coordinator: can the preset index be regenerated at merge and the listening files copied into ~/Downloads (outside this sandbox's writable roots)?

   **Headphones-only listening note:** use headphones to judge the headphones files' spatial placement; speakers will cross-feed the intended ear cues. This is horizontal KU100 binaural rendering, with no elevation and no promise of personalised externalisation. Start with `lead-slapback-centre-headphones-matched.wav`, `lead-psy-dotted-ping-headphones-matched.wav`, and `lead-huge-spiral-headphones-matched.wav`; compare the corresponding speakers and mono files. Chrome/live playback and the user's ear are unverified. The web build exists, but no server is running: this worker is **not announcing a safe live-DAW testing window**.

   | Source | Preset | Mode | Processed LUFS | ΔLU to bypass | Difference/bypass dB |
   |---|---|---|---:|---:|---:|
   | bass | Huge spiral | headphones | -21.95 | -4.48 | -6.32 |
   | bass | Kick-ducked dub | headphones | -21.81 | -4.34 | -8.05 |
   | bass | Mono-safe room echo | headphones | -20.54 | -3.07 | -9.40 |
   | bass | Psy dotted ping | headphones | -20.00 | -2.53 | -10.57 |
   | bass | Slapback centre | headphones | -19.89 | -2.42 | -11.58 |
   | bass | Tape orbit | headphones | -20.51 | -3.04 | -9.21 |
   | bass | Triplet cascade | headphones | -20.51 | -3.04 | -9.53 |
   | bass | Wide stab trail | headphones | -20.61 | -3.14 | -10.22 |
   | bass | Huge spiral | speakers | -22.16 | -4.69 | -6.28 |
   | bass | Kick-ducked dub | speakers | -21.83 | -4.36 | -8.03 |
   | bass | Mono-safe room echo | speakers | -20.54 | -3.07 | -9.48 |
   | bass | Psy dotted ping | speakers | -20.10 | -2.63 | -10.57 |
   | bass | Slapback centre | speakers | -19.89 | -2.42 | -11.59 |
   | bass | Tape orbit | speakers | -20.54 | -3.06 | -9.34 |
   | bass | Triplet cascade | speakers | -20.52 | -3.05 | -9.67 |
   | bass | Wide stab trail | speakers | -20.61 | -3.14 | -10.26 |
   | lead | Huge spiral | headphones | -22.23 | -5.70 | -4.75 |
   | lead | Kick-ducked dub | headphones | -20.96 | -4.42 | -7.82 |
   | lead | Mono-safe room echo | headphones | -19.49 | -2.95 | -9.75 |
   | lead | Psy dotted ping | headphones | -19.49 | -2.96 | -9.70 |
   | lead | Slapback centre | headphones | -18.98 | -2.45 | -11.52 |
   | lead | Tape orbit | headphones | -19.40 | -2.87 | -9.30 |
   | lead | Triplet cascade | headphones | -19.49 | -2.96 | -9.78 |
   | lead | Wide stab trail | headphones | -19.62 | -3.08 | -10.37 |
   | lead | Huge spiral | speakers | -22.38 | -5.85 | -4.73 |
   | lead | Kick-ducked dub | speakers | -20.96 | -4.42 | -7.81 |
   | lead | Mono-safe room echo | speakers | -19.49 | -2.95 | -9.68 |
   | lead | Psy dotted ping | speakers | -19.52 | -2.98 | -9.78 |
   | lead | Slapback centre | speakers | -18.98 | -2.45 | -11.49 |
   | lead | Tape orbit | speakers | -19.40 | -2.87 | -9.22 |
   | lead | Triplet cascade | speakers | -19.47 | -2.94 | -9.77 |
   | lead | Wide stab trail | speakers | -19.61 | -3.08 | -10.38 |

**Gates and coordinator work.** DSP build passes (43 parameters, zero latency, only allowed imports); `npm run typecheck` passes; `npm run build` passes (existing Vite chunk/dynamic-import warnings); sellable licence audit passes (38 modules, 158 production dependencies, no GPL/AGPL). Final requested focused gate: **553 passed / 4 failed / 557 total**, 25 files. All 12 delay3d DSP tests and 4 delay3d face tests pass; all eight preset files parse and stay within descriptor ranges. Four failures are outside owned files: `packages/plugin-ui/test/faces.test.tsx:35` still expects every face to be AutoFace before registration; `faces.test.tsx:50` omits delay3d from the exact custom list; `packages/plugin-ui/test/gates.test.ts:94` still lists delay3d as lacking presets; `apps/web/src/pages/Synth/presets.test.ts:33` expects the coordinator-owned index to contain the eight new files. **Blocked:** these cannot be fixed inside lane ownership. Question: can the coordinator update those shared expectations, regenerate the preset index, and add the lane to HANDOFF at merge? No worker edits to those files, schemas, commands, engine, host, other lanes, or HANDOFF were made.

Final surface gates, each run exactly once: `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` **7/7 pass**; then `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` **12/12 pass**. Generated `apps/web/public/sag-surface.json` and `packages/synth/surface-graph.json` are included as required by those gates. Final `git diff --check` passes. A final web build copied the final descriptor and both WASM binaries; dist/public bytes match. The final descriptor CPU field and its per-mode/run fields all use phone units; raw PC data stays in the ignored evidence and this report. No test, build, audition or server job remains running.

**Commits.** Git metadata is read-only in this sandbox; no commit hashes exist and no push was attempted. Proposed finished-step commits for the coordinator:

- `delay3d: bake SADIE KU100 minimum-phase ring and reusable binaural decode`
- `delay3d: add four-tap binaural delay, keyed duck and numerical qualification`
- `delay3d: add listener face, eight presets and measured auditions`

Each commit trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`.
