# Task: DAW Wave 1, lane D1 (the selection bus and editing: "FL, but working"). Sol `high`, clone `../cs-daw-selection`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-daw-selection` (branch `codex/daw-selection`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
The user cannot make a song by hand in the desk. Nothing shares a "selected channel" or "selected pattern", so every window guesses its own target (`apps/web/src/desk/state.ts:46`). New patterns have no channel (`PlaylistView.tsx:498`); the roll's "New" puts its block at the end of lane 1 (`pages/Synth/roll.ts:598`); Kick, Drum Kit, Psy Bass and Sample Synth start with no clip (`addtrack.ts:105`); picking a pattern opens another roll window (`desk/workspace.ts:90`); the playlist refuses instrument drops (`desk/editors/drops.ts:60`); clicking a lane header renames it (`PlaylistView.tsx:711`). The user's decision: keep FL Studio's universal playlist (multi-channel patterns stay allowed) and make the selected channel drive everything, the way FL does.

## Read first
CLAUDE.md, HANDOFF.md, `docs/co-planner/design-rules.md` (rules R1–R4 are binding for this lane), the plan section "Lane D1" in `docs/synth/plans/daw-wave1-2026-10-14.md`.
The coordinator's contracts (already on master):
- `Lane.channel` (a lane's soft home track; null when none; the engine ignores it) in `packages/synth/src/schema/song.ts`.
- Commands `new_clip`, `set_lane_channel`, `split_pattern_by_channel` in `packages/synth/src/commands.ts`, tested in `packages/synth/test/clip-verbs.test.ts`.
- The workspace's `selection {channel?, pattern?, lane?}` and `keymap` (`packages/synth/src/schema/workspace.ts`), pruned and remapped there.
- `apps/web/src/desk/verbs.ts` (verb ids, `OBJECT_VERBS`, `VerbTarget`) and the stub `apps/web/src/desk/editors/verbs.ts` that you fill in.

## The task
1. **Selection store** `apps/web/src/desk/selection.ts`: read and write `workspace.selection` through the workspace store; `useSelection` selectors return primitives. Clicking a clip, a lane header or a rack row sets it (channel = the clip's single channel, its lane's home, or the dominant channel `playlist.ts:105`). `select.prev-channel` / `select.next-channel` walk `song.channels`.
2. **Follow (pure FL, no pins):** one roll and one steps window retarget in place when the selection changes. Kick and Drum Kit heads open steps, everything else the roll (reuse `openTarget`, `pages/Synth/playlist.ts:297`). The roll's pattern dropdown switches in place instead of opening another window. Instrument windows open next to whatever opened them, not on the 24 px cascade.
3. **New clip:** double-click an empty spot on a lane, `lane.new-clip` / `channel.new-clip`, and the roll's and strip's "New" all send `new_clip` for the lane's home track, else the selected channel, at that spot (snapped to the bar), then select the new clip and open its editor. No more channel-less patterns.
4. **Starts usable (rule R4):** adding any instrument (`pages/Synth/addtrack.ts`, the Browser click, a rack drop) makes its lane with `channel` set to the new track, its first clip, selects it, and opens its editor and instrument window. Declared exceptions: Oracle (a grid; no clip) and Sample Synth (lane and home only; open the Samples window to pick a sample). The Browser notice "Open the Channel rack or Playlist to see it" goes.
5. **Drag and drop:** pattern chips are draggable onto lanes (`DragPayload` kind `pattern`); Paint uses the selected pattern without a chip pick; dropping a Browser instrument or Sound on a lane adds the track, sets that lane's home (`set_lane_channel` if the lane is empty, else a new lane) and places a first clip, in one envelope where possible.
6. **Looks:** clips take their channel's colour and are named after it ("Kick 2"); a multi-channel clip shows thin stripes, one per channel. The lane header: a click selects, a double-click renames, a ◉ button opens the home track's instrument, and an icon and colour show the home track. A clip that plays several tracks offers "Split by track" (`split_pattern_by_channel`). Rack rows can be selected (highlighted) and gain a "Notes" button (`channel.notes`).
7. Fill in every entry of `desk/editors/verbs.ts` (`EDITOR_VERBS`) with the real action, and install the editor tool setter (`installEditorTool`) so P/E/D/C/T can switch the focused playlist or roll tool. Lane D2 wires these into menus and keys; do not touch `registry.ts`, `ContextMenu.tsx`, `Desk.tsx` or `desk/commands.ts`.

## Tests (one per done-when; nothing else)
- `apps/web/src/desk/selection.test.ts`: setting, prev/next, pruning when a track is removed.
- `apps/web/src/desk/editors/editors-follow.test.tsx`: selecting three clips leaves one roll window, targeted at the last; the dropdown switches in place.
- `pages/Synth/addtrack.test.ts` (extend): every instrument gets lane + home + clip, except the two declared exceptions.
- `desk/editors/drops` plan tests: a pattern chip and an instrument dropped on a lane.
- `pages/Synth/playlist.test.ts` (extend): colour, name and stripe derivation (pure).

## Rules
- **Files you own:** `apps/web/src/desk/selection.ts` (new), `apps/web/src/desk/editors/{verbs,actions,drops,memory}.ts`, `apps/web/src/desk/windows/editors.tsx`, `apps/web/src/desk/workspace.ts`, `apps/web/src/desk/Browser.tsx`, `apps/web/src/pages/Synth/parts/{PlaylistView,RollView,RackView,DrumRoll}.tsx`, `apps/web/src/pages/Synth/{playlist,roll,addtrack}.ts`, their tests, `docs/workers/reports/daw-selection.md`.
- **Never:** `session.ts` (lane O1 owns its Oracle block), `desk/performance/controller.ts`, `registry.ts`, `ContextMenu.tsx`, `Desk.tsx`, `desk/commands.ts`, `desk/windows/mixer.tsx`, the Oracle files.
- Never spend money; no browser, no network. Never print or read .env or ~/.codex/auth.json.
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first.
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) that comes up while building, in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/daw-selection.md`: Done or Blocked per numbered task, the commits, gate numbers, anything that needs a browser check, and any insight.
