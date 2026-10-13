# Lane CC-F report: the Chain Canvas face (Sonnet, branch sonnet/cc-face)

## Per part

| Part | State |
|---|---|
| 1 Face (`packages/plugin-ui/src/chaincanvas/`) | Done. In/Out, a node per effect (name, bypass lamp, solo key, mix slider), cables, add-effect menu (effects and utilities; no canvas), drag-to-connect and click-to-connect, delete cable, feedback loop (backward cable becomes delay 1 sample, gain 0.5, drawn dashed as a loop with its gain, inspector gain capped at 0.95 and delay in ms with the sample count), parallel branch (`add_branch`), Crossover outputs shown as low/mid/high, node drag stores `pos`, double-click and "Open face". Pan and wheel zoom, Fit. |
| 2 Macros | Done. Strip of 8 kit Knobs (`macro1..8`), name field, Map toggle. Map mode shows parameter chips on every node; clicking one adds or removes a target (default range: current value to the far end of its range; log parameters get the `logarithmic` curve). Targets list with From/To entries, Invert, Remove. |
| 3 Mix, solo, bypass | Done. Mix in `data.mix` (1 not stored), solo in `data.solo`, bypass by `set_bypass` with the canvas address. Canvas `mix` and `out_gain` are kit Knobs. |
| 4 Spectrum on a cable | Face done, engine side open. Hovering (160 ms rest) shows `SpectrumGlass` in a popover; one at a time. It calls `host.tap(edge)`. The studio host (`CanvasFace.tsx`) implements it only when the descriptor has a `tap` parameter: a preview gesture on `tap` (never a song edit, cancelled when the feed stops) plus `bridge.analysis.watch()`. Until CC-E ships `tap` the popover says it needs the canvas engine. |
| 5 FxStrip chip | Done. Chain Canvas insert shows a small "canvas" mark; the existing chip click opens the face. |
| 6 Factory chains | Done. `apps/web/public/presets/chaincanvas/` (psy-lead, dub-delay-throw, gated-reverb, multiband-grit, feedback-flanger) plus `index.json` rows. Named macros, only real modules, ports and in-range parameters (test-checked). `PRESETS_NOT_YET` is now empty. |
| 7 Registration | Done. Manifest `custom("chaincanvas")` with `TINTS.chaincanvas`, package exports `./chaincanvas` and `./chaincanvas.css`, `registerFace("chaincanvas", CanvasFace)` in `windows/plugins.tsx`. The layout (`CHAINCANVAS_LAYOUT`) already placed every parameter and stays. SAG ids on every control through `sagIds.face("cc.*", ...)`. |

## Choices to name

- **Data writes use `apply_preset`.** Positions, mix, solo, macro names and targets are written with `apply_preset` carrying the canvas's current params plus the new `data` (spread from the current raw data, so `compiled` and any other engine key survives). One envelope, one undo step. The preset id is `canvas-edit`.
- **Removing a node is two commands in one envelope:** first an `apply_preset` that drops the node's mix, solo and macro targets, then `remove_insert` (a dangling reference would fail validation, and `remove_insert` does not clean `data`).
- **Host seam, no change to the bridge.** The face takes an optional `canvas: CanvasHost` prop (`chaincanvas/host.ts`). The studio adapter is the new `apps/web/src/desk/plugin/CanvasFace.tsx`, registered as the face, so `PluginFrame.tsx` is untouched. Files outside the brief's list that I touched: `CanvasFace.tsx` (new), `fx-strip.css` (one rule), `windows/plugins.tsx` (registration lines), `packages/plugin-ui/src/index.ts` (export), `gates.ts` (list emptied), tests `faces.test.tsx` and `FxStrip.test.tsx`.
- **Geometry is copied, not imported.** `portPoint`, `wirePath`, `fitViewport`, `zoomViewport` live in `chaincanvas/model.ts` because `plugin-ui` may not import `apps/web/src/desk/routing/model.ts`. They are small and pure.
- **The mix control is a slider** on each node, not a rotary knob (the kit Knob needs a bridge parameter; mix is data).
- **Tap index:** `tapIndex(data, edge)` is 1-based over `graph.edges` in stored order, 0 = off. CC-E must use the same meaning for the hidden `tap` parameter or change `tapIndex`.

## Gaps for the coordinator

1. **Opening an inner node:** the Plugin window opens (`openPlugin({..., canvas, node})`, `frameAddress` and `studioBridge` use the canvas-aware `nodeAt`, and parameter writes are `set_params` with the canvas address). But `engineTargetOf` in `apps/web/src/pages/Synth/pluginbridge.ts` ignores `address.canvas`: it builds target `insert owner/<node>` from the inner id, so live preview and read-back of an inner node's knobs would hit an outer node of the same id or nothing. It should map to the flattened id `cc1:<node>` (`canvasNodeId`) once CC-E names the units. Not mine, not changed.
2. **`tap` parameter:** the hidden `tap` is not in the descriptor yet. The studio host needs it to be writable through a gesture (the bridge refuses non-editable parameters) and `bridge.analysis.watch()` to read the tap output; if CC-E exposes the tap output differently, only the `tap` function in `CanvasFace.tsx` changes.
3. **Stale `compiled`:** the face preserves `data.compiled` but cannot know when a structure edit makes it stale; that is CC-E's rule.
4. The `studioBridge` preset strip lists chaincanvas presets through `/api/module-presets`; applying one replaces `data` wholesale (as `apply_preset` already does).

## Commits

See `git log sonnet/cc-face` (face and wiring; tests and gates; surface graph regenerated last).

## Gates (in the clone)

- `npm run typecheck`: clean.
- `npm run build`: built.
- Focused vitest: `packages/plugin-ui` + `apps/web/src/desk/plugin` + `apps/web/src/desk/sag` + `wording.test.ts` + `presets.test.ts` + `test/boundaries.test.ts` + `packages/synth/test/surface*`: 52 files, 758 tests passed. New file `packages/plugin-ui/test/chaincanvas-face.test.tsx`: 35 tests. CLI and MCP preset-tool tests: pass.
- SAG regenerated (`UPDATE_SAG_SURFACE=1`, unchanged bytes) then the surface graph (`UPDATE_SURFACE_GRAPH=1`, changed), last.

## Chrome checks for the coordinator

1. Insert a Chain Canvas on a channel; the chip shows "canvas"; click opens the face (Pro-family bezel, verdigris tint).
2. Add Drive and Pro Filter from "Add effect"; drag a node (one undo step); drag from Filter output back to Drive input: a dashed loop cable with "loop 0.50", inspector gain and delay.
3. Select a cable: Delete, Effect on cable, Parallel branch (needs Blend in the catalogue).
4. Crossover: its three outputs labelled low/mid/high feed different effects.
5. Macros: Map on a macro, click parameter chips, edit From/To, Invert; knobs move; load each of the five factory chains from the preset strip.
6. Double-click a node opens its own face (check that its knobs write; live preview is gap 1).
7. Hover a cable: spectrum popover (only once CC-E has the `tap`); wheel zoom, pan, Fit; layout at phone width is not designed (desktop desk only).
