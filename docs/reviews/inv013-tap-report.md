# INV-013: insert input/output spectra

Worker clone `cs-tap`, branch `codex/tap`, 2026-10-12. No browser, network, spending, server or push.

## Parts 1–5

| Part | Status | Evidence |
|---|---|---|
| 1. On-demand pre/post taps | Done | `ParamBridge.analysis.tap(side)` is bound to the face's address. Four signal leases total (two complete faces), unavailable leases return undefined, partial pairs are released. Engine hooks capture insert main input immediately before compute and output immediately after compute. Rings are allocated only on open and releases remove render callbacks. `packages/plugin-ui/src/bridge.ts:156`, `packages/synth/src/engine/core.ts:371`, `packages/synth/src/host/audio-tap.ts:55` |
| 2. FFT outside rendering | Done | Page-side `TapPool.read()` reads a complete, audible-clock-aligned 2048-frame window, caches per 1024-frame hop, then calls T22's exact FFT/calibration. T22 has **no temporal smoothing**; the new spectra match that. The existing master/channel T22 implementation stays in its Worker. `packages/synth/src/host/audio-tap.ts:41`, `packages/synth/src/host/audio-tap.ts:66`, `packages/synth/src/engine/spectrum.ts:79` |
| 3. Dual face spectra | Done | Pro EQ and Pro Filter use dim input and brighter output behind the curve. If the host lacks taps or cannot supply a complete pair, they request `analysis.watch("master")`; older adapters can keep supplying their legacy watch. Other faces retain their bound-node watch. Faces mounted before audio starts retry; destroyed taps are reacquired. `packages/plugin-ui/src/kit/feed.ts:10`, `packages/plugin-ui/src/kit/feed.ts:63`, `packages/plugin-ui/src/proeq/ProEqFace.tsx:85`, `packages/plugin-ui/src/profilter/ProFilterFace.tsx:49`, `apps/web/src/pages/Synth/pluginbridge.ts:627` |
| 4. Render cost | Done | Local measurement uses RenderAhead's actual P3.6 chunk timing; result below. No descriptor CPU was changed. `packages/synth/scripts/measure-insert-taps.ts:14` |
| 5. Tests and bundles | Done | Exact stereo ring samples, wrap, event splits, incomplete-prefix rejection, pre/post capture before scratch reuse, audio identity, four-lease cap, idempotent release, duplicate readers, arbitrary seek phase, bridge disposal and fallback. Rebuilt all four runtime bundles and the web app. `packages/synth/test/insert-tap.test.ts:12`, `packages/synth/test/insert-tap.test.ts:63`, `packages/synth/test/insert-tap.test.ts:99`, `packages/plugin-ui/test/insert-feed.test.ts:8`, `apps/web/src/pages/Synth/pluginbridge.test.ts:32` |

## Measured cost

Ryzen 7 5800XT, Node v22.23.3, 48 kHz, 512-frame chunks, one held Psy Bass through Pro EQ. Seven alternating paired 30-second renders after two warm-up renders; each trial excludes its first two audio seconds. Timing comes directly from `RenderTelemetry.record`: scheduling, DSP, output ring, tap copies and meters; no waiting/player/UI/FFT time.

- No taps: median **3.03483%** render/audio time.
- Two signal taps (one insert pre + post): median **3.07675%**.
- Median paired addition: **+0.04422 percentage points**.
- Pair deltas ranged from -0.02659 to +0.16752 points: these timings include local scheduler noise and are not Chrome or phone measurements.

With none open there are **zero tap rings, sample copies, FFTs or tap atomic writes**. Two optional callback guards remain per insert execution span (`packages/synth/src/engine/core.ts:769`); literal zero added wall-clock overhead versus the old engine has not been established. The existing T22 feed still has its existing cost when watched.

Reproduce: `node --import tsx packages/synth/scripts/measure-insert-taps.ts`.

## Host files touched (playback lane review)

