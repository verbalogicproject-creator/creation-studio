# Full-height listener polish — 2026-10-12

**Done.** The listener now uses a **202 × 202 px square spanning the full 202 px glass height**, with a 194 px outer field (96% of that height). The distance circle grows **144 → 170 px**, minimum tap radius **44 → 56 px**, and maximum radius **72 → 85 px**. All 24 px draggable handles retain 4 px clearance for the kit focus outline at every angle/distance. The DOM-free inverse geometry, paired one-undo gestures, keyboard/cancel behavior, saved rings and actual DSP orbit dots remain intact. See `packages/plugin-ui/src/delay3d/model.ts:4`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:86`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:102`.

The side space contains the existing beat ruler with four small read-only labels such as `Tap 1: 4.00 beats`. Values use the existing `tapBeats` model with applied sync/time/multiplier/tempo readback when available, including the DSP's 8 s time clamp; no added controls, clocks or parameter writes. Separate lanes prevent coincident taps' labels from overlapping, and right-edge labels align inward. The existing orbit hint moves beside the listener, beneath the ruler, in a **10 px / 12 px** line. No duplicate tap table. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:111`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:125`, `packages/plugin-ui/src/delay3d/styles.ts:9`.

**Measured size.** ReactDOM server rendering at applied descriptor maxima in Taps, Loop, Space and Output reports **960 × 526 px** in every tab; the panel stays **208 px**. Vertical accounting remains 16 padding + 38 header + 218 bezel + 14 gaps + 32 tab bar + 208 panel = **526 px**. Glass accounting: **928 × 202 px**, comprising a 202 px listener, 12 px gap and 714 px side area. Side content requires 198 px height (24 padding + 154 ruler + 8 gap + 12 hint) inside 202 px. The coordinator measured the preceding face in Chrome at **960 × 600, no scroll or errors**. With unchanged outer dimensions, the new fitted window is expected to remain **960 × 600**; this polish has not been checked in Chrome by the worker. Temporary evidence: `/tmp/delay3d-listener-size.json`, `/tmp/delay3d-listener-face.html`. Coordinator follow-up: verify full-height framing, drag/keyboard/undo at all quadrants, live orbit/tap-time readback and labels at the ruler's ends. No browser or server was started.

**Validation.** Ten face tests pass, including full-height geometry/field bounds with focus clearance, reversibility and grouped undo, actual orbit readback, all 36 writable kit/SAG ports, shared headings/selector, and the side readout's applied time versus saved time with no extra controls. Full requested focused gate: **600/600 tests, 28/28 files**, including the 12 delay3d DSP tests, plugin-ui and preset checks. Typecheck, web build and sellable licence audit pass (38 modules, 158 production dependencies, no GPL/AGPL; existing build warnings). DSP build passes: source unchanged/compile skipped, 43 parameters, zero latency, allowed imports. Its serialization-only descriptor rewrite was restored, including the built copy. Implementation changes are confined to the face/model/styles and owned face tests; no DSP, parameter, descriptor, layout-map, preset, engine, host or LABS changes. Final graph gates ran once each in the requested order: `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` **7/7 pass**, then `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` **12/12 pass**. Both regenerated graphs are byte-identical: presentation changed, while parameter/layout declarations and LABS evidence did not. Final `git diff --check` passes.

**Commit I would make:**

```text
delay3d: fill the glass height with the listener and show real tap times

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

No commit or push attempted; this worker's read-only Git metadata was established earlier. The coordinator can commit the finished step. No job or server is left running.

---

# Coordinator refinements to the compact 3D Delay face — 2026-10-12

All three refinements are **Done** in `cs-fx-delay3d`. Implementation edits are restricted to `packages/plugin-ui/src/delay3d/` and its face tests. This report and the requested generated-graph gates are the only ancillary work. No DSP, descriptor, parameter, layout-map, preset, engine or host changes remain. The coordinator verified the preceding version in Chrome on a real song: **960 × 633 window, no scroll, no page errors**. The new version still needs its Chrome check.

1. **Remove duplicate table and spread out taps — Done.** The glass now contains only the full-width listener and the beat ruler beneath it, plus the existing orbit hint. All tap values are edited in the four rows below. Listener SVG: **928 × 180 px**. Outer circle diameter grows **128 → 144 px**; minimum display radius grows **20 → 44 px**, moving near taps clear of the head without changing DSP distance or azimuth. Zero-distance neighbouring compass handles are **62.23 px** apart (24 px diameter each), versus 28.28 px before. All targets remain inside the SVG; polar inversion, keyboard edits, paired begin/set/commit, cancel and DSP orbit readback remain intact. See `packages/plugin-ui/src/delay3d/model.ts:4`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:84`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:114`.

2. **Shared column headers and numbered rows — Done.** One header row: **Time x / Level / Azimuth / Distance**; row labels **1–4**. Kit Knob legends hide their repeated text visually using font size zero, while ports and cable counts stay visible. Original dial and number-entry aria-labels remain complete (`Tap 1 time ×`, `Tap 1 level`, etc.), with unchanged SAG identities. Knobs render at the kit's 36 px small size; applied readouts remain visible in each row. Every writable parameter retains its kit port. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:62`, `packages/plugin-ui/src/delay3d/styles.ts:38`, `packages/plugin-ui/test/delay3d.test.tsx:107`.

