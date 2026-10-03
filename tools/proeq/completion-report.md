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
