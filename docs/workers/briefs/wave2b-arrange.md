# Task: DAW Wave 2b, lane A (arranging polish). Sonnet, clone `../cs-arrange2`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. Today is 2026-10-16. Work only in `../cs-arrange2` (branch `sonnet/wave2b-arrange`); commit after each finished task (end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`); never push.

## Why
The Wave 2 merge gate measured the journeys (`~/pw/desk-gestures.mjs`): arranging 16 bars from one bar is 10 gestures with ranges because the range never grows; a new track's lane sits below the playlist's fold; the loop's start handle (22 px wide, centred on the loop start) eats the first 11 px of the ruler, so a range drag cannot start at bar 1; an added instrument's face opens over the roll. The user picked: **Ctrl+B with a range grows the range over the copy** (doubling: 4 → 8 → 16 → 32 → 64 beats), 16 bars in 5 gestures.

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md`, `docs/workers/briefs/wave2b-common.md`, the plan's "Lane A".

## The task
1. **Ctrl+B grows the range.** In `apps/web/src/desk/editors/verbs.ts` `editRange` (and `clip.duplicate`, which calls it with a range): after a successful `duplicate_range` (use `edit(...)`'s result, not `one`), `selectRange({start: range.start, end: 2 * range.end - range.start})` (`desk/selection.ts`; it mirrors the loop with a quiet commit). Only for duplicate, and only when the range came from the selection.
2. **Reveal a new track's lane.** `finishAddedTrack` (`desk/editors/actions.ts:79`) scrolls the playlist so the new lane is visible: find the row with `[data-lane="<id>"]` inside the playlist window and `scrollIntoView({block: "nearest"})` after the next frame. Also after a drop that makes a lane.
3. **Range drags start at bar 1.** The loop handles are grabbable only in the ruler's top strip (the amber bar): give `.cs-pl__handle` a fixed small `height` instead of `bottom: 0` (`pages/Synth/playlist.css:14`), so a press lower in the ruler starts a range drag. Keep the handles' keyboard behaviour.
4. **The face never covers its editor.** In `desk/workspace.ts` `open` (lines ~96–112), when an instrument window opens from a focused window: place it to the right when it fits, else below the opener, else to the left; never over the opener. Keep the face-fit growth (`fitPending`) from pushing it back over.
5. **Room for friction:** if the coordinator relays items from the user's Chrome check before you finish, take them in this lane.

## Tests (one per done-when)
- `apps/web/src/desk/editors/range-grow.test.ts`: Ctrl+B with a range sends one `duplicate_range` and the range becomes `[start, 2·end − start]`; without a range the clip path is unchanged.
- `apps/web/src/desk/workspace-place.test.ts`: on a 1920×1080 bench, an instrument opened from a roll at x=0 and from a roll filling the left half never overlaps it.

## Files you own
`apps/web/src/desk/editors/verbs.ts` (the range entries and `clip.duplicate` only), `apps/web/src/desk/selection.ts`, `apps/web/src/desk/editors/actions.ts`, `apps/web/src/desk/workspace.ts` (`open` placement only), `apps/web/src/pages/Synth/playlist.css`, their tests, `docs/workers/reports/wave2b-arrange.md`.
**Never:** `parts/PlaylistView.tsx`, `playlist.ts`, `RollView.tsx`, `roll.ts`, `desk/ears/**`, the engine, the coordinator files.

## Report
`docs/workers/reports/wave2b-arrange.md`: Done or Blocked per numbered task, the commits, gate numbers, what needs a browser check, and any insight.
