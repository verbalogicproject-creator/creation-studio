# Task: Chain Canvas engine: compile a canvas's graph to one Faust program (lane CC-E). Sol `high`, clone `../cs-cc-engine`

The user, 2026-10-13: "faust first for all sound math, start with chain canvas". Faust is the math of sound: a functional block-diagram language whose operators (`:` serial, `,` parallel, `<:` split, `:>` merge, `~` feedback) are a node graph written as an expression. A Chain Canvas's inner graph therefore becomes **one** Faust program. Its loops run per sample, so one sample of delay is enough; the block engine needs 128.

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-cc-engine` (branch `codex/cc-engine`). Codex cannot commit: leave the work uncommitted and list the
commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- CLAUDE.md (the rule "Faust first for all sound math", and the Faust wasm gotcha) and HANDOFF.md.
- `docs/synth/plans/oracle-2026-10-13.md`, the "Chain Canvas track" section.
- The foundation, which you use and never change:
  - `packages/synth/src/schema/chaincanvas.ts`;
  - `schema/address.ts` (`canvas`, `canvasGraph`);
  - `routing.ts`;
  - `validate.ts` (`canvasChecks`: loops need ≥ 1 sample inside a canvas; loop gain ≤ 0.95);
  - `apps/web/public/wam/chaincanvas/descriptor.json`;
  - the pass-through stub in `engine/compile.ts` (`passes`).
- The DSP build, whose methods you reuse: `packages/synth-dsp/scripts/build.ts` (how a `.dsp` is compiled with `@grame/faustwasm` and `libfaust-wasm` in Node, how our `dsp/*.lib` files are inlined, the JS-import allow-list, the latency probe), `scripts/facts.ts`, `scripts/licence.ts`.
- The engine: `engine/compile.ts` (effect units, `structureKey`, `valueChanges`), `node/faust.ts` (Node module loading), `host/browser/transport.ts` (browser module loading), `engine/modulation.ts` (`cableNode`), `engine/bay.ts`, `engine/core.ts` (taps).

## The task

### Stage 0: spike (stop and report if it fails)
In Node, compile one Faust program that contains two of our real modules (`drive` into `profilter`) in series, plus a `~` feedback loop through `delay` at gain 0.5 with a one-sample loop delay. Render 2 s of noise through it offline, and check that the output is finite and that both modules' parameters are reachable as `drive/<p>` and `flt/<p>`.
- Find the composition mechanism that works with this Faust version: `component()` with the sources on libfaust's virtual file system, `environment {}` wrapping, or prefixing each module's definitions. The build has no cross-file import, so it inlines our `.lib` files: reuse that code.
- Record the compile time.

### Stage 1: codegen
`packages/synth/src/canvas/faust.ts` (pure, no Node APIs): `canvasProgram(data, sources) → {code, params, ports, latency, licence}`.
- **Structure:**
  - Nodes in topological order. Parallel paths `<:` / `:>` (or explicit routing).
  - A crossover node's three outputs feed different branches.
  - A Mix node takes four inputs.
  - Backward edges become `~` with `@(d-1)` and the edge gain.
- **Per-node values, compiled in as sliders** so changing them never recompiles:
  - `x/bypass`: a 5 ms crossfade to the node's input;
  - `x/mix`: dry/wet;
  - `e/<edge>/gain` for every edge;
  - canvas `mix` and `out_gain`;
  - `solo`: an index, where 0 = off;
  - a hidden `tap`: an index over the wires, feeding an extra stereo **tap** output.
- **Latency:** align parallel branches through latent modules inside the program, with `@` from the descriptors' latencies. Report the program's latency.
- **Licence:** the union of the inner modules' descriptor licences.

### Stage 2: compile service
`packages/synth/src/node/canvas-compile.ts`.
- Compile with `libfaust-wasm`, then check the JS-import allow-list (the `powf` gotcha). Probe the latency with the build's impulse method.
- Cache by a hash of `(code, faust version)` in `$STUDIO_DATA/canvas/<hash>/` (`dsp`, `wasm` and `facts.json` with the parameters, ports, latency and licence).
- Server routes in `apps/server/src/canvas.ts`:
  - `POST /api/canvas/compile {song, address}` returns `{hash, facts}`.
  - `GET /api/canvas/:hash/module` returns the cached files. This is a read; the route never compiles.

### Stage 3: engine
- **Compile:** a canvas node with a compiled hash emits a normal `effect` unit of type `canvas:<hash>`. The page records the hash in node data `data.compiled = {hash}` through a quiet edit. Report the exact command you need from the coordinator rather than changing `commands.ts`.
- **Loading:** both loaders (`node/faust.ts` and `host/browser/transport.ts`) load `canvas:<hash>` modules dynamically.
  - While a new hash is compiling or loading, the previous program keeps playing.
  - With no hash at all, the canvas passes its input through: keep the stub for that case.
- **Parameters and cables:** inner node `x` parameter `p` is unit parameter `x/p`. `engine/modulation.ts` `cableNode` resolves a song cable to `cc1:x` as target unit `<owner>/cc1` with param `x/p`.
- **Macros:** the canvas params `macro1..8` expand to bay rows (`engine/bay.ts`) targeting `x/p` with min, max, curve and invert through `convert.ts`. Macros never recompile.
- **Taps:** the tap output feeds the existing analysis feed for the face's hover spectrum.
- **Offline render** (`node/render.ts`) compiles or loads from the cache.

### Tests
`packages/synth/test/chaincanvas-engine.test.ts`, offline:
- A canvas of drive into a filter renders equal, within float tolerance, to the same two effects as plain inserts.
- Parallel branch latency is aligned.
- A 1-sample loop at gain 0.95 stays finite over 60 s.
- `mix` 0 is bit-exact dry.
- Bypass, mix, solo and edge gain change values without changing `structureKey`.
- A song cable to `cc1:x` moves the parameter.
- A macro moves its targets.
- The compile cache hits on a second compile.

Never pin measured levels; compare against references rendered in the same test.

## Rules
- **Files you own:**
  - `packages/synth/src/canvas/**`;
  - `packages/synth/src/node/canvas-compile.ts`;
  - the canvas sections of `engine/compile.ts`, `node/faust.ts` and `host/browser/transport.ts`;
  - `engine/modulation.ts` (`cableNode` only);
  - `engine/bay.ts` (macro rows only);
  - `apps/server/src/canvas.ts` plus its mount line in `app.ts`;
  - tests for all of these;
  - a new LABS section at the end;
  - `docs/workers/reports/cc-engine.md`.
- **Dependencies:** if `@creation-studio/synth` must depend on `@grame/faustwasm` at runtime (it's a dev dependency of synth-dsp today), stop and ask. The coordinator changes package.json files and the lockfile.
- **Never:** the schema, `commands.ts`, `validate.ts`, `routing.ts`, the descriptor, the faces.
- No browser, no network, no spend.
- **Quality:** no broad try/catch, no success-shaped fallbacks, no `as any`.

## Gates
- `npm run typecheck`.
- `npx vitest run packages/synth/test/chaincanvas* packages/synth/test/a3b.test.ts packages/synth/test/bay* test/boundaries.test.ts apps/server/test/canvas*`.
- `npm run bundle -w @creation-studio/synth`.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/cc-engine.md`:
- Stage 0's result and the composition mechanism, with compile times.
- Done or Blocked per stage, the commits, gate numbers.
- The CPU of a compiled canvas vs the same effects as plain inserts (short run; the coordinator runs the full bench).
