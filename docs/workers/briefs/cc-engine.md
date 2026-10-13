# Task: Chain Canvas engine: inline a canvas's graph into its owner's graph (lane CC-E). Sol `high`, clone `../cs-cc-engine`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-cc-engine` (branch `codex/cc-engine`). Codex cannot commit: leave the work uncommitted and list the
commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- CLAUDE.md and HANDOFF.md.
- `docs/synth/plans/oracle-2026-10-13.md`, the "Chain Canvas track" section at the end.
- The foundation (coordinator; you build on it and never change it):
  - `packages/synth/src/schema/chaincanvas.ts` (`ChainCanvasData`, `canvasNodeId`, `CANVAS_SEP`, the gain cap);
  - `schema/address.ts` (`NodeAddress.canvas`, `canvasGraph`);
  - `routing.ts` (the verbs descend into a canvas);
  - `validate.ts` (`canvasChecks`);
  - `apps/web/public/wam/chaincanvas/descriptor.json` (params `mix`, `out_gain`, `macro1..8`);
  - the pass-through stub in `engine/compile.ts` (`passes`).
- The engine: `packages/synth/src/engine/compile.ts` `graph()` (unit keys, feedback rings, latency, `structureKey`, `valueChanges`), `engine/graph.ts` `planGraph`, `engine/modulation.ts` (`cableNode`), `engine/bay.ts`, `engine/core.ts` (`tapAudio`, `tapUnits`), LABS §67 (the graph engine) and §98 (taps).

## The task
1. **Inline the canvas** in `graph()`, as a pre-pass that expands each `chaincanvas` node before planning.
   - Each inner node `x` becomes a node `<canvas>:x` (`canvasNodeId`). Each inner edge `e` becomes `<canvas>:e`.
   - The inner `in` end is spliced onto the canvas's incoming wire, and the inner `out` end onto its outgoing wire.
   - Unit keys, latency compensation, feedback rings (backward delayed edges ≥ 128 samples) and live parameter changes then work as for any insert.
   - Key PDC: an inner node with an external key still works.
   - Remove the pass-through stub for canvases (bypassed canvases still pass through).
   - An empty canvas passes its input through.
2. **Canvas `mix` and `out_gain`:**
   - `mix < 1` blends the dry input with the canvas output: inject a Blend (`blend` module, equal power) keyed `<owner>/<canvas>:mix`.
   - `out_gain` is a strip gain on the canvas output.
   - Both are live parameters. A change of value must not change `structureKey`: inject the units always, or document when they appear.
3. **Per-inner-node mix** (`data.mix[x] < 1`): wrap the node with a Blend (dry = the node's input, wet = its output), keyed `<owner>/<canvas>:x:mix`.
4. **Solo** (`data.solo = x`): the canvas output is node `x`'s output. The rest of the graph still runs, so switching back is seamless.
5. **Macros:** the canvas params `macro1..8` drive their `data.macros[*].targets`.
   - Expand them at compile time into modulation rows in the bay runtime (`engine/bay.ts`): source = the canvas param `macroN` (read with `appliedValue`, so a song cable or LFO on `macroN` also flows through); target = `<owner>/<canvas>:node` and param, with min, max, curve and invert through the shared converter (`convert.ts`).
   - A macro move at playback must be click-free, as cables are.
6. **Cables and taps on inner nodes:**
   - `engine/modulation.ts` `cableNode` resolves an insert target named `<canvas>:x`, so a song cable to an inner parameter validates and runs.
   - Taps work on `<owner>/<canvas>:x` (post), so the face can show a spectrum on an inner wire.
7. **Tests** (`packages/synth/test/chaincanvas-engine.test.ts`), offline with the engine in Node:
   - a canvas with drive into a filter renders equal, within float tolerance, to the same two effects as plain inserts;
   - latency compensation for a parallel branch through a latent effect inside a canvas;
   - a feedback loop (delay with a 256-sample wire at gain 0.9) stays finite over 60 s;
   - mix 0 is bit-exact dry;
   - solo picks the node's output;
   - a macro move changes the inner parameter;
   - a value change keeps `structureKey`;
   - a song cable targeting `cc1:x` runs.

   Use the existing helpers for offline renders. Never pin measured levels; compare against references rendered in the same test.

## Rules
- **Files you own:**
  - `packages/synth/src/engine/compile.ts` (the canvas pre-pass and its helpers; keep each change minimal);
  - a new `packages/synth/src/engine/canvas.ts` for the expansion logic;
  - `engine/modulation.ts` (`cableNode` only);
  - `engine/bay.ts` (macro rows only);
  - `packages/synth/test/chaincanvas-engine.test.ts`;
  - a new LABS section at the end;
  - `docs/workers/reports/cc-engine.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `routing.ts`, the descriptor, or the faces. If the foundation lacks something, stop and describe it.
- No browser, no network, no spend.
- **Quality:** no broad try/catch, no success-shaped fallbacks, no `as any`.

## Gates
- `npm run typecheck`.
- `npx vitest run packages/synth/test/chaincanvas* packages/synth/test/graph* packages/synth/test/a3b.test.ts packages/synth/test/bay* test/boundaries.test.ts`.
- `npm run bundle -w @creation-studio/synth` (the runtime bundles must be fresh after an engine change).
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/cc-engine.md`: Done or Blocked per numbered part, the commits, gate numbers, and the CPU of the inlined graph (it must equal the sum of its effects).
