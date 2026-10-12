# INV-011: channel freeze worker report

2026-10-12 · checkout `cs-freeze` · branch `codex/freeze` · base `9e4f835`.

The implementation, tests, runtime bundles and CPU evidence are present in this checkout. Production song persistence still needs the coordinator-owned field below. No schema, `commands.ts`, `validate.ts`, plugin UI, DSP descriptor or sample-pack file was edited. No browser, network call, spending or push was used; no server or benchmark remains running.

## Parts 1–6

| Part | Status | Delivered evidence / remaining dependency |
|---|---|---|
| 1. Render channel to a library asset | **Done** | Revision-checked POST queues a `kind: "freeze"` job; the separate worker renders stereo 48 kHz IEEE float WAV, ingests it through the library, and writes a validated result manifest. Meta includes `{kind:"freeze", song, channel, songRevision, hash}`. `apps/server/src/synth.ts:190`, `apps/server/src/render-worker.ts:21`, `packages/synth/src/node/jobs.ts:121`, `packages/synth/src/node/freeze.ts:34`. Actual library/provenance test: `apps/server/test/freeze.test.ts:36`. |
| 2. Play audio in the channel's place | **Blocked** | Engine implementation is done against the field adapter and tested on local extended fixtures. Fresh freezes compile an audio player and omit instrument/inserts; strip, pan, duck, output routing and sends remain live. Production schema persistence is the dependency. `packages/synth/src/engine/compile.ts:475`, `packages/synth/src/engine/compile.ts:513`, `packages/synth/src/engine/events.ts:141`, `packages/synth/test/freeze.test.ts:86`. |
| 3. Unfreeze, undo, stale state and Refreeze | **Blocked** | One existing primitive update unfreezes; undo restores asset, patch and notes. SHA-256 invalidates note, patch, placement, tempo and upstream edits; stale freezes compile live processing and the page announces them. All work against the fixture passes, but durable production use depends on the schema field. `packages/synth/src/freeze.ts:55`, `packages/synth/src/freeze.ts:80`, `packages/synth/src/freeze.ts:99`, `apps/web/src/pages/Synth/session.ts:115`, `apps/web/src/pages/Synth/freeze.test.ts:19`. |
| 4. Engine CPU comparison | **Done** | Four sustained Psy FX voices: **15.5353% PC live → 0.2118% frozen**, **98.6364% reduction**. Details below. `packages/synth/scripts/bench-freeze.ts:33`, `docs/workers/reports/inv011-freeze-cpu.json:16`. |
| 5. Rack and desk menus, progress and errors | **Blocked** | Enabled Freeze, fresh Unfreeze, stale Refreeze, queued/render progress and plain failures are implemented. Rack menu subtitle and desk menu status subscribe to progress. The action explicitly refuses the current schema before enqueueing, instead of silently discarding the result. Production success depends on the coordinator field. `apps/web/src/pages/Synth/contextmenus.ts:228`, `apps/web/src/pages/Synth/freeze.tsx:14`, `apps/web/src/pages/Synth/freeze.tsx:41`, `apps/web/src/pages/Synth/parts/RackView.tsx:185`, `apps/web/src/desk/windows/mixer.tsx:166`. |
| 6. Requested contract tests | **Done** | Channel isolation with another loud channel, WAV type/rate, library meta/provenance, stale note/patch hash, one-step unfreeze undo/redo and JSON-safe inverse, structural instrument bypass, seek/loop events, media relinking, missing assets, worker progress and plain failed-job errors. `packages/synth/test/freeze.test.ts:48`, `packages/synth/test/freeze.test.ts:75`, `apps/server/test/freeze.test.ts:36`, `apps/web/src/pages/Synth/freeze.test.ts:19`. Final focused verification: **104 tests in 12 files pass**. |

“Blocked” in parts 2, 3 and 5 describes production integration, not an unfinished worker implementation. The task expressly reserved the schema to the coordinator.

## Exact coordinator schema request

