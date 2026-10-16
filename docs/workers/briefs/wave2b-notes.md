# Task: DAW Wave 2b, lane B (note mute in the roll and the steps). Sol `high`, clone `../cs-notes`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. Make reasonable assumptions; end with a finished edit or a named blocker. If a command is denied, try one other approach, then stop and report. Today is 2026-10-16. Work only in `../cs-notes` (branch `codex/wave2b-notes`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
FL's T tool mutes notes. Here T in the roll refuses ("Notes have no mute field yet", `apps/web/src/desk/windows/editors.tsx:28–31`) and does nothing in the steps window (only playlist and roll are routed, `:27`). The user picked note mute in the roll (T), the steps (T) and as a named verb ("Mute selected notes": right-click, menu, palette, Copilot). The model is on master: `Note.muted` and the command `set_notes_muted`.

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R8: T means mute in every editor), `docs/workers/briefs/wave2b-common.md`, the plan's "Lane B".

## The task
1. **T in the roll:** with the mute tool, a click on a note toggles it; a drag or the selection toggles all of them (one `set_notes_muted` envelope per gesture, `muted` = the opposite of the first note's state). `RollView.tsx:131` already types `specialTool` with `"mute"`; handle it beside slice (`:285`); the status text says "Mute notes" (`:582`).
2. **T in the steps:** route T to the steps window too (`editors.tsx:25–38`); a click on a step toggles that note's mute (`parts/DrumRoll.tsx`).
3. **Draw muted notes** dimmed and dashed in the roll (`RollGrid.tsx:157`: an `is-muted` class; reuse the `.is-beyond` look, `synth.css:767`) and dimmed in the steps; muted notes stay selectable and editable.
4. **Keep the flag** in every helper that copies notes: `roll.ts:303` (`sameNote`), `:360` (`addNotes`), `:372–382` (move, clip copy), and copy/paste.
5. **The verb:** replace the `note.mute` stub in `desk/editors/verbs.ts` (that one line only; lane A edits other entries in the same file): mute the selected notes in the focused roll or steps, or say in words what to select.

## Tests (one per done-when)
- `apps/web/src/pages/Synth/roll-mute.test.ts`: T on a note and on a selection sends one `set_notes_muted`; move, copy and paste keep `muted`; the verb mutes the selection.

## Files you own
`apps/web/src/pages/Synth/parts/{RollView,RollGrid,DrumRoll}.tsx`, `apps/web/src/pages/Synth/roll.ts`, the steps window body, `apps/web/src/desk/windows/editors.tsx` (the T routing only), `apps/web/src/pages/Synth/synth.css` (the muted look), the `note.mute` line in `desk/editors/verbs.ts`, their tests, `docs/workers/reports/wave2b-notes.md`.
**Never:** `PlaylistView.tsx`, `playlist.ts`, `desk/selection.ts`, `desk/workspace.ts`, `desk/ears/**`, the engine, the coordinator files.

## Report
`docs/workers/reports/wave2b-notes.md`: Done or Blocked per numbered task, the commits you would make, gate numbers, what needs a browser check, and any insight.
