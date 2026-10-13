# CC-E: Chain Canvas Faust engine — 2026-10-13

Branch: `codex/cc-engine`; checkout: `../cs-cc-engine`. Work is uncommitted. No browser, network, spending, server, package changes, or foundation edits.

## Stage status

| Stage | Status | Evidence / remaining work |
| --- | --- | --- |
| 0: composition spike | **Done** | Real Drive → Pro Filter, with real Delay in a stereo `~` feedback path at gain 0.5. Two seconds of deterministic noise render finite and non-silent. All 12 Drive and 15 Pro Filter parameters have the requested names and accept min/max writes. Changing either node's processing parameter changes the rendered signal; changing the Delay return changes it too. |
| 1: graph codegen | **Blocked** | Only the reusable pure source-inlining/environment helpers are implemented. `canvasProgram`, routing, controls, alignment, ports and licence facts are not implemented. Stopped at the explicit runtime-dependency gate below. |
| 2: compile service/cache/routes | **Blocked** | Needs the coordinator's dependency change. No compile service, cache or routes have been added. |
| 3: engine integration | **Blocked** | No dynamic modules, cable resolution, macro rows, hover taps, value changes, compile swaps or offline-song integration have been implemented. The foundation pass-through remains. |

## Stage 0 mechanism and measurements

`packages/synth/src/canvas/source.ts` expands local `.lib` imports with the same rule as `packages/synth-dsp/scripts/build.ts`, leaving `stdfaust.lib` to the compiler. Each expanded module is enclosed in a distinct Faust `environment { ... }`; standalone `declare` lines are removed from that enclosure. The module's `process` is grouped with `vgroup("drive", drv.process)` or `vgroup("flt", flt.process)`. Definitions from the modules and their libraries stay isolated, and Faust UI paths become `drive/<parameter>` and `flt/<parameter>`.

The actual feedback spike is:

```faust
forward(a,b,L,R) = (L+a,R+b)
  : vgroup("drive", drv.process)
  : vgroup("flt", flt.process);
process = forward ~ (vgroup("echo", echo.process)
  : (*(0.5),*(0.5)) : (@(0),@(0)));
```

`~` supplies one sample itself, so an edge's requested delay `d` needs `@(d-1)`. This is independently checked against the exact impulse recurrence `0.5^n` in a bare stereo one-sample loop. The real Delay module also has its own musical echo time; **the real-module spike's entire loop is not a one-sample echo**. Its feedback *edge* adds one sample. No component/VFS or definition-prefix alternative was needed.

The test invokes installed `@grame/faustwasm` 0.18.5 with `libfaust-wasm`, compiler version **2.89.2**, and `-ftz 2`. Like the DSP build's shared-effect variant, it uses `createPolyDSPFactory` to generate a module importing `env.memory`, then instantiates it as one effect without a polyphonic allocator or mixer. The build's `openInstance`, `parameterList`, `checkParameters`, `functionImports` and `assertImports` are reused **in the test only**. Production source has no Node/compiler imports or cross-package source imports.

Measured run (`CC_E_SPIKE_REPORT=/tmp/cc-engine-stage0.json npx vitest run packages/synth/test/chaincanvas-spike.test.ts`):

| Operation | Time |
| --- | ---: |
| Compiler initialization | 46.47 ms |
| Drive → Pro Filter + Delay feedback compilation | 7,167.06 ms |
| Bare one-sample recurrence compilation | 18.21 ms |
| Drive → Pro Filter serial compilation | 4,768.81 ms |

The feedback program has two inputs, two outputs and 35 parameters: `drive/*` (12), `flt/*` (15), `echo/*` (8). It renders 96,000 stereo frames at 48 kHz. Function imports are `_expf`, `_powf`, `_tanf`; all pass the union of the three existing module allow-lists. All compiled parameter metadata passes the build's write/read check. Descriptor licences for these three modules are all `LicenseRef-STK-4.3`; no canvas licence facts are claimed yet.

The serial composition and the same committed standalone WASM modules render the same two seconds of noise with **maximum sample error 0** in this run; the test allows `1e-5`. Values are compared to freshly rendered references, with no measured-level golden.

## Short CPU comparison