In `packages/synth/src/schema/song.ts`, add this member to the existing `Channel` object, using the existing `AssetRef` import. Define it here directly; do not import the worker adapter into the schema, which would create an import cycle.

```ts
frozen: z.object({
  asset: AssetRef,
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  endBeat: z.number().finite().positive(),
  seconds: z.number().finite().positive(),
}).nullable().default(null),
```

Equivalent TypeScript field:

```ts
frozen: {
  asset: AssetRef;
  hash: string;      // patch/notes/input SHA-256; asset.hash is the WAV checksum
  endBeat: number;   // arrangement end, in beats
  seconds: number;   // recorded duration, including the two-second release tail
} | null;
```

The **null default matters**: the existing primitive command's inverse captures the previous field. An absent field becomes `undefined`, which JSON omits from the journal; `null` survives saving/replay and makes the first freeze undoable. The fixture tests extend only their local validator with this exact shape; production schema files are unchanged (`apps/web/src/pages/Synth/freeze.test.ts:22`).

No new command verb is needed. Freeze and unfreeze use one `update` on `channels` with `patch: { frozen: stateOrNull }`; the current command interpreter supplies its inverse. The coordinator should run the schema build and persistence/journal gates after adding the field. The worker adapter is `packages/synth/src/freeze.ts:10`; its readiness check automatically recognises the new field (`packages/synth/src/freeze.ts:102`). Existing RenderJob already accepts `kind: "freeze"`.

## Capture and playback choices

The capture point is **after instrument graph and inserts, before the channel strip**. A post-fader stem fed through the original fader would apply its gain twice. The recorded dry signal feeds the live strip and post-fader sends during playback; return wet, group/master processing and duck are applied by playback, not baked into the WAV. The master inserts are removed from the render snapshot. Only required channels/key inputs run, and the renderer selects the target strip's input buffer, so other sources cannot enter the recorded mix (`packages/synth/src/node/freeze.ts:16`, `packages/synth/src/node/render.ts:93`). The full song's tempo, placements and length are retained, plus a two-second release tail.

Absolute audio events split at tempo changes and loop wraps and use stable placement identities. Mix edits reconcile these events instead of retiring the frozen voice (`packages/synth/src/engine/events.ts:141`, `packages/synth/src/host/render-ahead.ts:305`). A fresh freeze cannot be recompiled as an armed live instrument (`packages/synth/src/engine/live.ts:25`). Stale edits return to live at the usual render-ahead handover, with an immediate song notice; already-buffered audio follows the existing transport latency.

Frozen references participate in media lookup, project manifests, relinking and the existing library deletion protection (`packages/synth/src/engine/compile.ts:69`, `packages/synth/src/project.ts:30`). The asset uses normal render provenance, parent asset ids and inherited parent licences (`packages/synth/src/node/freeze.ts:45`). The engine identity was bumped to `2026-10-12.freeze`.

## Browser host footprint

Only `packages/synth/src/host/browser/transport.ts` source changed within `host/browser/`:

- Line 7 imports the freeze adapter.
- Lines 226–227 detect a failed freeze WAV fetch, allow a later retry, and give a plain missing-media error.
- Lines 298–299 await the frozen samples before sending the bypassing song revision to the Worker.

No telemetry implementation was changed. The four committed runtime bundle files were regenerated normally; `runtime-fresh.test.ts` passes. Outside the browser folder, the pure render-ahead host adds freeze events to reconciliation and reports missing freeze assets (`packages/synth/src/host/render-ahead.ts:129`).

## CPU saved

AMD Ryzen 7 5800XT, Node 22.23.3, EngineCore at **48 kHz / 128 frames**, four held Psy FX voices in Drone mode. Both full compiled programs are warmed for two seconds, then timed in alternating order for five 20-second runs. The frozen source is the actual rendered fixture WAV, long enough to remain audible throughout all runs; its instrument and inserts are absent. Complete engine timing includes common mixer/host overhead.

