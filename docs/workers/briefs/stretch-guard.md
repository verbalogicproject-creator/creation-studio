# Task: the stretch guard (no silent pitch change). Sol `medium`, clone `../cs-stretch-guard`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-stretch-guard` (branch `codex/stretch-guard`). Codex cannot commit: leave the work uncommitted and list the commits
you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why (`improvements-gaps.md` G02, verified by the coordinator)
`takeStretcher()` (`packages/synth/src/engine/stretch.ts:129`) refuses past `STRETCH_POOL_MAX = 16` live stretchers, and `AudioPlayer.play()`
(`engine/audioplayer.ts:~88`) then plays the block as **tape**: its pitch follows the speed. Nothing tells the user. An export can therefore
differ in pitch from what the song asks, silently. The user approved this fix (2026-10-14).

## Read first
- CLAUDE.md, HANDOFF.md, `improvements-gaps.md` §G02.
- `engine/stretch.ts` (pool, `warmStretchers`), `engine/audioplayer.ts` (`play`, `startStretch`), `engine/core.ts` (where `AudioPlayer` is made, ~line 300).
- `host/render-ahead.ts` (the step loop, the floor policy, `stretchedPatterns` warm-up ~line 385) and `host/browser/transport-worker.ts` (the stats it publishes: underruns ~line 63), `host/browser/transport.ts`.
- `packages/synth/src/node/render.ts` and `node/jobs.ts`: the offline export path (a child process).
- LABS on stretch (search "Signalsmith", "INV-008").

## The task
1. **Offline never falls back for capacity.** The offline render (export, freeze, stems, CLI/MCP render) has no real-time pressure: give the engine an option (e.g. `EngineCore` / `AudioPlayer` `offline: true`, or a pool limit argument) so offline rendering creates as many stretchers as it needs. Find every offline construction site and pass it. Live stays capped at 16.
2. **If the library itself can't start** (`Stretcher.create` returns undefined) **offline, fail the render** with a clear error naming the block, rather than exporting tape-pitched audio. Live keeps playing as tape (better than silence) but reports it.
3. **Count and report live fallbacks.** The player counts tape fallbacks with their pattern/block ids and the reason (`capacity` or `unavailable`). The render-ahead host publishes the count and the latest few ids beside its existing stats; `transport.ts` exposes them. Add a getter on `apps/web/src/pages/Synth/session.ts` (the only seam windows use) and show a compact warning in `apps/web/src/desk/StatusBar.tsx` ("3 stretched clips play as tape: too many at once"), clearing when none are falling back. Keep the wording plain (the wording gate `apps/web/src/desk/wording.test.ts`).
4. **LABS section:** what changed, the offline rule, how the warning appears.

## Tests (`packages/synth/test/`)
- 20 overlapping stretched blocks offline: all 20 stretch (no tape voice; pitch preserved, checked structurally, never a measured level).
- Live engine with 20: exactly 4 fall back, reported with ids and reason `capacity`.
- An injected unavailable library: the offline render rejects with the block named; the live path reports `unavailable`.
- Existing stretch/audio tests unchanged.

## Rules
- **Files you own:** `engine/stretch.ts`, `engine/audioplayer.ts` (fallback accounting and the option only), the AudioPlayer construction lines in `engine/core.ts`, `node/render.ts` and other offline construction sites (the option only), `host/render-ahead.ts` and `host/browser/{transport-worker,transport}.ts` (the stats only), `session.ts` (one getter), `StatusBar.tsx` (one slot), tests, a LABS section, `docs/workers/reports/stretch-guard.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, the Wavetable files (another lane), `packages/synth/src/node/export.ts` (another lane).
- No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; `npx vitest run packages/synth/test/*stretch* packages/synth/test/audio* packages/synth/test/render* apps/web/src/desk test/boundaries.test.ts`; `npm run bundle -w @creation-studio/synth`; regenerate SAG then the surface graph, last (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`, `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`). Never the whole suite, never `flock`.

## Report
`docs/workers/reports/stretch-guard.md`: Done or Blocked per part, the commits, gate numbers.
