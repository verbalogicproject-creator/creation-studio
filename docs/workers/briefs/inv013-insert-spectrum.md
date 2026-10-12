# Task: INV-013, a per-insert audio tap and spectrum (Pro EQ shows its own input and output, not only the master). Sol `high`, clone `../cs-tap`

You are an engine worker on Creation Studio, a private psytrance DAW (a render-ahead engine in a Worker, an analysis feed for the master: `packages/synth/src/engine/spectrum.ts`, the kit's `useAnalysisFeed` and `paintSpectrum` in `packages/plugin-ui/src/kit/feed.ts`). Read `docs/reviews/docs-inventory.md` INV-013 (Pro EQ's spectrum is the master output only; a render-Worker ring plus an FFT is the suggested shape), the analysis feed's current path end to end, the Pro EQ face's spectrum (`packages/plugin-ui/src/proeq/`), and the kick and bass fit lamp's per-strip spectrum reader (`watchChannelSpectrum` in `apps/web/src/pages/Synth/audio.ts`), which may already carry part of this.
- **Where:** only `../cs-tap` (branch `codex/tap`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Taps on demand:** a face asks for a tap on a node's input and output (`ParamBridge.feed?.tap(address, "pre" | "post")` or the existing feed's shape; one contract for every face); the engine copies those two signals into a shared ring only while a tap is open (zero cost otherwise), at most 4 taps at once, released when the face closes.
2. **FFT off the audio path:** the spectrum is computed from the ring outside the render thread (the page or a small worker), at the feed's existing frame rate, with the same smoothing as the master feed.
3. **Pro EQ draws both:** its input spectrum (dim) and output spectrum (bright) behind the curve, and falls back to the master feed when taps are unavailable. Pro Filter gets the same if its face has a spectrum.
4. **Cost:** the render thread's added cost with two taps open, in the P3.6 CPU readout's terms (render time against audio time), reported; zero with none open.
5. **Tests:** the ring's copy (exact samples for a known signal), open and close lifecycle (no leak), the 4-tap cap, the face falls back when the bridge has no taps; rebuild the bundles.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/engine/compile.ts` or `modulators.ts` (another lane), `packages/synth-dsp/**`; keep the host changes small and say exactly what you touched (a freeze lane may touch playback); no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test packages/plugin-ui apps/web/src/pages/Synth` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; the measured cost; Chrome checks for the coordinator; the commits; `path:line` cites.
