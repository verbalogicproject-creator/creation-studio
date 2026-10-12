# Task: INV-036, the kick and bass fit indicator (the kick's tail against the first bass note). Sonnet, clone `../cs-kbfit`

You are an implementation worker on Creation Studio, a private psytrance DAW where the bass rolls in 1/16 notes between kicks. Read `docs/reviews/docs-inventory.md` INV-036 and its sources (INS E4, LABS §21 and §28: the Psy Bass envelope is one 1/16 long so no note runs into the kick), the offline fixture in `packages/synth-dsp/auditions/`, the analysis feed (`packages/synth/src/engine/spectrum.ts`) and the meters (`apps/web/src/pages/Synth/meters.ts`).
- **Where:** only `../cs-kbfit` (branch `claude/kbfit`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **The measurement (pure, offline and live):** for a kick track and a bass track, the kick's tail (its envelope's time to fall 30 dB below its peak) against the start of the first bass note after it, and the overlap energy in the 30 to 120 Hz band (how much of the bass's first note sits under the kick's tail). The verdict: clean (no overlap), tight (overlap under 3 dB below the kick), or muddy, with the numbers. From an offline render of one bar for the song's kick and bass (deterministic), and refreshed live from the analysis feed while playing if the feed carries per-channel bands (if not, offline only, and say so).
2. **Where it shows:** a small fit lamp with its verdict on the bass track's strip or header and in the Psy Bass face's glass corner if the face has a readout slot (plugin-ui is off limits: if it needs a slot, request it in the report); hover or focus explains it in words ("the kick's tail lasts 120 ms; the first bass note starts at 109 ms; 4 dB of overlap below 120 Hz") and suggests the usual fixes as text only (shorter kick decay, a later bass start, a sidechain on the bass).
3. **Tests:** generated signals with known tails and starts give the right verdicts; the measurement is deterministic; the lamp's states render.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/host/**`, `packages/plugin-ui/**`, `apps/web/src/pages/Synth/parts/PlaylistView.tsx`; measured numbers never pinned in tests; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/pages/Synth apps/web/src/desk packages/analysis`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–3: Done, Blocked or Cancelled; any request; Chrome checks for the coordinator; the commits; `path:line` cites.
