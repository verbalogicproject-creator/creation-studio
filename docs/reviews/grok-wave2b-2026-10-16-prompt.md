# Read-only review: DAW Wave 2b (pushed 2026-10-16)

You are reviewing merged work in the Creation Studio repository (this directory). Infer scope and act without asking. Do not edit any file. **Do not run any shell command**; use the file reading tools only, and no skill, plan tool or subagent. The diff (tests and generated files excluded) and the commits are written for you: `docs/reviews/grok-wave2b-2026-10-16.diff` and `docs/reviews/grok-wave2b-2026-10-16.log`.

## Read first
`CLAUDE.md` (Rules), `docs/co-planner/design-rules.md` (R1–R8), the plan `docs/synth/plans/daw-wave2b-2026-10-16.md`, the worker reports `docs/workers/reports/wave2b-*.md`. Open full source files where the diff is not enough.

## What was built
- Contracts (`packages/synth/src/commands.ts`, `schema/song.ts`, `unroll.ts`): `Note.muted` (optional) and `set_notes_muted` (notes replaced in place); `slice_range` `blocks` and `carryTails` (`carryTail`, the `carry-tail` copy); the loop moving with insert/delete time; `make_unique` on automation clips copying the shape and its cables.
- Lane A: Ctrl+B grows the range (`desk/editors/verbs.ts` `editRange`), a new lane scrolls into view (`desk/editors/actions.ts`), loop handles only in the ruler's top strip (`playlist.css`), an instrument face opens beside or below its editor (`desk/workspace.ts` `placeBeside`, the `geometry()` guard).
- Lane B: T mutes notes in the roll and the steps (`RollView.tsx`, `RollGrid.tsx`, `DrumRoll.tsx`, `roll.ts`, `desk/windows/editors.tsx`), the `note.mute` verb.
- Lane C: the inline automation clip editor (`parts/AutoClip.tsx`, `autoclip.ts`, `PlaylistView.tsx`, `playlist.ts` `modMini`, `shapes.ts`, `automation.ts`, `contextmenus.ts`).
- Lane D: Ears on the selected track (`engine/core.ts` strip `tapAudio`, `host/audio-tap.ts` `openAudio`, `host/render-ahead.ts`, `host/browser/transport.ts` `tapAudio`, `desk/ears/**` incl. `tap-worklet.ts`, `packages/mcp/src/live-listen-tools.ts`).
- Coordinator: the note right-click route (`desk/contextmenu.ts`), Make unique keeps Macros tiles, `psySong()` (new songs split the multi-track Roll clip by track; `template.ts`, `sync.ts`, `templates.ts`).

## Look for (Major first)
1. Undo and JSON: any command or inverse that relies on `undefined` surviving JSON (an `update` that adds a field the item did not have: its undo cannot remove it over the server). Check every new command and every edit path in the lanes.
2. `carryTail`: notes muted vs not, notes at exactly the offset, multiple channels, the memo key, repeated slices, a piece that wraps (must not carry), and that the original pattern is never edited.
3. `make_unique` on automation: ids that collide on a second make-unique of the same block or pattern, cables of other shapes, the inverse order (remove the cables before the shape?), Macros tiles.
4. The automation clip editor: mapping across offset and repeats, one envelope per gesture, the step mode on the grid, shared vs unique behaviour, performance with long clips.
5. The strip tap: real-time safety in `core.ts` (no allocation in the render path after the first open), the silent-strip skip, the four-slot budget shared with faces, ring resets, the heard clock (R7), lease release on every Ears exit path.
6. `placeBeside` and the `geometry()` guard: windows pushed off the bench, a face that never fits.
7. `psySong`: anything that still expects the multi-track `roll` pattern in user-facing code (not tests).
8. Missing tests for the above.

## Report
Begin with the `#` heading. Concise. A table: severity (Major, Minor, Nit), file:line, the problem, a concrete failure scenario, the fix. Then at most 5 lines of "improvements for Wave 3". Report only what you verified in the code; mark anything unsure as "unverified".
