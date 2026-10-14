# Oracle web part B, lane O1 — Blocked for live attachment; implementation delivered

2026-10-14. Clone `cs-oracle-b-session`, branch `codex/oracle-b-session`. All work is uncommitted. No push, commit, browser, network, GPU, spend, server start, secret read or user-library access. Node 22.23.3, npm 10.9.9. No dependency added. Only the owned source/test files and this report changed; `session.ts` changes stay inside the Oracle markers. HANDOFF/LABS and derived graphs are outside this task's ownership and were left untouched.

## Numbered tasks

| Task | Status | Result |
|---|---|---|
| 1. `oracleApi.ts` | **Done** | Injectable fetch/store; POST the batch and poll each returned pipeline job on `/api/oracle/jobs/:id` every 250 ms. Jobs run independently; a request/read/schema/identity error fails its queued target with an explicit reason. A terminal result is parsed as OracleCell, checked against the requested place and current tempo/key, then updated with exactly one `commitQuiet`. Terminal failures use the server's reason. Cancel clears polling timers and ignores in-flight responses. It does not cancel the server job. Current song, grid, cell place, status and recipe guard every write. |
| 2. Oracle session block | **Blocked for live attachment and recorder; adapter implemented and tested** | Installs `setOracleSession` on module load. Launch/stop/scene call transport.oracle; launch/scene start playback from the user action when necessary. Keys selection already travels in song.oracle.keys; the engine has no keys-cell message, so the session uses the existing arm/release path. Saved stem changes post view messages. Raw state is queued until transport.audibleFrame reaches its application frame; progress preserves startFrame/rate/source window. Window subscription counts drive monitorOracle(channel/null), including multiple faces and reattachment. Warm up plans, quiet-queues, waits for ordinary persistence, submits, and enables refill. Missing transport/recorder exports throw named errors. See attachment and O2 details below. |
| 3. `oraclerefill.ts` | **Done; live qualification depends on task 2** | Calls planRefill only after explicit warm-up and while the window and transport are active. ACE turbo cover requests use refill priority. The planner's queue limit includes queued work plus this controller's ready variations awaiting a swap. A seeded random is injectable; chance 0 never requests a swap, chance 1 always does. One trial per candidate per launch interval; the transport quantises the accepted launch to the next boundary. An unconfirmed launch can retry on a later interval because ready audio may still be decoding. Audible replacement starts the next source's refill. Close/stop cancels polling and prevents delayed save waits from submitting more work. |
| 4. Planner engine fix | **Done** | FREE_ENGINES now contains only ace-turbo/minimax; refill accepts only ace-turbo. Comments point at the C2 server's ACE-base refusal. Regression tests exclude base from both planners. |

## Named blockers and coordinator integration

**O1-transport-attachment:** `apps/web/src/pages/Synth/audio.ts:69` owns a private `transport`. An exported transport getter or transport-creation listener was **not found**. `audio.ts:315` assigns the created transport; `session.ts` cannot obtain it through the existing imports. The only global debugging handle is gated by `?dev=1`, so this implementation does not use it. `audio.ts` is outside O1 ownership.

The finished, typed adapter is `setOracleTransport(transport?, sampleRate?)`, exported inside the session Oracle block. The coordinator must call `setOracleTransport(t, c.sampleRate)` after audio.ts creates/assigns its transport and clear it at teardown. Clear the prior attachment before a replacement. To avoid a runtime import cycle, audio.ts can expose a replaying lifecycle listener instead; the coordinator would subscribe to that listener inside the Oracle block and call this adapter. Do not instantiate a second transport. With no attachment, live actions report the missing integration explicitly.

**O2-recorder-not-found:** `apps/web/src/pages/Synth/oraclerec.ts`, `startOracleTake(channel)` and `stopOracleTake(channel)` were **not found** in this clone. The session uses a lazy `import.meta.glob("./oraclerec.ts")` so O2 will be bundled after it lands, and checks the named exports. Missing module/export raises `Oracle recorder blocker`, never a success/no-op. O2's implementation and recording behavior were not verified. Exported `onOracleState(listener)` supplies the original engine messages, before the face's audible delay; `oracleClock()` supplies audible frame and sample rate for O2 without exposing the transport to desk windows. O2 may subscribe there from its own file. The merge needs a new build to include its module.

**Build gate:** three unchanged test fixtures outside this lane fail web TypeScript checking:

- `apps/web/src/desk/copilot/copilot.test.tsx:121`: workspace lacks selection/keymap (TS2739).
- `apps/web/src/desk/glassbox/glassbox.test.tsx:61`: workspace lacks selection/keymap (TS2739).
- `apps/web/src/pages/Synth/playlist.test.ts:99`: lane lacks channel (TS2352).