| Measurement | Live | Frozen | Saving |
|---|---:|---:|---:|
| Median share of one PC core | 15.5353% | 0.2118% | 15.3233 percentage points, median paired delta |
| Estimated phone equivalents | 30.8500% | 0.4207% | 30.4291 percentage points |
| Relative reduction | | | **98.6364%** |

Pro EQ was measured before and after using `measure.ts`: combined reference median **2.183% PC**, calibrated with the established **4.335% phone** reference. Phone figures are estimates, not a fresh phone measurement. No descriptor CPU was changed. Raw runs: `docs/workers/reports/inv011-freeze-cpu.json`; repeat with `node --import tsx packages/synth/scripts/bench-freeze.ts 20 5`.

## Gates and validation

| Gate | Result |
|---|---|
| `npm run typecheck` | **Pass**, final tree. |
| `npx tsc -p apps/web --noEmit` | **Pass**, final tree. |
| Requested `npx vitest run packages/synth/test apps/web/src/pages/Synth apps/server/test` | **2820 passed, 6 failed, 182 files** on its initial run. Five existing tests are sandbox-blocked by `spawnSync ffprobe EPERM`; the sixth was generated surface-source drift, subsequently regenerated and verified passing. |
| Final affected tests + mixer + runtime freshness + surface graph/SAG | **104 passed, 12 files**; includes all new freeze tests and the resolved graph drift. |
| `npm run bundle -w packages/synth` | **Pass**; generated bundles match source. |
| `npm run build` | **Pass**, final tree; existing chunk-size and ineffective-dynamic-import warnings remain. |
| Sellable licence audit | **Pass** via `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`, with throwaway `STUDIO_DATA`. The npm/tsx CLI form cannot create its IPC socket in this sandbox; the direct Node invocation runs the same audit. |

The five ffprobe-blocked cases are the s16/s24/f32 WAV checks at `packages/synth/test/core.test.ts:193`, and continuous float/24-bit export probes at `packages/synth/test/render.test.ts:29` and `packages/synth/test/render.test.ts:37`. Their existing tests were not weakened or skipped. The new freeze WAV checks read the header and decode it directly; the actual library/provenance integration also passes. All test data is disposable Vitest `STUDIO_DATA`; the benchmark uses its own temporary audio and no library ingestion.

Generated surface refresh is deliberate: the mixer source references moved by two imports, and LABS gained §92. `UPDATE_SAG_SURFACE=1` produced no declaration changes; `UPDATE_SURFACE_GRAPH=1` updated source lines/hashes and added the findings section. No audio goldens were changed.

## Gaps and testing handover

- Add the exact coordinator field before manual Freeze testing. Until then the enabled action reports “Track freezing needs the studio's song format update” and queues no render. Browser/listening checks were not performed, and no server is left running: this is **not yet a safe manual Freeze testing window**.
- A kit feeding separate pad strips and note/modulator cables that leave the track are refused with a plain reason, because replacing that instrument would remove their live source. Audio channels already play audio and are refused (`packages/synth/src/freeze.ts:87`). The task adds explicit manual freeze/refreeze; automatic freezing/cache eviction from PLAN F remains outside these six requested parts.
- Hash invalidation is conservative for global controls, shapes and routing; some unrelated modulation changes can require Refreeze. The existing Rack budget estimate still prices live patches; the CPU evidence above is measured engine load, not that estimate.
- The existing library ingest API takes the completed WAV as a Buffer, while rendering itself streams. The existing job cancellation path can retain a derived library asset if ingestion finished just before cancellation; it never deletes user/library assets automatically.

## Commits

**None created; none pushed.** An explicit `git add` for the implementation exited **128**:

```text
fatal: Unable to create '/home/eyaln/Desktop/codex/my_project/cs-freeze/.git/index.lock': Read-only file system
```

The environment grants `.git` read access and forbids permission escalation, so the worker cannot stage or commit. All changes remain reviewable in this checkout. Intended commit subject: `INV-011: render and play frozen channels through the live strip`, with the requested trailer:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
