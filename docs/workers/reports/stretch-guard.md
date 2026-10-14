# Stretch guard (G02), 2026-10-14

Branch: `codex/stretch-guard`. Work remains uncommitted; no push, browser, network or spending. The checkout was clean at the start.

| Part | Status | Result |
| --- | --- | --- |
| 1. Offline capacity | Done | `EngineCore`/`AudioPlayer` offline option; separate unlimited offline instances. Both production Node engine construction sites opt in: file renderer and fitting renderer. Export/freeze/stems use the file renderer; jobs fork their export worker. |
| 2. Unavailable library | Done | Offline throws with block/placement named. Actual file-renderer regression proves this path. Live keeps tape audio and reports `unavailable`. File renderer returns native voices in its finally block; engine version bumped to invalidate older render identities. |
| 3. Live reporting | Done | Checked-out live instances capped at 16; current substitutions recorded with placement/block ids and reason. Host enriches with pattern ids, count and latest five. Worker/transport publish stats, session adds one getter, status bar adds one warning slot and id tooltip. Finished voices and stopped playback clear the warning. Reconciliation retains requested placement identity. Replaced host engines return leases before warm-up. |
| 4. LABS | Done | Section 119 records policy, warning, tests and timing limits. HANDOFF was not edited because it is outside this worker's owned files. |

## Validation

Gate results are recorded below. Two ffprobe subprocess checks are blocked by sandbox EPERM; no blocked subprocess was retried. The remaining focused gate uses a negative test-name filter to skip only those two checks. No whole-suite run or flock.

- `npm run typecheck`: exit 0, including the added tests.
- `npm run build`: exit 0. Existing chunk-size and ineffective dynamic-import warnings.
- Requested focused Vitest gate, first run: 63 files, 524 passed / 7 failed (531 tests). Five failures were desk session mocks missing the new getter; fixed. Two were existing `render.test.ts` ffprobe calls denied with `spawnSync ffprobe EPERM`.
- Targeted correction run: 4 files / 66 tests passed, including five stretch-guard tests and warning markup checks.
- Remaining focused gate, same requested paths with `-t '^(?!.*(?:streams a WAV|writes 24-bit)).*$'`: exit 0, 63 files passed; 531 tests passed / 2 skipped (533 total). This avoids executing the denied ffprobe calls. Existing stretch/audio tests passed unchanged; wording and boundary gates passed.
- SAG regenerated first: `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`, exit 0, 1 file / 7 tests passed. Artifact unchanged.
- Surface graph regenerated last: `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`, exit 0, 1 file / 12 tests passed. Graph updated for LABS §119.
- `npm run bundle -w @creation-studio/synth`: exit 0; four committed runtime bundles regenerated.
- Sellable licence audit: npm/tsx launcher denied its IPC pipe (`listen EPERM`). One alternative, `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`, exit 0: nothing GPL/AGPL remains; existing LGPL faustwasm item reported.
- `git diff --check`: clean after graph regeneration.

No browser/Worker integration or listening check was performed. Build is available, but a server was not started; this worker does not claim safe live testing. Warning stats describe the render cursor and follow the existing telemetry/poll cadence rather than the exact audible frame. A failed direct file render can leave its partial WAV closed on disk; it throws and never returns success (render jobs handle failed output cleanup). LABS references to Signalsmith/INV-008: no prior dedicated LABS section found; §118 recorded the capacity fallback and the source comments/tests describe INV-008.

## Proposed commits (not made)

1. `Guard offline stretch pitch and report live tape substitutions Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — engine/host/Node/session/status changes, focused tests, regenerated runtime bundles.
2. `Document stretch guard and refresh surface evidence Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — LABS §119, this report, regenerated SAG/surface graph changes if any.
