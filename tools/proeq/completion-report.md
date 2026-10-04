# Pro EQ completion report

Date: 2026-10-03. Implementation delivered as an isolated browser EQ and audition player in `tools/proeq/`. **The standalone build is working and tested; the proposed phone CPU budget is not met.** This is not a native VST3 binary, and no DAW installation or source integration was performed.

## Delivered

- Eight stable bands: bell, low/high shelf, low/high pass, notch; ±24 dB gain, Q 0.1–18, 10–22 kHz frequency with sample-rate clamp, and 6/12/18/24/36/48 dB/oct cuts.
- Stereo/Mid/Side processing per band; exact neutral processing; minimum-phase filters with zero added DSP sample latency. Continuous settings smooth over 10 ms, with 20 ms enable/routing/bypass smoothing and discrete type/slope crossfades.
- Responsive graph and selected-band inspector; drag, double-click/double-tap add, wheel Q, touch pinch/spread Q, fine Shift adjustments, numeric entry, keyboard adjustments, and one undo step per gesture.
- A/B and copy, undo/redo, bypass, output trim, momentary band listen, bounded five-second RMS level matching, local presets, and JSON import/export.
- Pre/post Hann-windowed FFT spectrum, Stereo/Mid/Side domains, 4096/8192 resolution, freeze, and Worker FFT processing. Opposite-phase stereo survives power averaging.
- Collapsible local MP3/WAV player, waveform seeking, decoded precise loops, deterministic test signals, and stereo 32-bit float WAV passage export using the same DSP. A 256 MiB PCM budget selects streaming fallback for estimated large files.
- Original browser plugin factory, declarations, 58-port descriptor, imported-memory WASM artifact, separate build/start scripts, lockfile, research, and retained attribution. Compiler/runtime wrappers are not shipped.

## Validation

| Check | Result |
|---|---|
| Isolated build | Passed; WASM 357,395 bytes, 58 parameters |
| Audio/model tests | 13/13 passed |
| Response accuracy | Impulse FFT agrees with the displayed model within 0.15 dB at tested points above −80 dB; 44.1/48/96 kHz, all six shapes, centres through 20 kHz |
| Neutral and M/S | Bit-exact neutral; Mid-only preserves Side, Side-only preserves mono |
| Automation | Identical output across 64/100/128/512/1000-frame chunks; extreme transitions finite; discrete edit boundaries pass the no-step test |
| Math imports | Call counts independent of audio block length: control-rate, not per sample |
| Desktop and mobile browser | MP3 playback, graph/undo, A/B, presets, loop export, level match, pinch width, no horizontal overflow or page errors |
| Browser artifact API | Independent factory processes audio and isolates state from caller mutation |
| WAV export | One-second stereo IEEE float WAV, 48 kHz, correct header and length |
| DAW compatibility | Existing loader and EngineCore accept the isolated artifact; non-neutral output is bit-identical to standalone PCM |
| Engine checkpoint | `proeq-v1` golden deliberately established with `UPDATE_GOLDENS=1` as the first isolated matched-EQ baseline |
| EQ attribution audit | Passed: retained Signalsmith MIT notice, pinned Faust compiled-code exception, original runtime |
| Repository sellable audit | Passed: no GPL/AGPL in the included profile; this separate EQ additionally has its own audit |

The user independently tested sound and reported being impressed. That is listening feedback, not a substitute for the measurements above. Browser screenshots, exported WAV, synthetic MP3 fixture, benchmark JSON, and engine-rendered audition files are under ignored `artifacts/`.

24 original two-second audition WAVs were rendered successfully through EngineCore: all six shapes swept on pink noise and a synthetic mix, and every low/high-pass slope. Their manifest is `artifacts/auditions/manifest.json`. They stay in the workspace; no external device folder was modified and no user's song was used or copied.

## Performance and qualification limits

Measured on this ARM64 Termux/proot environment, CPU reported as Cortex-A55, at 48 kHz / 128 frames. Five warmed three-second runs; reported values are medians of compute wall time divided by rendered audio duration. These are direct standalone WASM-host measurements, not the DAW's full-song cost measurement.

| Configuration | One-core DSP time |
|---|---:|
| Neutral/default | 29.46% |
| Eight active bells | 26.92% |
| Eight active 48 dB/oct cuts | 26.83% |

A 4096-point stereo FFT measured 2.46 ms per analysis; pre and post require two analyses. Worklet messaging, UI drawing, decoding, and the rest of the DAW are not included in the DSP percentages. First-run outliers and neutral-versus-active differences show JIT/device variability; do not interpret small differences as improvements. Results live in `artifacts/benchmark.json` and descriptor CPU metadata; tests do not pin CPU values.

