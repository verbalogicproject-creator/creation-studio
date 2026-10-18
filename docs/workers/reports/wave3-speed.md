# Wave 3 lane S: GUI lag

## Status

| Cause | Status | Result |
| --- | --- | --- |
| Output guard writes the audio store 30 times a second | Done | The audible output worklet now emits a guard message only when its meter-rate reduction crosses on or off. The web store holds `guardActive` and rejects duplicate edges; `GuardLight` alone selects that boolean. Export guard measurement and reporting were not changed. |
| `session.ts` allocates a view on every read | Done | `read()` caches the `SessionView` and returns the same object until one of its exposed audio, song, save, or notice inputs changes. |
| Ears rebuilds two worklets for every selected-track change | Done | Track selection waits 150 ms, then replaces the old tap lease before claiming the new one and sends the new ring to the existing tap-player worklet. The analysis worklet stays connected. A pending lease is now owned by `stopEars()` while initial worklets load. |
| Drum grid filters notes twice in every cell | Done | Each visible row builds one step-to-notes map per grid render. Cell drawing reads that map and uses one `Set` for selected note ids. |

## Validation

- `npx vitest run apps/web/src/pages/Synth/speed.test.ts apps/web/src/pages/Synth/session.test.ts apps/web/src/pages/Synth/drollview.test.tsx apps/web/src/desk/ears/ears-track.test.ts --maxWorkers=2` — 4 files, 35 tests passed.
- `npx vitest run packages/synth/test/transport-output.test.ts packages/synth/test/output-limiter.test.ts apps/web/src/desk/ears/controller.test.ts apps/web/src/desk/ears/ears.test.tsx apps/web/src/desk/selection-listeners.test.tsx --maxWorkers=2` — 5 files, 14 tests passed.
- `npx vitest run apps/web/src/pages/Synth/droll.test.ts apps/web/src/pages/Synth/roll-mute.test.ts apps/web/src/pages/Synth/mixer.test.tsx --maxWorkers=2` — 3 files, 61 tests passed.
- `npm run typecheck`, `npm run -w packages/synth bundle`, and `npm run build` passed.
- `npx vitest run apps/web/src/desk/wording.test.ts test/boundaries.test.ts --maxWorkers=2` — 2 files, 11 tests passed.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts --maxWorkers=2` — 7 tests passed.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts --maxWorkers=2` — 12 tests passed.

The new focused checks prove that a guard edge stream writes the store twice for one on/off transition, `read()` is referentially stable for unchanged inputs, Ears changes lease without allocating worklet nodes or holding two leases, and a grid row filters once for a full render.

## Browser frame budget

Unverified in this worker clone: the coordinator must run the Browser checks song while playing with the mixer, playlist, and an instrument open. The baseline is 28 fps and about 40 React commits/s (60 fps idle); the Wave 3 merge target is near 60 fps. No audible engine or limiter math changed, so there is no new offline render to review.

## Proposed commits

1. `DAW Wave 3: edge-trigger the output guard and cache session views`

   `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`

2. `DAW Wave 3: retain Ears worklets across track changes`

   `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`

3. `DAW Wave 3: index DrumRoll notes per row`

   `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`

## Insight

A tap lease acquired before worklet loading needs explicit pending ownership. A generation check eventually released the old lease, but could leave one of four tap slots occupied until the async load returned; `stopEars()` now releases that pending lease immediately.
