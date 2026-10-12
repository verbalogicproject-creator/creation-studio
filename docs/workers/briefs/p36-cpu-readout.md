# Task: P3.6, the transport's CPU readout from real telemetry (render time against audio time, buffer depth, underruns), apart from the descriptor budget. Sol `medium`, clone `../cs-cpu`

You are an implementation worker on Creation Studio, a private psytrance DAW (a render-ahead engine in a Worker feeding a ring buffer that a player AudioWorklet reads). Read `docs/reviews/implementation-plan-2026-10-11.md` P3.6 (A#13, INV-020 in `docs/reviews/docs-inventory.md`), `packages/synth/src/host/` (`render-ahead.ts`, `browser/transport.ts`, `transport-player.ts`, the ring and meters), and how the transport bar shows "CPU —" today (`apps/web/src/pages/Synth/parts/TransportBar.tsx` and the desk's status bar).
- **Where:** only `../cs-cpu` (branch `codex/cpu`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Telemetry in the Worker:** for each rendered chunk, the wall time it took against the audio time it covers (load = render time ÷ audio time), smoothed (a short and a long window), its peak over the last 10 s, the ring's fill in milliseconds, and underruns (already counted). Posted at most 4 times a second; no per-sample work; nothing allocated per chunk.
2. **`transport.stats().cpu`:** `{ load, loadPeak, ringMs, underruns }`, with the descriptor budget (the sum of the song's modules' phone-unit `cpu`) reported separately as `budget`, never mixed in.
3. **The readout:** the transport bar's CPU meter and the desk's status bar show the real load (a bar plus a number, the peak as a tick), turning to the fault colour above 80 % and on a fresh underrun; a hover or focus shows load, peak, ring depth, underruns and the separate budget in plain words. Desk tokens only; no middle dots.
4. **The director:** an underrun is already a journey; add the load and ring depth at that moment to its detail.
5. **Tests:** the telemetry maths on fixed timings (a fake clock), the posting rate limit, `stats().cpu`'s shape, the readout's states (normal, high, underrun), and that the budget stays separate. Rebuild the runtime bundles (`npm run bundle -w packages/synth`).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/**`, `packages/plugin-ui/**`, `apps/web/src/desk/{copilot,glassbox,findings,ears}/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test apps/web/src/pages/Synth apps/web/src/desk apps/web/src/debug` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; the measured overhead of the telemetry; Chrome checks for the coordinator; the commits; `path:line` cites.
