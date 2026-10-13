# Task: the Chain Canvas face, its chip, and factory chains (lane CC-F, Sonnet)

You are an implementation worker (Sonnet, an Agent) on Creation Studio. Work only in `../cs-cc-face` (branch
`sonnet/cc-face`) and commit after every finished step, each subject ending with
"Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push. Today is 2026-10-13.

## Read first
- CLAUDE.md and HANDOFF.md.
- `docs/synth/plans/oracle-2026-10-13.md`, the "Chain Canvas track" section.
- The foundation, which you use and never change:
  - `packages/synth/src/schema/chaincanvas.ts`;
  - `NodeAddress.canvas` in `schema/address.ts`;
  - the routing verbs in `packages/synth/src/routing.ts`, which take `canvas`. Every inner edit is one of them, so each gesture is one undo step;
  - `apps/web/public/wam/chaincanvas/descriptor.json`.
- The canvas code to reuse: `apps/web/src/desk/routing/model.ts` (`portPoint`, `wirePath`, `fitViewport`, `zoomViewport`, `routingCommands`) and `RoutingContent.tsx` (pan, zoom, drag, the port-to-port connect gesture, context menus).
- The plugin family: `packages/plugin-ui/src/` (kit, `manifest.ts`, layouts, `bridge.ts` ParamBridge v1, `kit/sag.ts`), a hand-made face such as `packages/plugin-ui/src/procomp/`, and `apps/web/src/desk/windows/plugins.tsx` (`registerFace`).
- `apps/web/src/desk/plugin/FxStrip.tsx`.
- The effect catalogue (`MODULE_CATALOG`).

## The task
1. **The face** (`packages/plugin-ui/src/chaincanvas/`): a node canvas of the inner graph.
   - Show `IN` and `OUT`, a node per effect (name, a bypass lamp, a solo key, a small mix knob), and the cables.
   - **Add an effect:** from a menu of the effect catalogue. It goes on the wire into OUT by default, or on a chosen wire. A canvas is never offered inside a canvas.
   - **Connect two ports** by dragging: `connect_audio` with `canvas`.
   - **Delete a cable:** `disconnect_audio`.
   - **A feedback cable:** dragging from a node's output back to an earlier node creates a loop wire with `delaySamples` 1 and `gain` 0.5. A canvas compiles to one Faust program, so its loops run per sample (the "Faust first" rule in CLAUDE.md). The cable shows a gain control capped at 0.95 and a delay control in samples or ms, and is drawn as a loop.
   - **Insert a parallel branch** on a wire: `add_branch`.
   - **Band splits:** a Crossover node's three outputs can feed different effects.
   - **Moving a node** stores its `pos` through the same patch write (one undo step per drag).
   - **Opening an inner node:** double-click opens that effect's own face (the existing plugin window, with the node addressed through its `canvas` address). If the plugin window can't address an inner node yet, say exactly what is missing in your report instead.
2. **Macros:**
   - A strip of 8 macro knobs (the canvas params `macro1..8`).
   - "Map" mode: click a macro, then click inner parameters to add targets. Each target has a min/max range and an invert switch.
   - Targets are stored in `data.macros` through one `set_params`-like patch write. The routing verbs have no data verb, so use `apply_preset` with the canvas's current params plus the new data, which is one undo step. Name this choice in your report.
3. **Mix, solo, bypass:**
   - Per-node mix goes in `data.mix`, solo in `data.solo` (writes as in item 2). Bypass uses `set_bypass` with the canvas address.
   - The canvas's own `mix` and `out_gain` are ordinary knobs.
4. **Spectrum on a cable:** hovering a cable shows a small spectrum of the signal at that point (the compiled canvas program's tap output, chosen by its hidden `tap` parameter; lane CC-E builds it), through the existing analysis feed and `kit/Spectrum.tsx`. At most one hover tap at a time.
5. **The FxStrip chip:** a Chain Canvas on a channel shows as a chip with a small "canvas" mark. Clicking it opens the canvas face.
6. **Factory chains** in `apps/web/public/presets/chaincanvas/` plus `index.json`, as `ModulePreset`s for module `chaincanvas`:
   - Psy lead: drive into a filter, with a parallel 3D delay.
   - Dub delay throw: delay with a feedback loop through a filter.
   - Gated reverb: reverb into Pro Gate.
   - Multiband grit: crossover, drive on the mids, recombined with Mix.
   - Feedback flanger: flanger in a loop at gain 0.6.

   Each preset has named macros (for example "Intensity" = drive up + filter open + delay mix). Use only modules and parameters that exist; read their descriptors.
7. **Registration:** manifest and face registration, the layout entry (every descriptor param placed or hidden), the TINTS colour, the add-effect catalogue entry, and SAG ids on every control (`sagIds`, never hand-made).

## Rules
- **Files you own:**
  - `packages/plugin-ui/src/chaincanvas/**`;
  - the layout entry and manifest/registration lines for `chaincanvas`;
  - `apps/web/src/desk/plugin/FxStrip.tsx` (the chip only);
  - `apps/web/public/presets/chaincanvas/**`;
  - the catalogue entry;
  - tests for all of these;
  - `docs/workers/reports/cc-face.md`.
- **Not yours:** the schema, `commands.ts`, `validate.ts`, `routing.ts`, the engine. Lane CC-E compiles the canvas to one Faust program in parallel; until it merges, a canvas passes its audio through, so tests use the song model, not sound.
- **Code style:** zustand selectors return primitives or are memoised. Desk windows reach the engine only through `session.ts`.
- No browser (the coordinator checks in Chrome), no network, no spend.

## Gates
- `npm run typecheck`.
- Focused vitest suites for your files, plus `packages/plugin-ui`, `apps/web/src/desk/plugin`, `apps/web/src/desk/sag`, `apps/web/src/desk/wording.test.ts`, the preset tests and `test/boundaries.test.ts`.
- `npm run build`.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/cc-face.md`: Done or Blocked per part, the commits, gate numbers, and the Chrome checks for the coordinator.
