# Task: DAW Wave 1, lane D2 (right-click, hotkeys, and the selection's listeners). Sonnet, clone `../cs-daw-menus`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one targeted question. Today is 2026-10-14. Claim only what you read in the repo. Work only in `../cs-daw-menus` (branch `sonnet/daw-menus`); commit after every finished step (subjects end with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Why
The user's words: "i need right mouse click to have content aware config/settings panels instead of Chrome's right click … hot-key shortcuts." Today few desk objects open a menu, Chrome's menu shows elsewhere, and only 14 commands have keys. The user accepted design rule R2 (`docs/co-planner/design-rules.md`): **one registry, five surfaces**. Each desk object kind declares its verbs once (`OBJECT_VERBS` in `apps/web/src/desk/verbs.ts`); right-click, the menu bar, the palette, hotkeys and the Copilot all read that table. Keys follow FL Studio by default (`FL_KEYMAP`, each verb's `keys`) and are rebindable through `workspace.keymap`.

## Read first
CLAUDE.md, HANDOFF.md, `docs/co-planner/design-rules.md` (R1–R4 bind this lane), the plan section "Lane D2" in `docs/synth/plans/daw-wave1-2026-10-14.md`. The contracts (on master): `apps/web/src/desk/verbs.ts` (+ `verbs.test.ts`), the stub `apps/web/src/desk/editors/verbs.ts` (`EDITOR_VERBS`, `setEditorTool`; lane D1 fills them in, in parallel: call them, never edit that file), the workspace's `selection` and `keymap` (`packages/synth/src/schema/workspace.ts`). Existing: `desk/registry.ts` (`COMMANDS`), `desk/commands.ts` (handlers, the key binding; `commands.test.ts` gates one handler per command), `desk/ContextMenu.tsx`, `desk/Desk.tsx` (the bench's onContextMenu), `desk/sag/` (ids), `desk/windows/helpWindows.tsx` (the shortcuts table), the kit's `ParamMenu` in `packages/plugin-ui` (the parameter menu: its actions are the knob verbs).

## The task
1. **Register the verbs.** Move each `DESK_VERBS` entry into `COMMANDS` with a handler in `desk/commands.ts`: D1's verbs call `EDITOR_VERBS[id](target)`; the knob verbs call the existing parameter-menu actions (link, modulate, automate, reset, type a value, ask the Copilot with the parameter as context); `cable.remove`, `window.detach`, `window.close` call what exists; add `view.browser` (F8, toggles the Browser panel). Keep `commands.test.ts` green (one handler per command).
2. **Right-click everywhere on the desk.** One router: from the event target, find the nearest SAG id, map it to a `DeskObjectKind` and a `VerbTarget` (ids only), select that object on the selection bus when it is a clip, lane, rack row or strip, and open `ContextMenu` with `OBJECT_VERBS[kind]`, each item showing its key (`keysFor`). Chrome's own menu is suppressed on the desk except inside text inputs and textareas. A kind with no SAG match falls back to the bench menu, never to Chrome's.
3. **Keymap** `apps/web/src/desk/keymap.ts`: resolve a key event to a command using `keysFor(id, keys, workspace.keymap)` and the scope: "editor" verbs fire only while the playlist, roll or steps window has focus (so C and T keep cycling cables and tapping tempo elsewhere); an armed computer-keys piano takes letter keys first; never while typing. The shortcuts window lists the effective keys and lets the user rebind one (writes `workspace.keymap`; "" unbinds; a clash in the same scope is refused with a message naming the other command).
4. **The selection's listeners (rule R3):** the mixer strip and the rack row of the selected channel are highlighted and scrolled into view (clicking a strip sets the selection); the modulators and cables windows list the selected channel's cables first; the Copilot and Ears default their target to the selected channel ("this track"), shown in their header.

## Tests (one per done-when)
- `desk/contextmenu.test.tsx`: a clip, a knob and a lane header each open their own verbs with keys shown; Chrome's menu is prevented on the bench and allowed in an input.
- `desk/keymap.test.ts`: resolution, override, unbind, scope (T taps tempo with the mixer focused and picks the mute tool with the playlist focused), an armed piano wins, a clash is refused.
- `desk/selection-listeners.test.tsx`: the selected channel's strip and rack row are marked; the Copilot's target follows.

## Rules
- **Files you own:** `apps/web/src/desk/{registry,commands,keymap,ContextMenu,Desk}.ts(x)` (keymap is new), `desk/sag/**` (a kind lookup), `desk/windows/{helpWindows,mixer,routing}.tsx`, `desk/cables/**`, `desk/copilot/**`, `desk/ears/**`, the modulators window file, their tests, `docs/workers/reports/daw-menus-keys.md`.
- **Never:** `desk/verbs.ts` and `desk/editors/verbs.ts` (contract and lane D1), `session.ts`, `desk/performance/controller.ts`, the playlist, roll, rack and Browser files (lane D1), `packages/synth/src/schema/**`, `commands.ts` in packages/synth, `validate.ts`.
- Never spend; no network. zustand selectors return primitives or are memoised. Desk windows reach the engine only through `session.ts`. Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks. The wording gate (`desk/wording.test.ts`): plain sentence-case labels, no middle dots.
- **Log any insight or 3rd knowledge** that comes up while building, in your report.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/commands.test.ts apps/web/src/desk/wording.test.ts apps/web/src/desk/verbs.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`. No browser: list the checks that need one.

## Report
`docs/workers/reports/daw-menus-keys.md`: Done or Blocked per numbered task, the commits, gate numbers, browser checks needed, any insight.
