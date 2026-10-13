# CC-E: Chain Canvas Faust engine — 2026-10-13

Checkout `../cs-cc-engine`, branch `codex/cc-engine`. Stage 0 was accepted and committed by the coordinator (`2d83b0a`); the separate-process foundation arrived in `2975c2d` / `46947bc`. The continuation is **uncommitted**. No push, network, browser, spending, `.env` change, schema/command/validator/routing/descriptor/face edit, or full test suite.

## Stage status

| Stage | Status | Result |
| --- | --- | --- |
| 0 | **Done, accepted** | `environment {}` composition; real Drive → Pro Filter with Delay feedback; 2 s finite noise; all native parameters reachable. Serial maximum sample error 0 against plain inserts. |
| 1 | **Done** | Pure codegen in `canvas/faust.ts`, with source helpers, graph planning and live retention. Serial/parallel graphs, crossover outputs, four Mix inputs, sample feedback, controls, latency and licence union. |
| 2 | **Done** | Separate warm compiler process, JSON-line protocol, import/parameter checks, main-output impulse probe, async IPC client, content-addressed cache and POST/cached GET routes. |
| 3 | **Engine and Node paths done; coordinator handover required** | Normal `canvas:<hash>` effect units, both dynamic loaders, retained old programs, inner cable mapping, converter macro rows, wire tap output and async offline preparation/render. The page compile/quiet-edit, face mappings, clock-window writes and existing export callers remain coordinator-owned; see exact hooks below. **End-to-end DAW use is not complete yet.** |

## Implementation contracts

- `canvasProgram(data, sources)` has no Node/DOM APIs. It emits one Faust program with **2 inputs and 4 outputs**: main L/R, then wire-tap L/R. Actual module sources are expanded with the DSP build's local-library rule and isolated in environments. The same module definition is reused for multiple instances under different UI groups. Original author/licence/version declarations survive as comments.
- Values, positions and macro mappings do not alter generated code. Native controls and canvas controls are sliders. Host values come from `canvasValues`; source defaults are not song settings. Per-node bypass/mix and global mix use a finite Faust sample-counter ramp, initialized to the current value on the first sample; bypass reaches its exact endpoint after 240 samples at 48 kHz.
- **Name collision:** native effects already have `mix` and sometimes `bypass`. Canvas wrapper controls use `x/mix` and `x/bypass`; those two native controls use **`x/params/mix` and `x/params/bypass`**. Other native parameters use `x/p`. Song addresses/preset parameter IDs remain original; cable and macro resolution apply the alias. This exception needs the page mapping below.
- Missing or identical inputs can make Faust remove native controls (observed with Mix levels 2–4). Distinct hidden zero anchors prevent that simplification. They initialize to zero, are excluded from module parameter targets and specs, and cannot be changed by song values/cables/macros. Native math/source stays intact. Adding zero can normalize a signed zero within a wet node; the global dry endpoint is separately checked bit-exact.
- Backward wires use `~` and `@(d-1)` with gain constrained to 0.95. Forward intentional delays keep their meaning. Scheduling shadows prevent the shared planner mistaking a terminal forward delay for feedback; shadows never enter DSP. No block feedback rings occur inside a canvas.
- Branches, per-node dry paths, solo points and nonzero global dry/wet share the fixed descriptor timeline. The reported latency covers every solo point. Intentional edge delay is an effect and is excluded from compensation; the impulse `firstSound` remains recorded separately. Probe parameters put inner wrapper mixes at zero, keep global mix at one, and disable solo/tap. Only main outputs count, so an early tap cannot falsify latency.
- **Global mix exactly zero is an explicit undelayed dry bypass**, as requested, at neutral output gain. Nonzero dry/wet is aligned. At the end of a fade to zero that dry bypass changes the timeline; this is not a claim of fixed latency or an ear-verified transition at that endpoint.
- `tap` is exactly the face's **1-based index over stored `graph.edges`**, 0 off. It observes the wire after gain, intentional delay and alignment (feedback after its recursive delay). The extra stereo output feeds an ordinary transparent Utility effect under **`<owner>/<canvas>/tap`**, which existing four-lease `tapAudio`/analysis infrastructure can watch. It never feeds the audible graph.
- Macros always exist as `macro1..8` sliders and expand into engine bay rows with `mode: set`, min/max/curve/invert through `convert.ts`. Canvas mappings are engine-owned even before the page's legacy control-node handover. Cabled macro values are resolved before their mapping rows in the same bay tick. A raw parameter event after a block's tick reaches mapped targets at the next block edge, like other bay sources.
- Before the first hash, the original pass-through stub remains. A saved unavailable hash is an explicit error. Browser updates wait for module loading; a failed load keeps the previous engine. `retainCanvasPrograms` keeps old canvas data during pending structural edits/preset replacements, including a preset that drops its hash, until a new hash is loaded. Parent mix/output/macros and value-only edits remain live. The view song is not mutated.

