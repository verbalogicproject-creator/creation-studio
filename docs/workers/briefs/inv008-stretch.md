# Task: INV-008, pitch-keeping time-stretch for audio blocks (Signalsmith Stretch, MIT). Sonnet, clone `../cs-stretch`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-008 (audio blocks stretch by rate only, "tape"), LABS §39, the audio player and how audio blocks are scheduled (grep `packages/synth/src` for the audio player and `rate`), the offline render path, and the package's README in `node_modules/signalsmith-stretch/` (the coordinator installed `signalsmith-stretch` 1.3.2, MIT, in this clone's `packages/synth`; the network is closed to you, so use it as installed).
- **Where:** only `../cs-stretch` (branch `claude/stretch`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **A per-block mode:** an audio block plays as `tape` (today: speed and pitch together) or `stretch` (tempo-following, pitch kept), plus a pitch shift in semitones for `stretch`. **If the block has no field for this,** do not change `packages/synth/src/schema/**`: write the exact field in the report as a coordinator request and implement against an adapter with fixture tests.
2. **Offline first:** stretched rendering in the offline render and export (deterministic; the same input gives the same output), through the library's WASM in Node.
3. **Live:** the engine plays stretched blocks; the stretching runs where it does not block the audio thread (render ahead in the Worker), with the latency it adds compensated; CPU measured for one and four stretched blocks (report in the P3.6 readout's terms).
4. **The page:** the block's context menu offers Tape or Stretch and a pitch field; a stretched block shows a small mark.
5. **Tests:** a 1 kHz sine stretched to 0.8x and 1.25x keeps its pitch within 5 cents and its length follows the tempo; tape mode is unchanged (bit-identical to today); determinism.
6. **Licence:** record the library (MIT, its notice) in the licence audit's inventory.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (requests in the report); never `packages/synth-dsp/**`, `packages/plugin-ui/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test apps/web/src/pages/Synth` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`; the licence audit. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–6: Done, Blocked or Cancelled; any schema request; CPU; the commits; `path:line` cites.
