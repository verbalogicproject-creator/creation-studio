# Follow-up from the coordinator (2026-10-13): Stage 0 accepted; continue Stages 1 to 3

Stage 0 is accepted. The composition with `environment {}` is exact (max error 0), with 2 % less CPU.

**The user decided** that the Faust compiler (`@grame/faustwasm`, LGPL-3.0) runs as a **separate helper process**, never imported by shipped code. The coordinator has merged master into your clone (commit 2975c2d) and run `npm install`. The new package `packages/faust-compiler` exists with the dependency; read its `package.json` and `README.md`. Your clone's earlier work is committed (2d83b0a); continue from it.

**Changes to your brief:**
- **Do not** add `@grame/faustwasm` to `packages/synth`.
- **Implement the compiler process in `packages/faust-compiler/src/`** (you own that folder):
  - `protocol.ts`: zod request and reply shapes. The request carries `id`, `name`, `code`, and options such as `-ftz 2`. The reply carries `id`, the wasm as a file path in the cache folder, the UI/parameter JSON, the function imports, inputs and outputs, and a plain-word `error` when it fails.
  - `serve.ts`: JSON lines on stdin and stdout. libfaust loads once and stays warm, and requests are handled one at a time. It applies the build's rules: `-ftz 2`, the JS-import allow-list check, and the parameter metadata check. Move the reusable pieces out of `synth-dsp/scripts`, or re-implement them inside `faust-compiler`; synth-dsp scripts can import from it.
- **`packages/synth/src/node/canvas-compile.ts`** spawns that process (resolve `@creation-studio/faust-compiler/serve`, run with `node --import tsx`), keeps it warm, caches by hash in `$STUDIO_DATA/canvas/<hash>/`, and never blocks the event loop.
  - The synth package may import only `@creation-studio/faust-compiler/protocol` (types and zod).
  - Declare `"@creation-studio/faust-compiler": "*"` in `packages/synth/package.json`. That one line is allowed for you. The lockfile needs no change for a workspace link; if it does, say so and the coordinator updates it.
- **Compile time is 5–7 s,** so the compile must stay asynchronous: the previous program keeps playing until the new one is ready. Also try compiler options that cut the time (an `-O` level, or checking whether the `environment` wrapping inflates the compile), and report what you find.
- **The face (lane CC-F, merged) already sends these:**
  - a hidden **`tap`** parameter: an index, 1-based over `graph.edges` in stored order, 0 = off. Use the same meaning, or tell me exactly what to change.
  - **inner node faces** address inner nodes with `NodeAddress.canvas`. Report how `engineTargetOf` in `apps/web/src/pages/Synth/pluginbridge.ts` (coordinator-owned) must map to your unit and parameter names (`<owner>/<canvas>` with param `x/p`). The coordinator makes that change.
- **Files you now own:** add `packages/faust-compiler/src/**` and its tests, and that one line in `packages/synth/package.json`. Everything else in the brief stands.

Continue with Stages 1, 2 and 3 as the brief says, and update `docs/workers/reports/cc-engine.md`.