3. **Compact time selector — Done.** One dropdown beside the ms knob replaces the eleven continuously visible buttons. The native details/summary shell holds the kit's Segments choice control and ParamMenu/Port, preserving **all sync values 0–10** and one undo step per changed choice. Value 0 is labelled `ms`; ms editing remains enabled only at 0. The menu opens above the time band as an overlay inside the face, closes on selection, Escape, outside pointer or focus departure, and focuses the current option when opened. Summary carries the sync SAG identity and accessible current value. Free orbit rate and all other tabs retain their controls. See `packages/plugin-ui/src/delay3d/TimeSync.tsx:11`, `packages/plugin-ui/src/delay3d/styles.ts:22`, `packages/plugin-ui/test/delay3d.test.tsx:126`.

**Measured size — Done (ReactDOM server rendering and CSS estimate).** All four tabs rendered at descriptor maxima emit a **960 × 526 px** face and one fixed **208 px** panel, with four editing rows and zero tables. Vertical accounting: 16 padding + 38 header + 218 bezel + 14 gaps + 32 tab bar + 208 panel = **526 px**. Taps content: 8 padding + 36 time band + 2 gap + 14 column headers + 144 rows + 4 row gaps = **208 px**. Before: face 960 × 560, coordinator-measured window 960 × 633. After: face 960 × 526 (**34 px shorter**); applying that observed 73 px frame overhead predicts a **960 × 599** fitted window. The fitted-window figure is an estimate, not a new Chrome measurement. Temporary evidence: `/tmp/delay3d-refined-size.json`, `/tmp/delay3d-refined-face.html`. Chrome should verify the new fitted height/no overflow, dropdown opening/focus/keyboard/Escape in attached and detached windows, visible ports/cable counts and applied values, listener drags and one undo step, and SAG reveal for each tab. No browser or server was started; no live testing window is announced by this worker.

**Gates.** `npm run typecheck` passes. The nine face tests pass; broader requested focused gate **593/593 tests, 28/28 files**, including all 12 delay3d DSP tests, all plugin-ui tests and the preset checks. The DSP build passes with unchanged source/compile skipped, 43 parameters, zero latency and permitted imports. Its serialization-only descriptor rewrite was restored; built public descriptor bytes were also restored to match. `npm run build` passes (existing chunk/dynamic-import warnings), and sellable licence audit passes (38 modules, 158 production dependencies, no GPL/AGPL). Final graph gates ran once each in order: `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` **7/7 pass**, then `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` **12/12 pass**. Both regenerated graphs are byte-identical to the baseline, as this refinement changes presentation rather than parameter/layout declarations or LABS evidence. Final `git diff --check` passes; no test, build or server process remains running.

**Commits I would make.** No commit or push attempted in this follow-up; the sandbox's read-only Git metadata was already established in the previous step. One finished-step commit:

