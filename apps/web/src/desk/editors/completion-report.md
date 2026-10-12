DK3 lane B, 2026-10-11. The implementation is finished and left uncommitted in `codex/dk3-b`.

B1: **Blocked at the required test gate**, by an obsolete assertion in a file outside this lane's ownership. The four editor bodies are implemented and registered, and their registry statuses are built (`apps/web/src/desk/windows/editors.tsx:103`, `apps/web/src/desk/registry.ts:30`). The remaining failure is `apps/web/src/desk/desk.test.tsx:39`, which always expects “Built in DK3” placeholder text even after opening the now-built Playlist. The coordinator needs to make that assertion conditional on a planned window, or assert the registered body for built windows. No production change outside this lane is needed.

The wrappers keep the existing views and use window-local Roll/Steps memory, supporting pattern and channel refs without changing phone defaults (`apps/web/src/desk/editors/memory.ts:7`, `apps/web/src/pages/Synth/parts/RollView.tsx:121`, `apps/web/src/pages/Synth/parts/DrumRoll.tsx:145`). Playlist Open focuses the matching pattern editor; rack Sound opens the channel's Instrument window (`apps/web/src/desk/editors/actions.ts:7`, `apps/web/src/desk/windows/editors.tsx:93`). Choosing another pattern opens/focuses its own window instead of leaving a stale window ref (`apps/web/src/desk/editors/actions.ts:14`). Only the focused, visible Roll arms its channel (`apps/web/src/desk/windows/editors.tsx:45`).

The existing ResizeObservers measure the grids, and the scoped desk CSS supplies a full-size frame with an internal scroller and a separate, stationary sheet host (`apps/web/src/pages/Synth/parts/PlaylistView.tsx:150`, `apps/web/src/pages/Synth/parts/RollView.tsx:180`, `apps/web/src/pages/Synth/parts/DrumRoll.tsx:185`, `apps/web/src/desk/editors/editors.css:2`). The focused frame supplies the `.cs-app` portal host used by the existing phone sheets (`apps/web/src/desk/windows/editors.tsx:27`, `apps/web/src/pages/Synth/controls/Sheet.tsx:10`). The desk has custom option lists, sentence-case labels and tabular figures; the phone retains native selectors (`apps/web/src/desk/editors/Choice.tsx:14`, `apps/web/src/desk/editors/editors.css:22`, `apps/web/src/desk/editors/editors.test.tsx:85`). Desktop double-click opens a block/editor or note actions and does not delete it; the phone gesture remains unchanged (`apps/web/src/desk/editors/gesture.ts:7`, `apps/web/src/pages/Synth/parts/PlaylistView.tsx:497`, `apps/web/src/pages/Synth/parts/RollView.tsx:258`, `apps/web/src/desk/editors/gesture.test.ts:10`). Editor key handlers yield registered desk shortcuts (`apps/web/src/desk/editors/keys.ts:5`, `apps/web/src/pages/Synth/parts/RollView.tsx:506`).

Drops use pure acceptance/planning functions. Instruments and Sounds add a track; a Sample Synth module opens the existing sample chooser before adding its track. Library samples and audio pack files load on Sample Synth rows or specific Drum Kit pads, with the phone's pack-use/WAV-conversion paths and licence attribution. Pattern drops snap down to the pointer's bar and refuse occupied spans. Successful drops commit one envelope; refused drops write a reason to the desk notice. Asynchronous sample work refuses to edit a different song (`apps/web/src/desk/editors/drops.ts:13`, `apps/web/src/desk/editors/drops.ts:36`, `apps/web/src/desk/editors/drops.ts:58`, `apps/web/src/desk/editors/sample.ts:8`, `apps/web/src/desk/editors/actions.ts:18`, `apps/web/src/desk/windows/editors.tsx:61`, `apps/web/src/desk/windows/editors.tsx:83`). The Sample Synth replacement is a single whole-instrument update preserving playback settings; the Drum Kit uses `setPadsCommand` (`apps/web/src/desk/editors/drops.ts:45`).

B2: **Done**. Project styles use desk tokens; versions and recovery rows show Today with a 24-hour time, Yesterday, or a localized date. The pure formatter uses calendar days in the viewer's zone, including daylight-saving boundaries. Open is a styled button invoking a hidden file input; its import handler and the API remain the existing ones (`apps/web/src/desk/windows/ProjectWindow.tsx:14`, `apps/web/src/desk/windows/ProjectWindow.tsx:30`, `apps/web/src/desk/windows/ProjectWindow.tsx:93`, `apps/web/src/desk/windows/ProjectWindow.tsx:116`, `apps/web/src/desk/windows/ProjectWindow.dates.test.ts:10`).

The proposed commits, one per part, are:

```text
DK3 B1: Wrap Playlist, Piano roll, Steps and Rack as desk windows

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

```text
DK3 B2: Restyle Project and format dated versions

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

Files changed:

