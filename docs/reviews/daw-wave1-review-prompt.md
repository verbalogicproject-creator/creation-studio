# Read-only review: DAW Wave 1 and Oracle web part B (merged, 2026-10-14)

You are reviewing merged work in the Creation Studio repository (this directory). Infer scope and act without asking. Do not edit any file; this is a read-only review. **Do not run any shell command** (it cancels this headless run); use the file reading tools only. The diff and the commit list are already written for you: `docs/reviews/daw-wave1.diff` and `docs/reviews/daw-wave1.log`.

## What to read first
- `CLAUDE.md` (Rules section), `docs/co-planner/design-rules.md` (R1–R4 and the proposed P1–P3).
- The plan: `docs/synth/plans/daw-wave1-2026-10-14.md` (Wave 1 in full).
- The change: `docs/reviews/daw-wave1.diff` (generated files excluded); the commits: `docs/reviews/daw-wave1.log`. Open the full source files for context where the diff is not enough.
- Worker reports: `docs/workers/reports/{oracle-b-session,oracle-b-rec,daw-selection,daw-menus-keys}.md`. LABS §124 for task L.

## What was built
- A workspace selection bus (`apps/web/src/desk/selection.ts`) that the roll, steps, mixer, rack, modulators, cables, Copilot and Ears follow; lane home tracks (`Lane.channel`) and the clip verbs `new_clip`, `set_lane_channel`, `split_pattern_by_channel` (`packages/synth/src/commands.ts`).
- Right-click routing (`desk/contextmenu.ts`, `Desk.tsx`), a rebindable FL keymap (`desk/keymap.ts`), the object verbs (`desk/verbs.ts`, `desk/editors/verbs.ts`, `desk/paramVerbs.ts`).
- Oracle web part B: `pages/Synth/oracleApi.ts`, `oraclerefill.ts`, `oraclerec.ts`, the Oracle block of `session.ts`, Oracle keys in `desk/performance/controller.ts`.
- Task L: the selected track is armed (`audio.ts` `armSelected`), `latencyHint`, the monitor floor's `learn` option (`packages/synth/src/host/ahead.ts`, `render-ahead.ts`).

## Look for (Major first)
1. Correctness bugs: wrong target, lost or doubled edits, more than one undo step per gesture, edits to the wrong song after an async wait, stale closures, races between subscriptions (workspace, synth store, audio), notes left stuck on.
2. The project's rules: song edits only through command envelopes; desk windows reach the engine only through `session.ts`; zustand selectors return primitives or memoised values (React error 185); the selection never enters the song or undo.
3. Keys: a desk key that steals an editor's own key (Delete, Enter, arrows), an armed computer-keys piano losing letters, clashes.
4. Oracle: the render-ahead clock against the audible clock (lights and recording must follow the audible frame), recorder correctness at loop ends and resets, polling that outlives its song or window, anything that could spend (it must not; only ACE turbo and MiniMax, which are free and local).
5. Latency: anything that could leave a track armed that no longer exists, arm thrash, or a floor that never comes down after a real recovery.
6. Missing tests for the above.

## Report
Begin with the `#` heading. Concise. A table: severity (Major, Minor, Nit), file:line, the problem, a concrete failure scenario, the fix. Then at most 5 lines of "improvements for Wave 2". Report only what you verified in the code; mark anything you are unsure of as "unverified".