- `packages/synth/src/host/audio-tap.ts` (new): stereo shared rings, atomic validity, page leases/FFT and cap.
- `packages/synth/src/host/render-ahead.ts`: tap slot messages, effect-key availability, callback fan-out, engine replacement/seek reset.
- `packages/synth/src/host/browser/transport-worker.ts`: one `tap` message variant and dispatch.
- `packages/synth/src/host/browser/transport.ts`: page pool at audible clock, open/close and destroy; idempotent T22 stop and closed-session reads to support fallback lifecycle.
- `packages/synth/src/host/index.ts`: export the helper. Existing `host/tap.ts` (tap tempo) is unchanged.
- `apps/web/src/pages/Synth/audio.ts`: six-line insert reader adapter; channel/master readers unchanged.
- `apps/web/src/pages/Synth/pluginbridge.ts`: bound-address taps, master fallback selection and owned-feed disposal.

Also touched engine `core.ts`/`spectrum.ts`, the plugin bridge/kit/two faces, focused tests, benchmark, the LABS-derived surface catalog, the four generated `_runtime/*.js` bundles, HANDOFF and LABS. No schema, commands, validation, compiler, modulators, Faust or descriptor changes. The legacy phone `parts/ProEqEditor.tsx` is outside this face task and is unchanged.

## Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npx tsc -p apps/web --noEmit` | Passed |
| Requested scoped Vitest command | Media checks blocked: 3 WAV probes in `packages/synth/test/core.test.ts:193`, 2 export probes in `packages/synth/test/render.test.ts:29` / `:37`, all `spawnSync ffprobe EPERM`. Last wide run: 188 files / 3063 tests, 3045 passed and 18 failed; 13 failures were the LABS catalog becoming stale during the documentation update and are resolved by the focused rerun below. No whole-repository suite was run. |
| Final tap/face/adapter/output tests | 7 files, 39 tests passed |
| Catalog / affected Copilot / bundle freshness rerun | 4 files, 40 tests passed; includes all 13 non-media failures from the last wide run |
| `npm run bundle -w packages/synth` | Passed; all four generated runtime files refreshed; final freshness tests passed |
| `npm run build` | Passed; existing large-chunk and redundant dynamic-import warnings |
| Sellable licence audit | Passed via `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` (the npm `tsx` entry's IPC socket is denied in this sandbox) |

The LABS append required a deliberate `UPDATE_SURFACE_GRAPH=1` refresh of `packages/synth/surface-graph.json`: only §93's terminal whitespace range/hash and the new §94 node changed. No SAG or schema changed. This artifact refresh cleared the affected catalog/Copilot tests. The wide command was not repeated a third time after that refresh; every reported non-media failure was rerun successfully.

## Chrome checks for the coordinator

Use the existing Browser checks song, start the coordinator's server after merging/building; this worker leaves no server running. Browser and listening checks are unverified here.

1. Open the Pro EQ face **before** starting audio, then play. Confirm dim input and bright output appear behind the curve and follow the audible playhead.
2. Make a large high-cut or bell cut: input remains broad, output follows the cut. Put another effect downstream: it must not change either of this EQ's spectra. Repeat on a return and master insert, and with Pro Filter.
3. Open two spectrum faces (four signal taps), then a third: it must show the master fallback. Close/reopen repeatedly, including duplicate windows on one insert; close another face then reopen the third to obtain its own pair.
4. Seek, loop, change song structure, stop audio and restart while faces stay open: spectra must resume without pre-seek rows or errors. Test a detached face and reduced motion.
5. Compare P3.6 CPU with no face and one/two faces, check underruns, and listen for unchanged playback. Local Node cost does not certify Chrome load or painting.

## Commits

**Blocked:** Git metadata is mounted read-only. The requested `git add` failed with `Unable to create .../.git/index.lock: Read-only file system`; no commit or push occurred. Changes remain reviewable in the working tree. The two pre-existing untracked brief files are untouched and should not be staged.

Requested subject: `INV-013: add on-demand insert input/output spectra`

Requested trailer:

`Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