- `apps/web/src/desk/registry.ts` — only the four requested status fields (`:30`).
- `apps/web/src/desk/windows/editors.tsx` — body registrations and adapters (`:23`).
- `apps/web/src/desk/windows/ProjectWindow.tsx` and new `ProjectWindow.dates.test.ts` — B2 (`:14`, `:4`).
- `apps/web/src/pages/Synth/parts/PlaylistView.tsx`, `RollView.tsx`, `RollGrid.tsx`, `DrumRoll.tsx`, `RackView.tsx`, `AddTrackSheet.tsx` — optional desktop adapters (`:90`, `:110`, `:98`, `:131`, `:122`, `:94`).
- New `apps/web/src/desk/editors/Choice.tsx`, `actions.ts`, `drops.ts`, `gesture.ts`, `keys.ts`, `memory.ts`, `sample.ts`, `editors.css` — editor support (`:14`, `:7`, `:13`, `:7`, `:5`, `:7`, `:8`, `:2`).
- New `apps/web/src/desk/editors/editors.test.tsx`, `gesture.test.ts`, `handlers.test.tsx`, `sample.test.ts` — markup, pure contracts, handler and conversion tests (`:48`, `:9`, `:26`, `:8`).
- New `apps/web/src/desk/editors/completion-report.md` — this handoff (`:1`).

Final gates:

- `npm run typecheck`: exit 0, zero diagnostics (`/tmp/dk3-b-typecheck.log:2`).
- `npm run build`: exit 0, TypeScript and Vite passed, 338 modules transformed. Vite reports its large-chunk advisory (`/tmp/dk3-b-build.log:11`, `/tmp/dk3-b-build.log:63`).
- Exact requested focused test command: `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/{playlist,roll,droll,rack,tracks}*`: 25 files passed, 1 failed; 396 tests passed, 1 failed, 397 total (`/tmp/dk3-b-focused.log:27`). The sole failure is the unowned placeholder assertion (`/tmp/dk3-b-focused.log:10`, `apps/web/src/desk/desk.test.tsx:39`).
- The built-body registration contract, every built body in Desk on `psyTemplate()`, actual open/drop handlers, one-step undo, drop refusals and dated labels are covered in that run (`apps/web/src/desk/bodies.test.ts:9`, `apps/web/src/desk/editors/editors.test.tsx:49`, `apps/web/src/desk/editors/handlers.test.tsx:26`, `apps/web/src/desk/windows/ProjectWindow.dates.test.ts:4`). Existing part tests were not edited.
- `git diff --check`: exit 0. No browser or server was started. No dependency was added. No files outside the brief's ownership were edited.

Chrome checks for the coordinator, using `~/pw/desk-reach.mjs` on the existing check song, remain unverified:

- At 1280×800, 1920×1080 and 2560×1440, open all four bodies, resize/maximize/minimize them, and verify internal scrolling and grid measurements (`apps/web/src/desk/editors/editors.css:2`).
- Open two pattern windows and a channel-ref Roll, move/select notes in each, and verify independent selection, clipboard and view. Change pattern/channel, reopen the original, and verify the focused live channel follows the active window (`apps/web/src/desk/editors/memory.ts:12`, `apps/web/src/desk/windows/editors.tsx:45`).
- Playlist Open and double-click must focus Roll/Steps with the correct pattern; double-click must not delete. Right-click and note double-click must open actions (`apps/web/src/pages/Synth/parts/PlaylistView.tsx:497`, `apps/web/src/pages/Synth/parts/RollView.tsx:258`).
- Drop an instrument, a Sound and Sample Synth on the rack; drop WAV/non-WAV samples and audio pack files onto sampler rows and all eight drum pads. Check one-step undo/redo, attribution, audible sample replacement and notice text for effects, MIDI, invalid targets and occupied playlist spans (`apps/web/src/desk/windows/editors.tsx:58`, `apps/web/src/desk/editors/drops.ts:36`).
- From a scrolled, previously unfocused editor, open Add track, sample choice, Pattern, Stamps and row/block/note menus. Check placement, tokens, focus return, Escape, Tab and custom chooser arrow keys (`apps/web/src/desk/windows/editors.tsx:27`, `apps/web/src/desk/editors/editors.css:56`, `apps/web/src/desk/editors/Choice.tsx:23`).
- Verify Delete, selection, copy/paste and note nudges while focus is in the Roll, with desk Space, C, Ctrl+Z/Y/S and the palette still working. Typing in fields must not run desk commands (`apps/web/src/pages/Synth/parts/RollView.tsx:346`, `apps/web/src/desk/commands.ts:49`).
- Check Project dated rows, keyboard activation of Open, canceling the file picker and importing a project; check the phone at 412×900 for unchanged layout, selectors and touch gestures (`apps/web/src/desk/windows/ProjectWindow.tsx:93`, `apps/web/src/desk/editors/gesture.test.ts:10`).

Targeted blocker question: will the coordinator update `apps/web/src/desk/desk.test.tsx:39` to distinguish built bodies from planned placeholders before merging? The brief's Files you own list excludes that test, so lane B left it untouched.
