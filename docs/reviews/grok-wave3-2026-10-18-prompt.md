# Read-only review: DAW Wave 3 (merged 2026-10-18, not yet pushed)

You are reviewing merged work in the Creation Studio repository (this directory). Infer scope and act without asking. Do not edit any file. **Do not run any shell command**; use the file reading tools only, and no skill, plan tool or subagent. The diff (tests and generated files excluded) and the commits are written for you: `docs/reviews/grok-wave3-2026-10-18.diff` and `docs/reviews/grok-wave3-2026-10-18.log`.

## Read first
`CLAUDE.md` (Rules), `docs/co-planner/design-rules.md` (R1–R9), the plan `docs/synth/plans/daw-wave3-2026-10-18.md`, the worker reports `docs/workers/reports/wave3-*.md`, `LABS.md` §129. Open full source files where the diff is not enough.

## What was built
- Contracts (`packages/synth/src/commands.ts`): `split_pattern_by_channel` removes the source lane it empties; `split_into_repeats`; the carry-tail fix (one tail per pitch and end); the export guard report (`node/render.ts`).
- Lane S (speed): the output guard posts on/off edges (`host/browser/transport-player.ts`, `transport.ts`, `pages/Synth/audio.ts`, `desk/windows/mixer.tsx` GuardLight); `session.ts` `read()` cache; Ears lease swap (`desk/ears/controller.ts`, `EarsBody.tsx`, `tap-worklet.ts`); the step grid index (`DrumRoll.tsx`, `droll.ts`).
- Lane P (playlist): `notesMini` per repeat and offset, `peaksMini` cache, `noteOverlaps`, the memoised `parts/PlaylistBlock.tsx`, the ref-driven playhead (`watchPlaylistClock`), `AutoClip` memo, `ClipPopover` anchor, the `clip.split-repeats` handler (`desk/editors/verbs.ts`).
- Lane O (Oracle face): `instruments/oracle/**`, `kit/CompactSlider.tsx`, `pages/Synth/oraclereroll.ts`, the session's re-roll guard, the poller's `generating` writes (`oracleApi.ts`).
- Lane F (save): `pages/Synth/filehandle.ts`, `desk/menu/files.ts` Save as and Save, `FileNameTag.tsx`, `apps/server/src/song-project.ts` download names.
- Coordinator at the merge: the controller tick's previews write (`desk/performance/controller.ts`), the mixer meter store (`desk/mixer/meters.ts`, `mixer.tsx` PeakMeter), the Oracle preset strip row.

## Look for (Major first)
1. Stale drawings: `PlaylistBlock`'s memo keys versus every input that changes what it draws (pattern edits, tempo, gain, fades, colour, selection, mute, zoom, a sample's peaks arriving late); the `peaksMini` and `modMini` caches' keys and bounds.
2. The playhead and the audible clock (R7): seek while stopped, loop wrap, a hidden or detached window, minimise and restore; the rAF loop stopping on unmount.
3. `read()`'s cache: any `SessionView` field whose input is missing from the cache key (it would show stale values).
4. Ears: lease leaks across rapid selection changes, stop during the debounce, an engine rebuild between swaps, a track that has no tap.
5. The guard edges: a short reduction inside one meter window, the light after stop/start or an engine restart, the export path unchanged.
6. `split_into_repeats` and Split by track: undo over JSON, ids, a clip with an offset, an audio clip, a lane that holds other clips.
7. The meter store: listeners that never unsubscribe, a strip removed while subscribed, a detached mixer window.
8. Save like FL: the user-activation window (awaits before `showSaveFilePicker` / `requestPermission`), a handle for a deleted song, two songs remembering one file, the `Content-Disposition` header with odd titles.
9. Oracle re-roll: anything that could reach a paid/cloud provider; the store subscription and flight cleanup; undo while the job runs.
10. Missing tests for the above.

## Report
Begin with the `#` heading. Concise. A table: severity (Major, Minor, Nit), file:line, the problem, a concrete failure scenario, the fix. Then at most 5 lines of "improvements for the next wave". Report only what you verified in the code; mark anything unsure as "unverified".
