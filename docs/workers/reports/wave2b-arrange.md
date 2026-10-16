# Wave 2b lane A (arranging polish) report

1. Ctrl+B grows the range: Done. `editRange` uses the edit result; after a successful `duplicate` from the selection (not an explicit target range) it calls `selectRange({start, end: 2*end - start})`. Test: `desk/editors/range-grow.test.ts`.
2. Reveal a new track's lane: Done. `revealLane` in `editors/actions.ts` (next frame, `[data-lane]` inside `[data-window="playlist"]`, `scrollIntoView({block:"nearest"})`), called from `finishAddedTrack` and from `commitDrop` when a drop makes a lane without a channel.
3. Range drags start at bar 1: Done. `.cs-pl__handle` has `height: 18px` instead of `bottom: 0` (keyboard behaviour untouched; no markup change).
4. Face never covers its editor: Done. `placeBeside` in `workspace.ts` (right if it fits, else below, else left; then the same order shrunk to the free room). An existing instrument window re-opened from another opener is re-placed too. Beyond `open`: `geometry()` got a small guard for a window still waiting for its face fit, so growth in height below the opener stops at the bench edge instead of sliding up over the opener (`anchors` map, cleared by `faceFitted`). Test: `desk/workspace-place.test.ts`.
5. Friction relays: none received.

Commits: four, one per task (see `git log sonnet/wave2b-arrange`).
Gates: typecheck pass; build pass; range-grow (3), workspace-place (3), wording, boundaries, workspace, selection, verbs, layout tests pass; SAG surface and surface graph regenerated (no diff).

Needs a browser check: Ctrl+B x4 from one bar reaches 16 bars; the new track lane scrolls into view; dragging from bar 1 in the ruler's lower part starts a range, the top amber strip still grabs the loop handles; an instrument opened from a roll (left half, full width, short roll) never overlaps it, including after the face fit.

Insights: the range-grow doubling plus quiet loop commit means "selection = loop" gives a one-key timeline builder; no new third knowledge beyond that. Note a VerbTarget requires `kind`, so tests pass `{kind:"clip", range}`.
