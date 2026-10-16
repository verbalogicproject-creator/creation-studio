# Read-only review: DAW Wave 2, "arrange by hand" (merged, 2026-10-16)

You are reviewing merged work in the Creation Studio repository (this directory). Infer scope and act without asking. Do not edit any file; this is a read-only review. **Do not run any shell command** (it cancels this headless run); use the file reading tools only, and no skill, plan tool or subagent. The diff (tests and generated files excluded) and the commit list are already written: `docs/reviews/grok-wave2-2026-10-16.diff` and `docs/reviews/grok-wave2-2026-10-16.log`.

## What to read first
- `CLAUDE.md` (Rules), `docs/co-planner/design-rules.md` (R1–R7: R3 the selection never enters undo, R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks).
- The plan: `docs/synth/plans/daw-wave2-2026-10-15.md`. Worker reports: `docs/workers/reports/wave2-*.md`. LABS §126 (task L2).
- Open full source files where the diff is not enough.

## What was built
- Contracts (`packages/synth/src/commands.ts`): `slice_range`, `clear_range` (with a track: copy-on-write pattern), `duplicate_range`, `insert_time`, `delete_time`, `place_audio`; `workspace.selection.range`.
- Lane A: the playlist ruler range mirrored to `song.loop` by a quiet commit, range verbs in `desk/editors/verbs.ts`, the slice tool, piano-roll ranges (`playlist.ts`, `roll.ts`, `PlaylistView.tsx`, `RollView.tsx`).
- Lane B: audio drops on the playlist (`desk/editors/drops.ts`, `sample.ts`, `windows/editors.tsx`), the POST-only `apps/server/src/conform.ts` (measure, bake), `desk/editors/bake.ts`, the Samples window on a Sample Synth.
- Lane C: hum into the roll (`desk/performance/voice.ts`, `voice-take.ts`, `voice-worklet.ts`, `controller.ts`).
- Lane D: refusal ids and counts (`pages/Synth/store.ts`), the Refusals tab, right-click in detached windows (`desk/detach.ts`), templates (`pages/Synth/templates.ts`, `apps/server/src/templates.ts`).
- Task L2: `monitorAheadMs` through `transport.ts` / `transport-worker.ts`; the Dev panel's Key to ear row.
- Already fixed at the merge (do not re-report): Bake now replaces the pattern instead of patching `stretch: undefined` (JSON drops undefined); a Voice take that starts the engine no longer aborts on the "starting" status.

## Look for (Major first)
1. Range commands: wrong offsets when slicing a clip with an `offset` or a looping audio pattern; a shared pattern edited in place; notes outside the range changed; sections and song length after insert/delete time; deterministic ids (the same idPrefix twice); inverses that do not restore exactly.
2. `place_audio` and pattern reuse: the 2026-10-14 review found that Oracle's pattern reuse ignored `lengthBeats` and `stretch` (`grok-trust-wave-2026-10-14.md`). Check whether `place_audio`'s "same file reuses its pattern" has the same flaw (same asset, different length or stretch).
3. Async edits: an edit applied to another song after an await (drops, bake, hum, templates); a stale song object used after an await (the pattern or index changed meanwhile).
4. JSON loss: any other command or patch that relies on `undefined` surviving a trip to the server, including inverses (an undo that should remove a field it added).
5. The conform route: spends nothing, POST only, path safety in `sampleSource`, large files, a sample without a measurable tempo.
6. Hum (R7): the audible beat against the engine time, input latency, loop wrap, mic release on every exit path.
7. Missing tests for the above.

## Report
Begin with the `#` heading. Concise. A table: severity (Major, Minor, Nit), file:line, the problem, a concrete failure scenario, the fix. Then at most 5 lines of "improvements for Wave 2b". Report only what you verified in the code; mark anything unsure as "unverified".