**The approximately 2% phone-core target is unmet.** The compute-gating experiment and explicit enable-semantics compiler option did not deliver the required improvement in this WASM build. Profile generated processing/control work before adding more features. Three EQ instances alongside a starter DAW song without dropouts have not been qualified. PC performance and native-host compatibility have not been measured. The product is ready for standalone audition and further engineering, not signed off against every original production acceptance criterion.

## Deliberate boundaries and remaining work

DAW source, schemas, song commands, and existing assets were not changed. Future authorization is needed to install a DAW editor, register layouts/FX menus, adapt song command envelopes, expose wiring targets, and add engine spectrum taps. The browser factory is an original AudioWorklet interface, not a full WAM SDK lifecycle implementation. Both WASM filenames currently contain the same imported-memory module; the standalone supplies dedicated memory and the DAW supplies shared memory.

The full standalone editor is a page, not yet an embeddable editor factory. Native VST3 packaging, dynamic bands, linear phase, oversampling modes, factory Sounds, and comprehensive screen-reader interaction are future work. Shelf/notch correction is not a claim of perfect analogue decramping. Arbitrary audio-rate parameter modulation is not stability-qualified.

Large-file streaming has approximate loops and no waveform/export. PCM estimation occurs before decoding, but a malformed file or codec can allocate unexpectedly before the decoded-size check. Export uses static EQ settings and up to one second of preroll; it does not reproduce a live automation take or guarantee steady state for every possible low-frequency resonant filter. Browser/device playback adds latency even though the DSP adds no sample delay. No limiter or normalization is added; extreme boosts/resonance can exceed 0 dBFS.

Public licensing of original code remains the owner's decision (`LicenseRef-Creation-Studio-Original`); this project was not assigned MIT merely because its adapted equations are MIT. No push or publishing was performed.

## Run and review

From the repository root:

```sh
flock /root/projects/.heavy.lock npm run build --prefix tools/proeq
npm start --prefix tools/proeq
```

Open <http://127.0.0.1:5180>. See [README.md](README.md) for independent installation, controls, plugin use, and validation commands; [research.md](research.md) for primary sources; [THIRD_PARTY.md](THIRD_PARTY.md) for attribution. `npm run audition --prefix tools/proeq` creates original pink-noise and synthetic-mix sweeps plus all cut slopes through the existing DAW engine without installing anything.

## Stage 1 refinement attempt (2026-10-03)

**CPU gate failed; Stage 2 has not started.** One bank replaces two, with a linear 10 ms fade to neutral before a discrete switch and 10 ms fade back. Bands 1 and 8 retain four stages and slopes through 48 dB/oct; bands 2–7 have one stage and 6/12 dB cuts. The shared `maxSlope` policy drives the descriptor, preset normalization, parameter serialization, response plan and UI. Legacy steep middle-band cuts clamp to 12 dB/oct; they will sound different. No filter equations changed.

The custom dual-bank fade/hold machinery is removed. A single token/weight transition per band remains, with `ba.sAndH` coefficient latches to keep the old coefficients during fade-out. Five independent coefficient smoothers per section remain: **the proposed further smoothing reduction is not achieved or qualified**. The five-coefficient matched design must preserve moving high-frequency residual weights as well as g/r. The reviewed helper is in pinned Faust basics.lib under the retained compiled-code exception. Source topology now has 28 M/S SVFs instead of 128, and 70 shared coefficient smoother expressions instead of 640 duplicated expressions (compiler sharing is distinct from source counts).

First post-change benchmark: neutral 5.62%, eight bells 5.41%, eight cuts 5.24%. Final full-gate benchmark: neutral **5.12%**, eight bells **5.15%**, eight cuts **5.29%**; 48 kHz / 128 frames, five warmed three-second runs, medians. Baseline eight bells was 26.92%. Both post-change runs miss the strict under-5% gate; device variation is not grounds to round this into a pass. Eight cuts now means steep cuts only in end slots. The standalone descriptor has these standalone measurements, not DAW `measure.ts` metadata. The DAW method remains deferred until Stage 2 step 1 per the brief; no DAW artifact was registered or descriptor modified.

All 13 previous tests plus the new slope-policy contract pass (14/14). Response tolerance, exact neutrality, M/S, chunk determinism, extreme transitions, discrete boundary no-step and control-rate imports pass. Existing EngineCore compatibility and the unchanged `proeq-v1` golden pass; no golden update. Standalone attribution and repository sellable licence audits pass. Repository typecheck/full suite/web build and updated browser checks were not run: this stage changes the isolated standalone only. Listening and three-instance headroom remain unqualified.