No suppression, exclusion or out-of-scope fixture edit was made.

**Targeted question:** Will the coordinator attach the active audio.ts transport to `setOracleTransport(t, c.sampleRate)` at creation and clear it at teardown before the O1/O2 merged hand test?

## Gates

- `npm run typecheck`: **exit 0**. The root config checks packages/server; web checking is part of the build gate.
- `npm run build`: **exit 1**, exactly the three out-of-lane fixture diagnostics above in the latest completed attempt; no diagnostics from owned files. This gate is blocked, not passed.
- Focused gate: **6 files, 49 tests passed; 0 failures/skips**, exit 0. No whole suite or flock.

```sh
npx vitest run apps/web/src/pages/Synth/oracleApi.test.ts apps/web/src/pages/Synth/oraclerefill.test.ts apps/web/src/pages/Synth/oracleplan.test.ts apps/web/src/pages/Synth/oracle.test.ts apps/web/src/desk/wording.test.ts test/boundaries.test.ts
```

- Alternate bundling check from apps/web: `npx vite build --config vite.config.ts`: **exit 0**, 711 modules. Existing large-chunk and ineffective dynamic-import warnings. This does not replace the failed npm build gate.
- `git diff --check`: exit 0.
- API tests inject fetch; session tests attach a fake transport. No actual route or GPU was called. The session test exercises audible launch/reset timing, monitor open/close, raw recorder-feed stamps, and the named missing attachment. Its missing-recorder assertion runs only while the O2 file is absent, so the merged recorder is not required to remain absent.

## Browser/GPU and listening checks still needed

**Not safe to test end-to-end yet:** the clone has no running server, the active transport is not attached, and O2 is absent. After those blockers and the fixture gate are resolved, the coordinator should build/start its server and announce the testing window.

In Chrome on the Browser checks song: opening Oracle must not generate; Warm up must save first and show arrivals without adding undo steps; launch/scene/quantise lights must follow sound rather than render-ahead messages; stop must not start paused playback; keys must play the selected phrase and release properly; live stem switches must preserve phase; close/reopen and audio teardown/restart must release/reacquire monitoring correctly. Verify the most recently mounted Oracle channel under the transport's single monitored-channel facility. Test cabled/macro-driven chance, chance 0/1, a delayed sample decode, transport stop and window close during refill, a tempo/key edit during a job, and song/track deletion during polling. With O2: record-arm, frame-to-playlist/loop splitting, keys, one take/one undo, and export audible takes.

With workers stopped and explicit GPU authorization: exercise ACE turbo warm-up/cover jobs through the Oracle pipeline (not broker ids), MiniMax free rows, admission failures, persistence delay and real model errors; log arrival times and check a 60-second jam for underruns. Listen to conformity, seams, stem switching and keys stretch; render recorded audio offline to Downloads through the engine. None of these were run here.

## Insights and limits

1. Two clocks matter: Oracle state arrives during render-ahead. Passing it straight to the face would light cells early; recording needs the unchanged frame-stamped stream, while the face needs an audible-frame queue. The adapter exposes both without sharing an engine with a window.
2. POST reads saved song/grid/tempo/key, so a new track or queued background edit must reach ordinary persistence first. Quiet commits still enter pending envelopes. The adapter waits for acknowledgment rather than sending another song snapshot or assuming a timer means saved.
3. Limiting only in-flight jobs is insufficient: chance 0 would otherwise accumulate ready cover cells until the grid is full. Ready candidates reserve controller capacity. Launch confirmation also matters: ready data can still be decoding, so a void transport message is not proof that a row changed audibly.
4. Refill probability reads the engine's applied chance at 250 ms, so macros/cables are included. That read-back is ahead of the listener and is not a sample-exact automation stream; audible chance synchronization remains a browser/engine qualification item.
5. Cancellation stops page polling, not pipeline work. Queued cells can remain queued after cancellation; a pipeline cancel/resume/retry face action was not found in the supplied seam. Existing planWarmUp deliberately leaves occupied/failed cells alone. The C2 base-row skip text also still describes an unsupported row as own audio; editing that reason was outside the assigned engine-list-only change. The coordinator should resolve those UX/recovery follow-ups rather than silently substituting turbo.
6. The existing planner needs free columns and never replaces an occupied cell. Refill eventually exhausts the row's columns; indefinite reuse would require a separate coordinator policy. No new synthesis/audio math or third feature beyond these integration findings emerged.

## Proposed commits (none made)

1. Oracle O1: poll pipeline jobs and persist validated cells without undo; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
2. Oracle O1: install session adapter with audible lights and bounded refill; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
3. Oracle O1: restrict free planners and document integration gates; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
