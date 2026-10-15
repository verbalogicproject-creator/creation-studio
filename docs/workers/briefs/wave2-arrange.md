# Task: DAW Wave 2, lane A (arranging: time ranges on the playlist and the roll). Sol `high`, clone `../cs-arrange`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-15. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-arrange` (branch `codex/wave2-arrange`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
The user wants to make a whole song by hand ("Back to Insanity", G06). Every playlist operation works on block ids; there is no time range, so "duplicate bars 1–8", "no bass in 9–16" and "insert 4 bars" are many gestures (`apps/web/src/pages/Synth/playlist.ts:187–231`). Sections are only named spans (`playlistsections.ts:35–66`). The slice tool uses random ids (`parts/PlaylistView.tsx:250–263`), which breaks agent replay. The user's decisions: FL's way. Dragging on the ruler selects time across all lanes, a click on a section selects its span, and **the time selection and the loop are one** (FL).

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md`, `docs/workers/briefs/wave2-common.md` (rules, gates, contracts), the plan's "Lane A".

## The task
1. **The range is a selection, never an undo step (R3).** A ruler drag sets `workspace.selection.range` through `desk/selection.ts` (add `selectRange`/`clearRange` there) and mirrors it to `song.loop` (`{enabled: true, start, end}`) with `synthStore.getState().commitQuiet(…)` so playback loops it without an undo entry. Escape on the playlist clears the range and disables the loop. Clicking a section (`playlistsections.ts`) selects its span the same way. Snap the range to the playlist's snap.
2. **Draw the range** across all lanes (a translucent band) with `data-ctl="playlist.range"` so right-click routes to kind `range`: add that case to `routeOf` in `apps/web/src/desk/contextmenu.ts` (target `{kind: "range", range}`).
3. **Range verbs** in `apps/web/src/desk/editors/verbs.ts`, replacing the range stubs (leave `clip.bake-tempo` as a stub: lane B builds it in `bake.ts` and the coordinator wires it): `range.duplicate` (`duplicate_range`), `range.clear` (`clear_range`), `range.clear-track` (`clear_range` with the selected channel; refuse in words when none is selected), `range.slice` (`slice_range`), `range.insert-time` (`insert_time` of the range's length at its start), `range.delete-time` (`delete_time`). Each one envelope with `idPrefix` `range-<uuid>`. **Ctrl+B** (`clip.duplicate`, key in editor scope): with a range selected, duplicate the range (FL); without, the selected clips as today.
4. **The slice tool** emits `slice_range` (start = the click, end = the clip's end, `lanes: [lane]`) instead of the random-id update + add.
5. **The piano roll gets ranges** (spread decision): a drag on the roll's ruler selects bars X–Y of the clip; duplicate / clear / shift the notes in it, through the existing note commands (`patterns/<p>/notes/<ch>` add/remove/update) in one envelope; pure helpers in `pages/Synth/roll.ts`.

## Tests (one per done-when)
- `apps/web/src/pages/Synth/playlist-range.test.ts` (pure): a ruler drag → range (snapped); a section → its range; the command each verb sends; Ctrl+B with and without a range.
- A test that a ruler drag leaves the undo stack unchanged and enables the loop.
- `apps/web/src/pages/Synth/roll-range.test.ts`: duplicate / clear / shift notes in a range, one envelope.

## Files you own
`apps/web/src/pages/Synth/parts/{PlaylistView,RollView}.tsx`, `apps/web/src/pages/Synth/{playlist,playlistsections,playlistgesture,roll}.ts`, `apps/web/src/desk/editors/verbs.ts` (the range entries and clip.duplicate only), `apps/web/src/desk/selection.ts`, `apps/web/src/desk/contextmenu.ts` (the range route only), their tests, `docs/workers/reports/wave2-arrange.md`.
**Never:** `desk/editors/drops.ts`, `desk/windows/editors.tsx`, `desk/performance/**`, `store.ts`, `Desk.tsx`, `detach.ts`, `session.ts`, the coordinator files.

## Rules (all Wave 2 lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network (unless your brief says otherwise). Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R7 in `docs/co-planner/design-rules.md` are binding (R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks).
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first. Every song change is one command envelope (one undo step) unless the brief says "quiet".
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) that comes up while building, in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## The contracts already on master (2026-10-15)
- Commands `slice_range`, `clear_range {channel?}`, `duplicate_range {to?}`, `insert_time`, `delete_time`, `place_audio` in `packages/synth/src/commands.ts` (all take an `idPrefix`; tests `packages/synth/test/range-verbs.test.ts`).
- `workspace.selection.range?: {start, end}` (beats) in `packages/synth/src/schema/workspace.ts`.
- Desk verbs in `apps/web/src/desk/verbs.ts`: object kind `range`, `range.duplicate|clear|clear-track|slice|insert-time|delete-time`, `clip.bake-tempo`, `file.new-template`, and `VerbTarget.range`. Their handlers are stubs that say "is being built (DAW Wave 2)" in `desk/editors/verbs.ts` and `desk/menu/files.ts`; replace the ones your lane owns.
- The plan: `docs/synth/plans/daw-wave2-2026-10-15.md`.

## Report
`docs/workers/reports/wave2-arrange.md`: Done or Blocked per numbered task, the commits, gate numbers, what needs a browser check, and any insight.