## Compiler process and cache

`packages/faust-compiler/src/protocol.ts` contains only zod/types. `serve.ts` alone imports `@grame/faustwasm` and libfaust. It loads once and handles JSON lines sequentially. It enforces `-ftz 2`, checks function imports against the union of actual descriptor allow-lists plus the canvas's control-rate output gain, verifies UI defaults/min/max write-read and offsets, and probes the main-output impulse at the DSP build's -140 dBFS threshold.

The app imports **only** `@creation-studio/faust-compiler/protocol`; it resolves `/serve` as an executable path and spawns `node --import tsx`. Requests, filesystem access and replies are asynchronous. Compiler version is cached in the IPC client, so a cached request need not wait behind a different compilation. Identical concurrent builds share one promise; other processes publishing the same hash are checked. A complete temporary directory is atomically published at `$STUDIO_DATA/canvas/<sha256(code, Faust version)>/` with:

- `program.dsp`
- `program.wasm` (shared-memory variant, one effect instance)
- `dsp-meta.json`
- `facts.json` (parameters, ports, latency/probe result, licence constituents/attribution, version, imports, compile time, stored node/edge indices)

Corrupt/incomplete cache entries fail explicitly. GET never compiles or repairs. The installed-WAM catalogue looks up canvas types lazily instead of enumerating ephemeral cache builds, which keeps the existing render identity's installed-module scan working.

