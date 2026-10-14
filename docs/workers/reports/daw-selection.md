# DAW Wave 1, lane D1: selection and editing

2026-10-14. Branch `codex/daw-selection`, checkout `cs-daw-selection`. Work is uncommitted. No push, browser, network request, spending, schema change or engine change was performed.

Overall: **Blocked on two coordinator-owned follow-ups**, with the remaining D1 implementation ready for review. Do not mark the entire lane complete yet.

## Numbered tasks

1. **Done. Selection bus.** `desk/selection.ts` reads and writes `workspace.selection`; its consumers select primitive ids/booleans. Clip selection chooses the single owner, otherwise the lane home, otherwise the dominant track. Lane headers and rack rows select. Previous/next walk the song's track order and stop at the ends. Deleting tracks prunes their selection references. Workspace snapshots now retain both `selection` and `keymap`, which the previous snapshot function omitted.

2. **Done. Follow.** One roll and one steps window are reused and retargeted, including when loading older layouts with duplicate editors. Shared selection retargets existing instrument windows too. Pattern and track dropdowns change the subject in place. Instrument placement is anchored beside the focused opener, constrained to the bench. Desk steps derive rows from the selected instrument, rather than the first Kick/Drum Kit in the song. This matters for Kick 2 and subsequent kits. The phone keeps its combined drum rows.

3. **Done within the current editor tools. New clip.** `newPatternCommands` now produces `new_clip`, with a channel key even for an empty notes clip. Double-clicking empty lane space in Select mode, the lane/channel verbs, and the desk roll/steps/strip New buttons use the lane home before the selected track, snap down to a bar, select the result and open the appropriate editor. New without a valid instrument reports the missing selection. Default New placement follows the selected clip's start, otherwise beat zero; explicit playlist positions take precedence. The old channel-less strip pattern and end-of-lane-1 behavior are removed. Paint still places the selected existing pattern with a single click.

4. **Blocked: Sample Synth's Samples host. Starts usable otherwise.** Every ordinary instrument gets a home lane and a first clip in the add envelope, followed by selection, editor and instrument windows. Kick and Drum Kit have quarter-note starter hits; Psy Bass has the three offbeat sixteenths per beat. Existing melodic starters remain; starter blocks now contain one pattern pass. Oracle retains its grid and no notes lane/clip. Sample Synth gets a home lane with no clip and requests Samples with its channel reference; Browser clicks, rack drops and the desktop rack's add menu support this order. The obsolete Browser notice is removed.

   The requested Sample Synth picker is **not functional yet**: `desk/windows/tools.tsx:23` classifies Samples as a drums tool, `desk/tools/model.ts:5` restricts its targets to Drum Kit, and `parts/SamplePicker.tsx` commits `setPadCommand`. Thus the existing Samples host can ignore the Sample Synth reference and target a Drum Kit. These files are outside D1 ownership and were not changed. The new test proves lane/home/window-reference dispatch, not successful sample picking. Coordinator must add a Sample Synth target and whole-instrument sample update in that host. Sample drops onto a Sample Synth rack row remain supported by the existing drop plan. Do not use the Samples picker to qualify this part before the coordinator fixes its target handling.

5. **Done, with the Sample Synth exception above. Drops.** Pattern chips emit the desk `pattern` payload. Paint reads the shared selected pattern without requiring a chip pick. Instruments and Sounds dropped inside a lane add their track and starter clip at the snapped bar in one envelope. An empty lane gets `set_lane_channel`; an occupied lane gets a new home lane immediately below it. Sound loading is included in the same edit. Oracle remains a grid, and Sample Synth retains its empty home lane. Pattern drops keep the occupancy check. Asynchronous Sound drops refuse to edit a different song after loading.

6. **Done. Appearance and rack.** Single-track clips use their track's name and colour, and multi-track clips show a thin colour segment for each track. Lane headers select on click and rename on double-click, show their home track's colour and music icon, and have a ◉ instrument button. Desk lane headers are wider for those controls. Multi-track clips offer Split by track, sending `split_pattern_by_channel`; rack rows highlight selection and have Notes. Desktop clip/lane context events bubble for D2's router. Phone long-press sheets remain available.

7. **Blocked only for T in the piano roll. Verbs and tools otherwise implemented.** Every `EDITOR_VERBS` entry now has an action: selection, clip, lane, note and channel actions use existing command helpers or command envelopes. Audio Open routes to the playlist take inspector, including a request made before that window mounts. Track duplication handles the Oracle and Sample Synth exceptions. The installed setter accepts P/E/D for playlist and roll, C slices clips or notes, and T mutes playlist clips. Unsupported window types return false.

   A note mute contract was **not found** in `packages/synth/src/schema/song.ts:32`. Setting velocity to zero would not implement it: `engine/events.ts:220` clamps note-on velocity to at least one, and accents can force full velocity. The roll's T request therefore returns false with an explicit notice. No notes are deleted or hidden as a substitute. Coordinator must either add a real per-note mute field with engine/command support, or decide the roll's T behavior. Schema, command and engine files were left untouched.

