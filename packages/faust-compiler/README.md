# @creation-studio/faust-compiler

The Faust compiler as a **separate helper process** (the user's choice, 2026-10-13: the compiler `@grame/faustwasm` is
LGPL-3.0; the shipped app runs it in its own process and never imports it). It turns a Chain Canvas's generated Faust program
into a WASM module and its facts.

- `src/protocol.ts`: the request and reply shapes (JSON lines on stdin and stdout); importing it is fine (types and zod only).
- `src/serve.ts`: the process. `node --import tsx <resolved path of @creation-studio/faust-compiler/serve>`. It loads libfaust once
  and compiles requests one at a time; the DSP build's rules apply (`-ftz 2`, the JS-import allow-list, parameter checks).
- Callers (`packages/synth/src/node/canvas-compile.ts`) spawn it, keep it warm, cache results by hash, and never block the server's
  event loop on a compile (a compile takes about 5 to 7 s, Stage 0 of lane CC-E, LABS).

Lane CC-E implements `protocol.ts` and `serve.ts`.
