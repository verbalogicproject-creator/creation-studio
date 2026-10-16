# Task: DAW Wave 2b, lane C (the automation clip editor on the playlist). Sol `high`, clone `../cs-autoclip`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. Make reasonable assumptions; end with a finished edit or a named blocker. If a command is denied, try one other approach, then stop and report. Today is 2026-10-16. Work only in `../cs-autoclip` (branch `codex/wave2b-autoclip`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
Automation clips already play: a pattern of kind `automation` names a shape (`packages/synth/src/schema/song.ts:91`; shapes and points in `schema/bay.ts:83–126`; the engine reads the block under the playhead, `engine/bay.ts:93` `blockClock`); "Automate" on a knob makes one (`pluginbridge.ts:180` → `automation.ts:54` `automationCommands`). But editing needs the Shape window, the playlist preview (`playlist.ts:142` `modMini`) ignores `offset` and repeats, and "Create automation clip" is dimmed (`pages/Synth/contextmenus.ts:18–21`). The user wants **a hybrid of freehand drawing and FL's full automation clip editor, inline on the playlist, the tool decides**:
- **Paint (P):** drag across the clip draws freehand, smoothed into points, one undo per stroke.
- **Select (E):** points: click empty adds, drag moves, right-click deletes or sets the curve type (smooth/linear/exponential/hold…), drag between two points bends the segment (`tension`).
- **Step mode** (E9, adopted): a stroke snaps to the grid with `hold` points, giving per-16th filter moves like a hardware step sequencer.
- Double-click still opens the Shape window. **Drawing on a shared clip edits all its copies (FL)**; "Make unique" separates it (on master: `make_unique` copies the shape and its cables).

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R8 tool letters), `docs/workers/briefs/wave2b-common.md`, the plan's "Lane C"; `apps/web/src/pages/Synth/shapes.ts` (`freehandToPoints` :276, `replaceSpan` :309), `packages/synth/src/shape.ts` (`curveAt`, the one reader the page and engine share), `automation.ts`.

## The task
1. **A correct preview:** `modMini` (`playlist.ts:142`) draws the clip's real span: `offset`, repeats when the block is longer than the pattern, slices; cheap enough for many clips (cache per shape revision).
2. **The editor component** `parts/AutoClip.tsx` (drawn inside automation blocks by `PlaylistView.tsx`) and pure maths in `pages/Synth/autoclip.ts`: x → local beat `= (x/ppb + offset) mod patternLength`, y → value 0..1; hit-testing points and segments.
3. **Paint (P):** a stroke → `freehandToPoints` → `replaceSpan` over the stroke's span → one `update shapes/<id> {layers}` envelope on pointer-up. In step mode, snap to the playlist grid with `hold` points.
4. **Select (E):** add, move (clamped between neighbours), delete, curve type, tension drag; one envelope per gesture.
5. **Menus:** enable "Create automation clip" (route to `automationCommands`); "Make unique" on an automation clip uses `make_unique` (now real); the step-mode toggle where the user finds it (the clip's right-click menu and the playlist tool row).

## Tests (one per done-when)
- `apps/web/src/pages/Synth/autoclip.test.ts`: x→beat across offset and repeats; a stroke → points; step mode → `hold` points on the grid; add/move/delete/tension each produce one envelope; the preview samples a sliced and a repeated block correctly.

## Files you own
`apps/web/src/pages/Synth/parts/PlaylistView.tsx` (automation block rendering and pointer only), new `parts/AutoClip.tsx`, new `pages/Synth/autoclip.ts`, `pages/Synth/playlist.ts` (`modMini` only), `pages/Synth/shapes.ts`, `pages/Synth/automation.ts`, `pages/Synth/contextmenus.ts`, their tests, `docs/workers/reports/wave2b-autoclip.md`.
**Never:** `playlist.css`, `desk/editors/verbs.ts`, `desk/selection.ts`, `desk/workspace.ts`, `RollView.tsx`, `roll.ts`, `desk/ears/**`, the engine, the coordinator files.

## Risks to handle
A copied shape without its cables goes silent (handled by `make_unique`); `automationOn` uses `findLast` (`automation.ts:28`), so the knob may show a copy's cable: pick the cable of the clip under the playhead or the selected clip; the recorder (`automation.ts:127`) and Macros shape tiles must follow a copy; `shape.lengthBeats` vs `pattern.lengthBeats`: the pattern's is the one the engine uses.

## Report
`docs/workers/reports/wave2b-autoclip.md`: Done or Blocked per numbered task, the commits you would make, gate numbers, what needs a browser check, and any insight.