**Worker sandbox IPC finding:** ordinary Node `stdio: "pipe"` socketpairs caused even a trivial spawned Node script to exit 0 without executing. Inherited/numeric stdio executed correctly. The client therefore uses private POSIX FIFOs on fd 0/1 and a diagnostic file on fd 2, with separate child-writer/parent-reader descriptions (otherwise Node can make the parent's reader blocking). Replies are read asynchronously with a 10 ms nonblocking poll. No socket/network is used. This requires POSIX `mkfifo` on the current Ubuntu host; Windows portability is unverified. The idle helper closes after 15 s; explicit close terminates only its owned PID and removes its own IPC files. Tests close all helpers.

## Routes and offline entrypoints

Mounted behind the existing `/api` guards:

- `POST /api/canvas/compile {song, address}` → `{hash, facts}`. The server never mutates the song.
- `GET /api/canvas/:hash/module` → cached manifest/facts and file URLs.
- `GET /api/canvas/:hash/module/{program.wasm,program.dsp,dsp-meta.json,facts.json,descriptor.json}` → cached files. Hashes and filenames are strictly constrained. WASM has the streaming-compatible MIME type.

Both loaders use the same descriptor builder. No fabricated measured CPU is written: the cached descriptor marks cost **unmeasured**, with no `percentOfCore` value.

Exported through the existing `@creation-studio/synth/node` faust facade:

```ts
const prepared = await prepareCanvasSong(song); // current structure, cache or compile; original unchanged
const result = await renderCanvasSongToFile(song, file, options);
```

The wrapper prepares first and then invokes the existing synchronous render loop. `renderSongToFile` itself can load already-recorded hashes, but **existing CLI/job callers still need to switch to the async wrapper** for no-hash/stale-structure songs. `node/render.ts` and those callers were outside this lane's ownership.

## Compile time / options

Stage 0: compiler initialization 46.47 ms; real Drive → Pro Filter + Delay feedback 7,167.06 ms; serial composition 4,768.81 ms; bare one-sample recurrence 18.21 ms (Faust **2.89.2**, package **0.18.5**).

The complete two-node controlled canvas takes considerably longer: **17,904.17 ms** in the final measured run. The earlier option run, before zero-anchor retention, measured:

| Trial | Compile time | Maximum sample error vs reference |
| --- | ---: | ---: |
| Normal environments | 18,242.04 ms | — |
| `-O0` | 18,262.88 ms | 0 |
| `-O1` | 17,907.38 ms | 0 |
| `-mcd 0` | 18,267.99 ms | 0 |
| Prefix/flat definitions instead of environments | 18,093.42 ms | 0 |

`-O0` and `-O1` are **absent from the effective `compile_options`**, which stayed at the normal flags: these did not activate an optimization level. `-mcd 0` did change the effective sharing option but gave no useful speedup. Flat definitions also gave no useful improvement, so environment wrapping is not the observed bottleneck. The flat experiment preserved quoted UI labels/comments and compared fresh renders; it was not promoted to production. No claim of a 5–7 s final compile. The async design is necessary: 14,332 main-process 5 ms timer callbacks ran during option trials while the helper compiled.

Raw diagnostic artifacts: `/tmp/cc-engine-completion.json` (options), `/tmp/cc-engine-final-cpu.json` (final CPU/current compile). Reproduce the short measurement with `CC_E_ENGINE_REPORT=<temp-file> CC_E_CPU_ONLY=1 npx vitest run packages/synth/test/chaincanvas-engine.test.ts`; omit CPU_ONLY to repeat option experiments.

## CPU

Final full canvas, including the tap Utility: EngineCore, one held Psy Bass note minus that note alone, 48 kHz / 128 frames, 2 s warm-up, three alternating 3 s runs, median:

| Processing | % of one PC core | Runs |
| --- | ---: | --- |
| Full compiled Drive → Pro Filter canvas | **5.318%** | 5.724, 5.282, 5.318 |
| Same effects as plain inserts | **5.051%** | 5.078, 5.035, 5.051 |

About **5.3% overhead** in this short run. Earlier short runs ranged around 5–8% overhead. Stage 0's simpler control-free serial prototype measured 4.861% vs 4.970%, about 2.2% lower; that is not the completed canvas result. These are noisy PC smoke measurements, **not phone units or CPU qualification**. No public descriptor CPU changed. The coordinator runs the full calibrated bench; the static `descriptorBudget` also needs to look up the active `canvas:<hash>` cost rather than the native container's zero estimate.

## Exact coordinator handover

1. **Package lock:** the allowed synth dependency line `"@creation-studio/faust-compiler": "*"` is added. The workspace link already exists, but `package-lock.json`'s `packages/synth.dependencies` lacks this edge. **Coordinator must update the lockfile.** No lockfile change was made here.
2. **Compile orchestration:** export pure `canvasStructureKey` (and optionally `canvasParam`) through synth's browser-safe root facade. On initial load/structural changes, POST a snapshot, keep the old hash, and accept the result only when that fingerprint still matches. Values/positions/macros do not require POST. The server returns data; the page edits the song.
3. **Quiet command, not found / not implemented:**

   ```ts
   {
     op: "set_canvas_compiled",
     address: { owner: { kind: "channel", id: "lead" }, patch: "inserts", node: "cc1" },
     hash: "<64 lowercase hexadecimal characters>"
   }
   ```

   Merge only `state.data.compiled = {hash}` into the current outer canvas; preserve current graph, parameters and other data. Submit via a quiet envelope (`source: agent`, no undo entry). The coordinator owns `commands.ts` and the store. The browser loader already retains the old program during loading.
4. **`engineTargetOf`**, before its instrument/insert branches, for `address.canvas`:

   ```ts
   const owner = a.owner.kind === "master" ? "master" : a.owner.id;
   const native = param === "mix" || param === "bypass" ? `params/${param}` : param;
   return {
     target: { kind: "insert", owner, node: a.canvas, param: `${a.node}/${native}` },
     key: `${owner}/${a.canvas}`
   };
   ```

   Use the raw persisted cable address `node: "cc1:x", param: "p"` in the catalogue/menu/cable counting, while runtime bind/readback uses `lead/cc1` with `x/p` (or the native mix/bypass aliases). `cablesOn` currently ignores `a.canvas` too; update that comparison.
5. **Hover:** the face's tap index already matches. The native chaincanvas descriptor currently has **no `tap` parameter** (not found), so its host's `tapable` guard remains false. Add/overlay hidden `tap` from compiled facts. Its `analysis.watch()` must watch **`<owner>/<canvas>/tap`**, preferably through `engine.tap(key, "post")` for the existing four-lease limit; the current bridge watches the main canvas output. No face edit is needed for edge indices.
6. **Clock:** compile initializes every `x/bpm` to the song's first BPM. `songEvents` currently tests `TEMPO_SYNCED.has(u.type)`, so it will not send window/tempo/seek writes to `canvas:<hash>`. Coordinator must enumerate the composite unit's `/bpm` and `/beat` parameters and send the existing clock events to those names. Apply the same mapping in the light-monitor initial tempo writes. **Tempo ramps/changes and beat-sync seeks inside a canvas remain incomplete until this hook lands.** `events.ts` was not owned.
7. **Export callers / budget:** await `renderCanvasSongToFile` in existing jobs/CLI render paths. Use active canvas hashes in descriptor budget lookup; keep cost unknown until calibrated. Regenerated runtime bundles are included because the engine/transport entrypoints changed.

## Verification and limits

- `npm run typecheck`: **Pass**, exit 0.
- Requested focused command, plus `packages/faust-compiler/test/*`: **Pass**, **9 files / 136 tests**, **40.48 s**, exit 0. This run also produced the final CPU report.
- `npm run bundle -w @creation-studio/synth`: **Pass**, four runtime bundles. Regenerated after the final source edits; generated files are included.
- `git diff --check`: **Pass**.
- Sellable audit: `npm run studio -- licence-audit --profile sellable` was denied because tsx CLI tries to open an IPC socket (`listen EPERM`). The one alternate invocation, `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` with disposable STUDIO_DATA, **passed**: 39 modules / 160 production dependencies, nothing GPL/AGPL in the sellable profile. The helper's LGPL dependency is reported explicitly by that audit.

Contracts include fresh reference renders for real Drive/filter equality, three crossover outputs/four Mix inputs, disconnected Mix controls, parallel/forward-delay alignment, a 60 s 0.95 one-sample loop, exact dry endpoint (signed zero), 5 ms bypass, unchanged source/structure for value edits, actual cable movement from a different initial value, macro conversion/movement, wire tap output, old-program retention, immutable offline preparation/render, cache hit/deduplication, corrupt cache rejection, helper recovery after errors and cached GET without compiling.

**No browser/live/ear verification, no coordinator server started: not yet safe to test the DAW face end to end.** No claim that the page hooks or tempo-window/export-callsite integration already exist. Offline engine audio evidence: `/tmp/cc-engine-audition/canvas.wav` and `plain-inserts.wav`, an Acid melody (not a bass) through Drive/filter. Both are byte-equal and finite: 127,448 stereo frames at 48 kHz (2.655 s), peak -8.689 dBFS. They remain unheard. The coordinator can copy them to Downloads; the sandbox cannot write Downloads. All helper/test commands are closed when work finishes.

## Suggested continuation commits (not made)

1. `Implement Chain Canvas Faust graph codegen and value contracts — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `Compile canvases through a warm separate Faust helper and atomic cache — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `Load canvas effects and route inner cables macros and analysis taps — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
4. `Verify canvas engine contracts and document coordinator integration hooks — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