```text
delay3d: remove duplicate tap readouts and simplify rows and time selection

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

---

# Compact 3D Delay face — follow-up, 2026-10-12

The compact face is implemented in `cs-fx-delay3d`, branch `codex/fx-delay3d`. The original DSP delivery below is historical; its four shared expectation failures are resolved on this clone's current baseline. This follow-up's broader focused gate passes **591/591 tests, 28/28 files**. No DSP, parameter, preset, descriptor or CPU changes remain in the diff.

1. **Compact listener and tap strip — Done.** Before: a full-width listener (330 px maximum drawing height), a full-width beat ruler, and all four plates visible in a wrapping deck with no height cap. After: fixed **960 × 560 px**, a **216 × 172 px** top-down listener beside four compact read-only tap rows (effective time on the beat grid, level, azimuth including DSP orbit, distance), and a **30 px** ruler. Taps contains four **40 px** editing rows instead of a large wrapping bank. All four polar handles stay draggable with **24 px diameter** targets fully inside the SVG at every angle/distance. Geometry and time models remain DOM-free. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:19`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:61`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:83`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:108`, `packages/plugin-ui/src/delay3d/model.ts:4`.

2. **Four tabs — Done.** Kit Tabs: Taps, Loop (route, feedback, LP/HP, drive, tone, diffusion), Space (orbit sync, spread, depth/rate, width, headphones/speakers and its one-line caption), Output (duck/release, mix/return, external-key or self-duck note). One fixed **258 px** panel well in every tab; remembered choice, keyboard navigation, cable marks, hidden-panel port discovery and SAG parameter reveal. The face carries scoped styles in its own `styles.ts`/style element so hosts and detached faces require no shared stylesheet/export changes. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:55`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:76`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:123`, `packages/plugin-ui/src/delay3d/styles.ts:3`, `packages/plugin-ui/src/layouts/delay3d.ts:8`.

3. **Controls and contracts — Done.** All **36 writable** parameters remain placed in their owning tabs with kit SAG identities and ports; seven host/key/orbit parameters stay hidden. No new controls or parameter IDs. Paired angle/distance drags retain begin/set/commit, capture/cancel/unmount handling and one undo step; Escape cancellation uses the element's window. Saved/gesture rings are separated from applied position/orbit so modulation cannot move the drag target or overwrite saved values. Time in ms and free orbit rate dim while their sync is selected. Seven face tests cover complete parameter/port placement, actual DSP/key/mode readback, all polar quadrants/time, grouped undo/cancel, each selected/hidden tab and cable marks, fixed size/target bounds, saved-versus-applied geometry. See `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:22`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:35`, `packages/plugin-ui/src/delay3d/Delay3dFace.tsx:95`, `packages/plugin-ui/test/delay3d.test.tsx:13`, `packages/plugin-ui/test/delay3d.test.tsx:51`, `packages/plugin-ui/test/delay3d.test.tsx:88`.

4. **Size report — Done (SSR and CSS estimate); Chrome verification — Blocked for worker.** `react-dom/server` rendered all four selected tabs with all applied values at descriptor maxima. Each emitted a **960 × 560 px** root, four editing rows, and the same 258 px panel height. CSS vertical accounting: 24 px outer padding + 38 header + 188 bezel + 20 gaps + 32 tab bar + 258 well = **560 px**. The densest Taps content estimates **256 px inside 258 px**: 16 padding + 70 time controls + 4 gap + 160 tap rows + 6 row gaps. No panel uses a scrolling well or clipping to hide excess controls. Static maxima preview: `/tmp/delay3d-compact-face.html` (temporary, not committed). These are server-rendered dimensions and a layout estimate, **not measured Chrome scrollHeight/clientHeight**. Can the coordinator check the fitted window, fonts/labels/applied values and cable badges at all face scales, detached polar drags, keyboard/cancel/one undo, each tab's SAG reveal, live orbit and key/mode captions in Chrome? The brief forbids worker browsers. No server was started; the built clone is ready for the coordinator's checks, but this is **not a safe live-DAW testing announcement**.

**Gates.** `npm run typecheck` passes. `npm -w packages/synth-dsp run build -- delay3d` passes: source unchanged, compile skipped, 43 parameters, zero latency, permitted imports. Its serialization-only descriptor rewrite was restored to the original bytes; no other descriptor changed. `npx vitest run packages/synth-dsp/test/delay3d* packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`: **591 passed, 28 files** (includes 12 delay3d DSP tests and 7 face tests). `npm run build` passes, with existing large-chunk/ineffective-dynamic-import warnings. `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` passes: **38 modules, 158 production dependencies, no GPL/AGPL**. LABS §103 records this follow-up. At the end, each run once in order: `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` **7/7 pass**, then `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` **12/12 pass**. Both generated graphs are included; they update the Taps/azimuth wording and LABS evidence. Final `git diff --check` passes. No test, build or server process remains running.

**Commit — Blocked by read-only Git metadata.** `git add` failed with `Unable to create .../.git/index.lock: Read-only file system`. No retry, bypass, commit or push was made. Can the coordinator make the finished-step commit below and update its HANDOFF after merging? HANDOFF is outside this lane's allowed files. Suggested commit:

```text
delay3d: compact listener and tap strip into a fixed 960x560 tabbed face

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

---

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
