# Task: DK5, the History window: the master's spectrum over time in 3D (Surface, Ridges, Flat). Sonnet, clone `../cs-history`

You are a Sonnet implementation worker on Creation Studio.
- **Where:** work only in `../cs-history` (branch `claude/history`).
- **Commits:** commit after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"). Never push.
- **Gaps:** never stop for one gap.

## Read only this

- `docs/design/workspace-spec.md` §4 (the 3D view: Surface, Ridges and Flat; the light from the top left; drag to turn and tilt; never rotates on its own; Flat under reduced motion or without WebGL; under 2 ms of main-thread time per frame; the FFT stays off the main thread).
- **The analysis feed (T22):** `packages/synth/src/host/browser/transport.ts` `spectrum(key)` returns `{ read(): Float32Array | undefined, stop() }`: 128 log bands from 20 Hz to 20 kHz in dB, computed in the render Worker. Use the master's key (`transport.keys.master`). The page reaches it through `apps/web/src/pages/Synth/audio.ts` `watchSpectrum(key)`; find how the master key is known there, or add a small `watchMasterSpectrum()` beside it.
- **Patterns to reuse:** `packages/plugin-ui/src/kit/feed.ts` (`useAnalysisFeed`, `paintSpectrum`), and the desk's window bodies (`apps/web/src/desk/bodies.ts` `registerBody`, `windows/creative.tsx` for a small example, `registry.ts` with type `history`).
- **Dependencies:** `three` and `@react-three/fiber` are already in `apps/web/package.json`. No new dependency.

## The task

1. **The History window** (`apps/web/src/desk/history/**`, registered in a new `apps/web/src/desk/windows/history.tsx`, with registry `history` set to "built"):
   - **The data:** a ring of the last N spectra (N = 256 rows, about 20 s at the feed's rate), sampled from the feed on one `requestAnimationFrame` loop. Stop it while the window is minimised and while the audio is off: say "Start the audio to see the history".
   - **Surface:** a `@react-three/fiber` mesh: x is frequency (log), z is time (newest at the front), y is level. Monochrome in the workspace tokens, lit from the top left. Drag to turn and tilt, the wheel to zoom, a double-click resets the view. No auto-rotation. The geometry is updated in place: a single `BufferGeometry` whose position attribute is rewritten as the ring advances, never re-created per frame.
   - **Ridges:** stacked line plots, newest at the front, older ones fading.
   - **Flat:** a 2D spectrogram on a canvas.
   - **Segments switch the three modes.** Flat is forced under `prefers-reduced-motion` or without WebGL (detect it), and says why.
   - **Hover readout:** frequency (Hz, note name), level, seconds ago.
   - **Pause** freezes the view while the audio keeps playing.
2. **Budget:** measure the main-thread time per frame in Surface mode (`performance.now()` around the update), with an on-screen Dev readout only behind `?dev=1`. Target under 2 ms at 256 × 128. Report the number from a headless run if you can get one; otherwise the coordinator measures it in Chrome.
3. **Tests** (no DOM: pure parts):
   - the ring buffer (push, wrap, ordered read);
   - the geometry update writing exactly the changed rows;
   - the mode choice under reduced motion and without WebGL;
   - the hover maths (x to Hz to note);
   - the window rendering a placeholder through `react-dom/server` without WebGL;
   - `bodies.test.ts` green.

## Files you own

`apps/web/src/desk/history/**`, `apps/web/src/desk/windows/history.tsx`, `windows/index.ts` (one import line), the `history` entry's status in `registry.ts`, `apps/web/src/pages/Synth/audio.ts` (only a `watchMasterSpectrum` helper if needed), and tests.

## Gates

- `npx tsc -p apps/web --noEmit`, `npm run typecheck`, `npx vitest run apps/web/src/desk`, and `npm run build`.
- Never the whole suite, never `flock`, no browser (list the Chrome checks).
- Follow `docs/workers/rules.txt`.

## Report

- Parts 1–3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The frame-time number or the plan to measure it.
- The Chrome checks.