This measures the **serial composition prototype**, not the unfinished graph compiler or canvas wrapper. Same `EngineCore` runner as `scripts/measure.ts`: 48 kHz, 128 frames, one held Psy Bass note, baseline note alone subtracted; 2 s warm-up, three alternating 3 s runs, median.

| Processing | Percent of one PC core | Runs |
| --- | ---: | --- |
| One compiled Drive → Pro Filter program | 4.861% | 4.856, 4.867, 4.861 |
| Same modules as two plain inserts | 4.970% | 4.970, 4.966, 5.048 |

About 2.2% lower processing cost in this short run. This is a smoke measurement, not CPU qualification, a phone-core result, or a prediction for canvas controls/taps. No descriptor CPU was changed. The coordinator runs the full canvas bench after implementation.

## Named blocker: declared Faust runtime dependency

The brief explicitly says: **“if `@creation-studio/synth` must depend on `@grame/faustwasm` at runtime … stop and ask. The coordinator changes package.json files and the lockfile.”**

`packages/synth/package.json` has no such dependency. `packages/synth-dsp/package.json` declares `@grame/faustwasm: "0.18.5"` only in `devDependencies`. Its exports are equations/tables, with no compiler service export. The server-side service needs the compiler implementation plus `libfaust-wasm` JS/WASM/data at runtime; using today's hoisted dev installation would leave that requirement undeclared. The spike uses this existing installation only as a development test. No production import was introduced to bypass the gate.

**Coordinator action requested:** add `"@grame/faustwasm": "0.18.5"` to synth's `dependencies` and update the lockfile. Before mounting the future route, expose the future service through `@creation-studio/synth/node` (a re-export in `packages/synth/src/node/index.ts`, outside this lane's ownership); do not import synth source from the server by relative path.

## Quiet-edit command requested from the coordinator

A node-data-only command and `commitQuiet` were **not found** in the current command/store interfaces. The existing primitive can replace an owner's entire inserts patch, but an asynchronous compile result should merge only the compiled hash into the current node.

Proposed coordinator-owned command, **not implemented**:

```ts
{
  op: "set_canvas_compiled",
  address: { owner: { kind: "channel", id: "lead" }, patch: "inserts", node: "cc1" },
  hash: "<64 lowercase hexadecimal characters>"
}
```

It must resolve an outer Chain Canvas node (no `address.canvas`), preserve current node state/data/graph, and merge `state.data.compiled = { hash }`. The face/page should submit it through a quiet envelope (`source: "agent"`, no undo entry), only if the compile request still corresponds to the canvas's current structure. A bus or master uses the corresponding owner address. Keep the previous compiled hash during compilation/failure; publish a new hash only after the compiled module is ready. This is the integration contract needed for Stage 3, not a claim that this behavior exists.

## Gates

| Gate | Result |
| --- | --- |
| `npm run typecheck` | **Pass**, exit 0 |
| `npx vitest run packages/synth/test/chaincanvas* packages/synth/test/a3b.test.ts packages/synth/test/bay* test/boundaries.test.ts apps/server/test/canvas*` | **Pass**, 6 files, 112 tests, 16.95 s, exit 0 |
| `npm run bundle -w @creation-studio/synth` | **Pass**, four runtime bundles, exit 0 |

The separate measured spike run passed 5 tests in one file (15.12 s). Server `canvas*` tests are **not found** because Stage 2 is blocked. The 112 passing tests do not cover the unimplemented Stage 1–3 acceptance criteria.

Bundling exposed a pre-existing foundation freshness mismatch in `synth-core.js`: the committed bundle lacks the new canvas validation exception for one-sample feedback. Since this lane changes no runtime entrypoint or foundation, the generated-only change was restored to its original checkout contents. **Coordinator should regenerate the runtime after merging the foundation**; the browser's committed bundle cannot yet validate those one-sample loops. No browser or hand-testing readiness is claimed. All commands have finished; nothing is left running.

## Suggested commits (not made)

1. `Prove Faust composition of Chain Canvas modules and sample feedback — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
   - `packages/synth/src/canvas/source.ts`
   - `packages/synth/test/chaincanvas-spike.test.ts`
2. `Record CC-E spike evidence and runtime dependency blocker — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
   - `LABS.md` §110
   - `docs/workers/reports/cc-engine.md`
