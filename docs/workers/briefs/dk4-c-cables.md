# Task: DK4 C, the cable layer (patch-bay cables drawn across the desk) and "Modulate with…", "Connect to macro", "Automate" on every knob. Sol `high`, clone `../cs-cables`

You are an implementation worker on Creation Studio, a private psytrance DAW. The desk (`?desk=1`) is floating windows on a bench.
- **Where:** work only in `../cs-cables` (branch `codex/cables`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap.

## Read only this

- `docs/design/workspace-spec.md` §3 (the cable layer, the visibility modes table, hover) and §5 item 1 ("Cables cover content": route behind non-endpoint windows).
- `CLAUDE.md`'s rule: **the song is the bus; the connections table is the patch bay.** A cable is a row of `song.connections` (`packages/synth/src/schema/bay.ts`: `Connection`, `ConnectionSource`, `ConnectionTarget`). There are no structural targets, no self-target, no cycles (`validate.ts`).
- **The existing cable maths (reuse it, don't rewrite it):** `apps/web/src/pages/Synth/bay.ts`:
  - `targetCatalog(song, home?)`: every legal target, with its param, item and caps;
  - `addCable(song, source, entry, draft, taken)`: the commands and a fresh id, refusing what the validator would;
  - `reachCap`;
  - `bayOf`/`bayApplied`.
  - The phone's wiring mode is `apps/web/src/pages/Synth/wire.ts`, `parts/Wire.tsx` and `parts/CableSheet.tsx`.
- **Ports in the desk:** the kit's `Port` (`packages/plugin-ui/src/kit/Port.tsx`) renders `data-port={portAnchor(address, param)}` (the address key plus `#param`) on every knob of every face. The Mixer and editor windows may lack anchors: add `data-port` where a cable can land (the mixer's faders, pans and sends) using the same `portAnchor` format, with the address keys in `packages/synth/src/schema/address.ts`.
- **The workspace store:** `apps/web/src/desk/workspace.ts` (`cableMode`: full, dim, focused, off; `focused` window; window geometry). `Desk.tsx` already cycles the mode with C.
- **Knobs:** `packages/plugin-ui/src/kit/Knob.tsx`. A face never imports the app: menu actions go through the bridge.

## The task

**C1. The cable layer** (`apps/web/src/desk/cables/**`, mounted once in `Desk.tsx`):
- An SVG overlay over the bench.
- **Every connection** whose source and target both have an on-screen anchor (visible, not minimised windows) is drawn as a curved cable, colour-coded by source kind (macro, modulator, note, shape, song, meter), with a port shape at each end (round audio, hex modulation, square notes).
- **Sources need anchors too:** modulators in the Modulators window, macros in Macros, shapes in Shape. Add `data-port` on those source controls with an agreed key format (`source:<kind>:<channel>:<ref>`), documented in the code.
- **Cables follow their windows** as they move or resize, on one `requestAnimationFrame` loop that measures anchors only when geometry or the song changes, never every frame without cause.
- **Routing:** a cable is drawn *behind* any window that is not one of its two ends, and over the bench. In practice: render cables in per-window layers, or clip each cable's path by the non-endpoint windows' rectangles, whichever is cleaner. Explain your choice.
- **The visibility modes, exactly as §3's table:** hovering a cable or a port brings that cable to 100 % in any mode but Off; Off hides all.
- **Cables that leave the screen** (an endpoint in a minimised or closed window) end in a small stub at the visible end, labelled with the other end's name.
- **A click on a cable** opens a small popover: the source and target in words, depth (with min and max as the reach), mode, invert, smoothing, on/off, and Delete. Every change is one undo step through the store's `edit`, with the same commands the phone's cable sheet makes (reuse its model).
- **Drag from a source port to a target port** to make a cable (`addCable`); a refused target says why in the desk notice line.

**C2. "Modulate with…", "Connect to macro", "Automate" on every knob:**
- **The bridge gains an optional `menu?: { items(param): MenuItem[]; run(param, id): Promise<boolean> }`** (additive in `packages/plugin-ui/src/bridge.ts`; the mock implements a fixed set). `Knob` (and `Segments`, `Latch`) open it on right-click and Shift+F10.
- **The studio adapter** (`apps/web/src/pages/Synth/pluginbridge.ts`) builds the items:
  - **Modulate with:** a new LFO, a new Random, or an existing modulator on the channel (adds the modulator node if new, then the cable);
  - **Connect to macro:** 1 to 4 (creates the macro if needed);
  - **Automate:** creates a shape on the target and places a block over the current loop or playlist selection;
  - **Remove cables:** lists this parameter's cables.
  - Each is one undo step.
  - Reuse `mods.ts`, `macros.ts`, `shapes.ts` and the bay helpers; read them first.
  - Modulators on a bus or master insert aren't supported (cables from a channel's modulator to another owner's insert are fine). Say so in the menu with a disabled item.
- **The knob shows its cables:** the patina arc and count already come from `ParamValue.modulation`, so check they update.

**C3. Tests:**
- **The pure geometry:** anchor pairs to paths; the visibility of a cable for each mode, focus and hover; the stub for an off-screen endpoint.
- **The menu items** for an instrument parameter, an insert parameter and a master insert (the disabled case), with each run producing exactly one valid envelope (`applyEnvelope` on `psyTemplate()`).
- **The popover's edits**, one undo step each.
- `react-dom/server` renders of the layer with two fake anchored cables.
- `bodies.test.ts` and the plugin-ui gates stay green.

## Files you own

- `apps/web/src/desk/cables/**`, and `Desk.tsx` (one mount);
- `data-port` additions in the desk windows (mixer, panels, tools: anchors only, no logic changes);
- `packages/plugin-ui/src/bridge.ts` (additive `menu`), `packages/plugin-ui/src/kit/{Knob,Segments,Latch}.tsx` (opening the menu) and a new `kit/ParamMenu.tsx`;
- `apps/web/src/pages/Synth/pluginbridge.ts`;
- tests.
- Not `schema/**`, `commands.ts` or `validate.ts`.

## Gates

- `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk packages/plugin-ui apps/web/src/pages/Synth/{pluginbridge,bay,wire,mods,macros,shapes}*`, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser (list the Chrome checks).
- Follow `docs/workers/rules.txt`.

## Report

- C1–C3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The files.
- The anchor key formats.
- The gates.
- The Chrome checks.