## Gates

- `npm run typecheck`: **Pass**, exit 0. The root check covers packages/server; the web TypeScript check also passes through the build.
- `npm run build`: **Pass**, exit 0. Vite reports its existing large-chunk and ineffective dynamic-import warnings. No new dependency was added.
- Focused tests: **234 passed, 17 files**, exit 0. Includes the new selection, editor-follow, new-clip, add-track, drop-plan and clip-appearance checks, existing impacted editor/roll/playlist/add-track/workspace tests, `desk/wording.test.ts`, and `test/boundaries.test.ts`.
- `git diff --check`: **Pass**.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: **7 passed, 1 file**, exit 0. Regeneration produced no artifact diff.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: **12 passed, 1 file**, exit 0. Ran after SAG as the last test gate; regeneration produced no artifact diff.

The focused tests exercise actual dropdown and drop callbacks without a DOM. They do not establish real pointer behavior, geometry or audible quality. Tests were updated where old assertions required channel-less patterns, multiple roll windows, or instruments without clips.

## Coordinator browser checks

A production build exists. **No server was started and no safe-to-test window is announced by this worker.** Start this clone on a worker port with disposable data before checking it; the coordinator's port 5174 was not touched.

- Add Kick 2, Drum Kit 2 and Psy Bass from Browser, rack drop and rack add. Check their home lanes, starter clips, selected rows, editor targets and instrument placement. Listen to starter hits and bass timing after the coordinator renders/opens an audio check; no listening claim is made here.
- Select three melodic clips, change the roll dropdown, then select a second Kick/kit. Check one roll and one steps window, and the actual instrument being edited.
- In Select mode, double-click empty lane space. Try New from roll, steps, strip, the lane verb and the channel verb. Check bar placement and one Undo. Check Paint uses the selected pattern and preserves multiselection/dragging.
- Drag a pattern, instrument and Sound onto empty and occupied lanes. Verify the target home and new-lane placement, Sound parameters, and one Undo.
- Check lane-header text, ◉ buttons, rack Notes/highlight, clip colours/stripes, Split by track and undo. Verify D2's object menus and hotkeys after merging that lane.
- Check C in both editors and T in Playlist. Piano-roll T is explicitly blocked as above. Qualify Sample Synth picking only after the host fix.

## Proposed commits (not made)

Each subject below ends with the requested attribution; the coordinator chooses the actual split after review.

1. `DAW D1: persist shared selection and retarget editor windows; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `DAW D1: create channel-owned clips and usable instrument lanes with atomic drops; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `DAW D1: implement editor verbs, track appearance and rack Notes; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
4. `DAW D1: verify selection and editing contracts and record remaining blockers; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

## Insights for the emergent-insights log

- Workspace schema support alone did not persist selection or key overrides: the separate snapshot whitelist dropped both fields. Persistence and schema evolution must be checked together, including reload tests.
- The selection bus plus lane homes gives one default target for new clips, track notes, Paint and instrument windows without adding musical data or moving selection during undo. The existing `new_clip` command makes this an ordinary editable song operation.
- A singleton steps window plus selection is insufficient if its pure row derivation still chooses the first instrument of each kind. Filtering the input song's channels at the desk view boundary lets the phone retain its combined drum editor while the desk follows Kick 2 or Kit 2.
- An accepted window reference is not proof of a functioning target: the existing Samples body's independent target filter can discard that reference. This is why the Sample Synth window-dispatch assertion is explicitly narrower than the unfinished user journey.
- A nominal zero note velocity is not a mute in this engine. The event translator's minimum and accent policy must be considered together with the schema before offering a note mute tool.

## Handoff

D2 consumes the exported `getSelection`, `setSelection`, `selectChannel`, `selectLane`, `selectClip`, `stepChannel` and primitive-selector `useSelection` API, plus `EDITOR_VERBS` and the live `setEditorTool` binding. No D2-owned registry, Desk, ContextMenu or command-router file was edited. Coordinator should carry these findings into HANDOFF/LABS and the emergent-insights log; D1 changed only its owned source/tests/report and any artifacts produced by the explicitly required regeneration gates.

Targeted unblock question: should the coordinator take the Sample Synth Samples-host integration and define the piano-roll note-mute contract before marking D1 complete?
