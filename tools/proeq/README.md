# Pro EQ

An independently built browser EQ and local audition player for Creation Studio, also integrated as the DAW's Pro EQ module. The standalone build stays separate; the DAW generator shares its equations. Native VST3 packaging is deferred.

Requires Node 22, npm 10+, and a browser supporting AudioWorklet and WebAssembly. Install and build from this directory:

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:5180>. Enable audio, load a local MP3/WAV, and press Play. Files stay local. On the phone, wrap builds and tests with `flock /root/projects/.heavy.lock`; run one heavy task at a time.

Eight stable band slots support bell, low/high shelves, low/high pass, and notch. Each has Stereo/Mid/Side processing. Frequency spans 10–22,000 Hz, limited internally to 0.49 of the sample rate. Gain spans ±24 dB, Q 0.1–18, and cuts support 6/12/18/24/36/48 dB per octave. Cut Q scales each Butterworth section; high Q can produce substantial resonance. Zero-gain bells/shelves and disabled bands preserve the original samples exactly.

Double-click or double-tap empty graph space to add a band. Drag a node for frequency/gain; use the wheel for Q. On touch, select a node, then spread two fingers to widen or pinch to narrow. Shift makes dragging finer. Numeric controls support precise values. Each gesture makes one undo step; Escape or pointer cancellation restores its starting state. Arrow keys adjust the selected graph node. Hold Listen to audition its frequency region.

A/B slots, copy, undo/redo, bypass, output trim, local presets, and JSON preset import/export are included. Match level measures five seconds of active audio, ignores silent input blocks, and applies one bounded RMS compensation to output trim. It does not continuously change gain. Changing settings or transport cancels a pending measurement.

The spectrum shows pre/post FFTs in Stereo, Mid, or Side at 4096 or 8192 points, with freeze. Stereo averages channel power, so opposite-phase material does not disappear. FFT computation runs in a separate Worker. Minimum-phase DSP has no added sample latency; browser/device playback still has latency.

Decoded songs have waveform seeking and precise loops. The decoded PCM budget is 256 MiB. Files estimated above that budget use browser streaming: no full waveform or WAV export, and loop timing is approximate. Export renders the selected passage to stereo 32-bit float WAV using the same WASM DSP and up to one second of preroll. There is no normalization or limiter. Float WAV can contain values above 0 dBFS; lower output trim when the clip indicator lights. Streaming formats and MP3 decoding depend on browser codecs.

## Separate plugin artifact

`dist/proeq/` contains the Faust WASM, metadata, 58-port descriptor, and original browser factory entry. `dist/src/` contains the original runtime and editor. Both WASM filenames use the same imported-memory ABI: the standalone host supplies a dedicated memory; the DAW engine can supply its shared memory. They are aliases, not two different DSP designs. No compiler or Faust JavaScript runtime is distributed.

```js
import { createEQ } from "/proeq/index.js";
const eq = await createEQ(audioContext);
source.connect(eq.audioNode);
eq.audioNode.connect(audioContext.destination);
eq.setState(preset);
```

The factory accepts optional state, meter, raw-analysis, and error callbacks. See `src/types.d.ts`. It exposes state, listen, analysis configuration, and destruction. The host owns routing. A future DAW adapter must read song state, preview parameters during a gesture, and commit one command envelope on release; `History` exposes begin/preview/commit/cancel callbacks for that boundary. Installing panels, patch-bay wiring, and engine spectrum taps is future DAW work. The standalone page is not yet a mountable DAW editor component or a complete WAM SDK implementation.

## Verification

```sh
npm test
npm run benchmark
npm run licence-audit
npm run compat
npm run audition
PROEQ_PLAYWRIGHT_PATH=/root/pw/node_modules/playwright-core/index.mjs node scripts/browser-test.mjs
```

`compat` is optional: it reads an adjacent Creation Studio checkout, or `PROEQ_DAW_PATH`, and compares DAW EngineCore output with standalone PCM. It neither installs artifacts nor edits songs. Browser testing needs a running server, Playwright/Chromium, and ffmpeg; generated fixtures and screenshots live in ignored `artifacts/`. Benchmark results are measurements, not test thresholds. Build caching includes the DSP source hash and pinned compiler settings.

`audition` also needs the adjacent DAW checkout. It renders 24 original two-second sweep/cut examples into `artifacts/auditions/` through EngineCore: all six shapes on pink noise and a synthetic mix, plus every low/high-pass slope. The engine golden is kept in this project's `test/goldens.json`; update only deliberately with `UPDATE_GOLDENS=1 npm run compat` after reviewing the audio change.

See [research.md](research.md), [THIRD_PARTY.md](THIRD_PARTY.md), and [completion-report.md](completion-report.md) for evidence, attribution, performance, and limits. Public distribution licence remains the owner's decision.

## DAW verification

The integrated module uses the same equation source. Run the focused contracts with
`flock /root/projects/.heavy.lock npm test -- packages/synth/test/proeq.test.ts apps/web/src/pages/Synth/proeq/xy.test.ts`.
For the complete per-change gate, run `node tools/proeq/scripts/check-daw.mjs`
from the repository root. It runs DSP/DAW contracts, typecheck, build and audit
sequentially under separate locks, stops at the first failure and records a report.
Add `--full` at a delivery checkpoint. Do not wrap the harness in another flock.
Render a repeatable starter-song sweep with
`flock /root/projects/.heavy.lock node --import tsx tools/proeq/scripts/daw-audition.ts`.
Its WAV and song JSON go to ignored `tools/proeq/artifacts/daw-audition/`.

For the live check, finish builds/tests and stop other studio servers first. Start
`STUDIO_DATA=/tmp/proeq-browser-fresh STUDIO_DAILY_USD=0 STUDIO_DEV_BRIDGE=1 npm start`,
then run `PROEQ_DISPOSABLE=1 node tools/proeq/scripts/check-daw-browser.mjs`.
It uses Playwright from `/root/pw` (override `PROEQ_PLAYWRIGHT_PACKAGE` to another
installed package.json), checks 412 px gestures/undo/wiring/XY audio and three EQs,
and writes ignored screenshots/results. Use a fresh disposable data directory:
the check intentionally edits its starter song. Run Chrome only when workers are idle.
