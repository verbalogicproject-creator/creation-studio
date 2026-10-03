# Pro EQ research and implementation decisions

The owner requested an independent plugin-style build, a local MP3 audition player, and no changes to DAW code. The implemented scope uses eight stable slots, a graph plus selected-band inspector, touch width gestures, per-band M/S, pre/post spectrum, local presets, A/B, momentary listen, one-shot level matching, and float WAV loop export. Native VST3, dynamic EQ, linear phase, and DAW installation are deferred.

## Primary sources

- [Signalsmith DSP](https://github.com/Signalsmith-Audio/dsp), especially [filters.h](https://github.com/Signalsmith-Audio/dsp/blob/main/filters.h): MIT matched filter equations. These are adapted into a generated JavaScript/Faust equation source. Full attribution is retained. Shelves and notch use one-sided bandwidth correction; do not describe every shape as a perfectly decramped analogue equivalent.
- [Vicanek: matched second-order digital filters](https://www.vicanek.de/articles/BiquadFits.pdf) and [shelving filter fits](https://www.vicanek.de/articles/ShelvingFits.pdf): mathematical context for matched designs near Nyquist. Research references; no third-party implementation copied from these papers.
- [Faust compiler](https://github.com/grame-cncm/faust) and [Faust libraries](https://github.com/grame-cncm/faustlibraries): pinned development compiler, library compiled-code exception, and experimental enable semantics. These primitives are not a substitute for measuring the generated WASM. The deployed runtime is original code.
- [Web Audio Module SDK](https://github.com/webaudiomodules/wam-community): host/plugin separation reference. No SDK runtime copied. The existing DAW Faust wrapper is LGPL-3.0-only and is excluded from this distribution.
- [MDN: decodeAudioData](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData), [AudioBufferSourceNode](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode), and [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet): decoded playback, sample-rate conversion, precise loops, and the separate audio thread.
- [FabFilter Pro-Q help](https://www.fabfilter.com/help/pro-q/): interaction reference for graph editing, spectrum, and audition workflow. No visual assets or proprietary DSP copied.
- [WaveSurfer](https://github.com/katspaugh/wavesurfer.js): MIT waveform-player reference. Custom Canvas peaks avoid a runtime dependency and keep the player compact.

GPL/AGPL EQ implementations were not copied. The project ships no production npm dependencies. The compiler and `tsx` are development dependencies.

## Model and measured evidence

**MODEL:** Filters use a topology-preserving state-variable implementation of the designed second-order transfer functions. Low-frequency designs blend into matched designs across 0.04–0.08 of sample rate to avoid float32 cancellation. Residual processing adds only the filter difference to the input, preserving neutral samples and untouched M/S domains exactly. Cut stages use Butterworth section Q scaled by the user's Q.

**MODEL:** Continuous coefficients smooth over 10 ms; enable, routing, and bypass over 20 ms. Two state banks crossfade discrete type/slope changes over 20 ms, coalescing requests arriving during a fade. This reduces steps; it is not a mathematical proof of stability under arbitrary audio-rate coefficient modulation. The controls are intended for UI/host automation, not an oscillator-rate filter instrument.

**MEASURED:** Tests compare impulse FFTs with the displayed response at 44.1, 48, and 96 kHz, six shapes and centres from 30 Hz to 20 kHz. Agreement is within 0.15 dB for tested points above −80 dB. Tests also cover cut slopes, exact neutrality, M/S isolation, block-size determinism, extreme transitions, and control-rate math-import counts. See the completion report for final runs.

**MEASURED:** The existing DAW loader accepts the isolated artifact. EngineCore and the standalone WASM host produce bit-identical non-neutral stereo PCM. This verifies DSP compatibility; it does not prove an installed DAW UI or multi-instance real-time headroom.

**MODEL:** Stereo spectrum uses mean channel power instead of summing channels, avoiding opposite-phase cancellation. A Worker performs Hann-windowed FFTs; the AudioWorklet only captures sample windows and meters. Visibility/freeze gates capture. Default delivery is about 30 snapshots per second; actual rendering cadence depends on the browser.

**MEASURED:** The proposed 2% phone-core DSP target must be assessed from `artifacts/benchmark.json`, never inferred from filter count or desktop performance. Final performance and unmet acceptance criteria are explicitly recorded in the completion report.

## Enhancements worth carrying forward

Measure and reduce coefficient/control overhead before adding more instances on the phone. Keep the spectrum transport independent so a DAW shared-memory tap can replace standalone messages. Add a mountable editor with host gesture callbacks when DAW integration is authorized. Preserve all eight slot identifiers for cables and presets. Native VST3 can wrap the same parameter contract later, but needs a native DSP/toolchain, host validation, and packaging; the browser build alone is not a VST binary.