Run `npm run check-stage1 --prefix tools/proeq` for sequential build → tests → engine compatibility/golden → attribution audit → benchmark. Each heavy subprocess holds the phone lock separately; do not wrap the whole command in another flock. It stops at the first failing check, verifies source hashes for build/benchmark freshness, records ignored `artifacts/stage1-check.json`, and exits nonzero on the CPU gate. Audio fixtures are deterministic; wall-clock CPU measurements are statistical. It does not update goldens or integrate the DAW.

The updated 24 EngineCore auditions were rendered and copied to `/storage/emulated/0/Download/proeq-stage1-auditions/`. `synthetic-mix-bell-sweep.wav` was opened with `termux-open`; opening succeeded, but audible playback has not been confirmed. These are audition fixtures, not a three-instance DAW performance qualification.

## Stage 1 authorized follow-up: PASS (2026-10-03)

The coefficient smoother now freezes during fade-out and resumes at neutral; separate coefficient target latches are removed. Five independent coefficient smoothers remain because the matched response has independent residual weights, but duplicated state is gone. No filter equation changes. Faust helper inventory returns to `ma.SR`, `ma.PI`, `ba.selectn`; WASM is 88,070 bytes.

First candidate: bells 4.39%, cuts 4.44%. Complete `check-stage1`: neutral 4.37%, bells **4.40%**, cuts **4.43%**, all 14 tests, EngineCore compatibility, unchanged golden and attribution audit pass. The standalone gate now passes; the about-2% stretch does not. Stage 2's DAW measurement still must qualify the compiled DAW artifact. Listening to altered discrete transient trajectories and three-instance headroom remain unverified. Earlier failed-gate results above are retained as history.

## DAW integration delivered (2026-10-04)

Stages 2–4 are implemented and committed: registered module, complete 58-port layout, High-quality FX tab with channel/return/master ownership, insert add/remove/reorder/off/bypass, real Mid/Side response graph, stable slots, live gesture preview and one-release undo, numeric entry, touch fine/pinch Q, Track FX shortcut, wiring chips and one-envelope XY frequency/gain pad recipe. Pad initialization preserves the current band values and existing master/return reach caps. Existing cables are retained; the recipe asks users to edit them instead of silently adding duplicate drivers. No schema or engine handover change.

DAW measurement (`measure.ts`): **4.335% of a phone core per instance**, five alternating 20-second runs behind a held Psy Bass note minus baseline: 4.388/4.335/4.329/4.300/4.467. Zero added sample latency. Descriptor records the method. Approximately 2% stretch remains unmet.

Validation: typecheck/build/sellable audit pass; full Vitest **123 files / 2,323 passes / 25 existing skips**; standalone Node **14/14**. Generated response parity, host chunk/event/neutral contracts, atomic XY undo across all owners, real export Fourier-energy sweep/release, and type-under-cable continuity pass. No golden regeneration. The first full root run caught the old nav-count assumption and accidental Vitest discovery of Node tests; both were corrected and the full root suite rerun successfully.

Chrome 412 × 900 passes FX insertion, band drag/one-step undo, socket marking, pad/cables undo/redo, no overflow, and live XY sound. Three EQs on the starter song, 20 seconds with master spectrum visible plus XY editing, recorded **zero underruns** after graph settling. Earlier immediate-start attempt recorded **one underrun**; this is retained, not rounded into a pass. The successful run had all startup/observation counters zero and 384 ms buffered. A long or loaded session is not qualified by this short check.

Listening export: `Downloads/proeq-daw-sweep.wav`, 10.431 s, 24-bit 48 kHz, engine-rendered starter groove with a painted master low-pass sweep. Copied and opened on Android; listening confirmation remains the user's check. Original JSON and export sidecar are ignored artifacts. Repeatable scripts and disposable browser setup are in `README.md`; the new harness has been syntax checked and its constituent commands validated individually.

Explicit limits: spectrum is **final master output only**, not pre/post or per-insert. The host currently has no input tap. Graph handles show saved base values while cables drive audio; moving handles require the separately unfinished B21 page handover. Native VST3 and advanced EQ modes remain deferred.

Future tap plan, requiring separate approval: the render Worker copies only the visible insert's stereo input/output into bounded rings tagged with audible frame positions; the page selects the ring window aligned to heard audio and the existing spectrum Worker computes L/R or M/S power, throttled to 10 Hz. Stop copies/FFTs on editor close and measure CPU/memory before shipping. This would supply real pre/post and per-insert analysis; an analyser attached to the final output cannot substitute for it.
