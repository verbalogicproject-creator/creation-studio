# Task: WM, one wiring mode for the whole desk. Sol `high`, clone `../cs-wm`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19 and zustand).
- **Where:** work only in `../cs-wm` (branch `codex/wm`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap; build the rest and report it. Write your report only to the `-o` file, never into the repository's docs.

## Read only this

- **The design:** `docs/design/workspace-spec.md` §3 and §3.1 (WM): build §3.1 exactly.
- **The cable layer you build on (DK4 C):** `apps/web/src/desk/cables/**`: `CableLayer.tsx` (drag from a `[data-port]` source anchor to a parameter port, the 4 px click threshold), `anchors.ts` (anchor formats: parameters `<addressKey>#<param>`, strips `<ownerKey>/strip#<param>`, sources `source:<kind>:<channel-or-_>:<ref>`), `geometry.ts`, `SourcePorts.tsx`, `CablePopover.tsx`, `model.ts`.
- **Legality and cables:** `apps/web/src/pages/Synth/bay.ts` (`addCable`, `targetCatalog`, `sameTarget`, `sourceName`); `apps/web/src/pages/Synth/wire.ts` (`legalTargets`, `isLegalTarget`, marks per song in `useWire`, `toggleMark`); `apps/web/src/desk/panels/model.ts` `cableSourceChoices(song)` (every source in the song); `apps/web/src/pages/Synth/mods.ts` `addModulatorCommands`.
- **The parameter menu:** `packages/plugin-ui/src/kit/ParamMenu.tsx` and `parameterMenu` in `apps/web/src/pages/Synth/pluginbridge.ts` (add "Mark for connection" / "Unmark" there; it is a per-viewer mark, not a song edit, so it is not an undo step).
- **The desk:** `apps/web/src/desk/registry.ts` (commands with menus and keys: add `cables.wire`, key W, in the View menu), `apps/web/src/desk/commands.ts`, `Desk.tsx` (where `CableLayer` mounts), `apps/web/src/desk/windows/panels.tsx` (the Cables window: replace `WireHost`/`WireBar`/`WireKey` there with the marks list and "Connect marks to…"; the phone keeps them).
- **Rules:** `docs/workers/rules.txt`; no native `<select>` (use `apps/web/src/desk/editors/Choice.tsx`), no middle dots, no hard-coded colours (desk tokens in `apps/web/src/desk/desk.css`, cable colours `--cable-*`): `apps/web/src/desk/wording.test.ts` enforces it. zustand selectors return primitives or are memoised.

## The task

1. **The mode:** `cables.wire` (W, a "Wire" key on the window bar showing on or off), state in the workspace or `useWire` (per viewer, not in the song). Esc leaves it.
2. **Ports light and controls stop editing while wiring:** a capture-phase handler on the bench turns a click or drag on any element with a parameter `[data-port]` (or inside a control that has one) into a pick or a cable drag; no value changes while wiring.
3. **The source shelf** (`apps/web/src/desk/cables/SourceShelf.tsx`): a strip along the bench's bottom edge while wiring, jacks grouped by track from `cableSourceChoices`, plus "New LFO" and "New Random" for the focused window's channel (creating it and its cable is one undo step when the cable is made right away; a new modulator alone is one step).
4. **Connect in any direction:** source to port, port to source, click-click, and the keyboard path (Tab, Enter, Enter, Esc). One undo step per connection. Refusals say why in the notice line.
5. **Legal ends only:** while one end is picked, illegal ends dim (30 %) with a reason on hover; legal ones stay lit.
6. **Marks:** the menu entry; an amber notch on marked ports (`--pf-trace` on faces, `--pulse` elsewhere); the Cables window lists marks and connects all to a chosen source in one undo step.
7. **Tests** (no DOM test environment: render with `react-dom/server` and drive pure helpers, as `apps/web/src/desk/cables/*.test.ts*` do): the legality filter for a picked end, port-to-source and source-to-port producing the same `addCable` commands, one envelope per connection, marks connect in one envelope, the W command registered with a menu and key, and the wording gate.

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/wire apps/web/src/pages/Synth/pluginbridge packages/plugin-ui`, and `npm run build` at the end. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Parts 1–7: Done, Blocked or Cancelled. The commits. A list of Chrome checks for the coordinator. Cite `path:line`.
