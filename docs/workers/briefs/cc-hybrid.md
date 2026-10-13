# Follow-up from the coordinator (2026-10-13): Chain Canvas goes hybrid. The user's decision

**What we found after your merge.** Whole-canvas compilation doesn't scale:
- The coordinator compiled the Psy lead factory chain (Drive, Pro Filter, 3D Delay, Blend) through the real route. Each effect alone compiles (Drive 6 s, Pro Filter 8.7 s, 3D Delay 4.6 s), and any pair compiles in 10–18 s, but **all three abort libfaust-wasm** ("Aborted(native code called abort())"). It looks like memory: a native Faust 2.90.8 build (`~/.local/opt/faust`, opt-in path `STUDIO_FAUST_NATIVE=1` in `packages/faust-compiler/src/serve.ts`) compiles it in 16.7 s at 2.6 GB of RAM.
- That native output doesn't match plain inserts (max error 0.38 in your Drive → Pro Filter test), even with the bundled libraries. Cause unknown; it stays opt-in.
- Whole-canvas compiles are also slow (17–20 s per structural edit) and cost about 5 % more CPU.

**The user chose HYBRID:**
1. **A canvas plays instantly through the engine's graph.** In `graph()`, expand each canvas's inner graph into the owner's graph:
   - inner node `x` becomes `<canvas>:x` (`canvasNodeId`) and inner edge `e` becomes `<canvas>:e`;
   - the inner `in`/`out` are spliced onto the canvas's outer wires.

   Every effect runs as its own installed Faust module, as inserts do. There's no compile, and it costs the same CPU as plain inserts. Latency compensation, block feedback rings (≥ 128 samples) and live parameters come from the existing graph engine. This was the original CC-E plan; the foundation's `CANVAS_SEP` ids were made for it.
2. **Only a TIGHT feedback loop is compiled to Faust.** That's a strongly connected component containing an edge with `delaySamples` < 128, which the block engine can't run.
   - Compile just that loop's nodes and internal wires into a small program with `canvasProgram` (or a variant of it): its own stereo input and output, the loop's entry and exit wires.
   - Small programs compile fast and never hit the memory cap.
   - Support loops with **one way in and one way out**. Any other tight loop is a clear validation warning ("a loop shorter than 128 samples needs one way in and one way out"), and the loop then runs at 128 samples.
   - **While a loop's program is compiling**, or if compiling fails, the loop runs in the block engine with its delay raised to 128, so the canvas always plays.
3. **The rest stays as built and merged:**
   - the compiler process and cache;
   - the routes (POST compile now compiles **loops**: one request per loop structure, or one request for all of a canvas's tight loops, your choice; document it);
   - the macro bay rows, retargeted: an inlined node's parameter is unit `<owner>/<canvas>:x` with param `p`, and a node inside a compiled loop is unit `<owner>/<canvas>:<loopId>` with param `x/p`;
   - the tap (the post tap of the hovered wire's source unit; inside a compiled loop, the program's tap output);
   - `retainCanvasPrograms`;
   - the face's `tap` index meaning (1-based over `graph.edges`).
4. **Per-node mix** below 1 injects a Blend around the node (keyed `<owner>/<canvas>:x:mix`). **Solo** routes the canvas output from that node. **Canvas mix and out_gain** are a Blend and a strip gain. Keep value changes from changing `structureKey`: always inject the units, or document when they appear.
5. **Page side.** The coordinator already wired these; you may now change them for the hybrid:
   - `apps/web/src/pages/Synth/canvasCompile.ts`: the orchestration now compiles only the tight loops, and its fingerprint is the loops' structure;
   - `apps/web/src/pages/Synth/pluginbridge.ts` `engineTargetOf`/`cablesOn` for canvas addresses: map each inner node to its unit, inlined or inside a loop;
   - the `set_canvas_compiled` command in `packages/synth/src/routing.ts`: if the data shape changes (for example `compiled: {loops: {[loopKey]: hash}}`), say exactly what the command must become, and the coordinator changes routing.ts. You may propose the change in your report with a patch.
6. **Clock:** inlined effects get the existing tempo, beat, seek and window writes, because they are ordinary units with their real module types. A compiled loop program still needs the `/bpm` and `/beat` writes from your earlier hook list. Implement them in `events.ts` for `canvas:<hash>` units; that file is yours for this item only.
7. **Exports and offline render:** inlined canvases need nothing new. Loops prepare as before (`prepareCanvasSong`). Switch the existing render callers (jobs, CLI) to the async preparing wrapper; those files are yours for this.

**Tests:**
- The Psy lead factory chain renders offline, inlined, equal within float tolerance to the same effects as plain inserts, with **no compile**.
- A 1-sample loop compiles as a small program and stays finite over 60 s.
- While it compiles, the loop plays at 128.
- A structural edit outside loops never compiles.
- A value change keeps `structureKey`.
- Macros and a song cable reach inlined and looped nodes.
- `mix` 0 is exact dry; solo works.
- The face's `tap` index observes the right wire.
- The existing tests stay green, or are updated with the reason.

**Files you own** (in addition to your earlier list):
- `engine/compile.ts` (the canvas expansion), `engine/events.ts` (canvas clock only), `engine/modulation.ts`, `engine/bay.ts`;
- `packages/synth/src/canvas/**`, `node/canvas-compile.ts`, `node/render.ts` (the async preparation), the render callers in `apps/server/src/render-worker.ts`, `render-jobs.ts` and `packages/cli` (the async wrapper only);
- `apps/web/src/pages/Synth/{canvasCompile,pluginbridge}.ts`;
- tests and your LABS section.

**Never:** the schema, `commands.ts`, `validate.ts` (propose instead). Report to `docs/workers/reports/cc-engine.md` (a new "Hybrid" section). Gates as before, plus `npm run build` (the web app typechecks only there).
