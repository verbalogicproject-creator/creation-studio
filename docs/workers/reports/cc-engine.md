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

## Hybrid (2026-10-13, supersedes the whole-canvas runtime above)

The coordinator's decision in `d365837` arrived through merge `48a5009`. This edit remains **uncommitted**. No compiler dependency, schema, command, routing verb, validator, descriptor or face was edited. The helper and content cache remain; playback now compiles only tight feedback components.

| Stage | Status | Hybrid result |
| --- | --- | --- |
| 0 | Done, accepted | Historical real-module composition and timings above remain valid. |
| 1 | Done | Pure Tarjan SCC analysis, stable loop identities/fingerprints, component extraction, ordinary graph expansion and prebuilt Faust control Blend. Existing `environment {}` codegen serves individual loops. |
| 2 | Done | One POST per canvas prepares every supported tight SCC, serially in the warm helper. Ordinary canvases invoke no compiler. Existing version/content cache, checks and cached GET stay intact. |
| 3 | Done within owned files | Inline/loop parameter targets, converter macros, value-only controls, wire taps, clocks, browser loading, async export callers and offline preparation. Validator warning patch below is coordinator-owned. |
| CPU fast path | Done, short-run target met | Approved neutral routing reduces effect overhead to within measurement noise (−0.52% in the final same-session smoke). Full qualification remains with the coordinator; see CPU fast path below. |

### Playback and controls

- An ordinary inner node is `<owner>/<canvas>:x`, using the installed module and native parameter `p`. Original inner edges keep `<canvas>:e`; the canvas's ends join its outer wires. Parallel branches, all crossover outputs and four-input Mix retain the graph engine's port routing and latency compensation. Inner external keys also contribute owner dependencies before graph building, and receive the ordinary `key_on` write.
- A cyclic SCC containing an explicit delay between 1 and 127 samples is tight. Exactly one incoming and one outgoing audio wire is supported. An external sidechain key is an additional entrance and therefore uses fallback. The loop unit is `<owner>/<canvas>:loop:<length>:<node>[:<length>:<node>...]`, sorted by member id. Colons in synthetic ids prevent collisions with persisted inner ids.
- The loop key is its canonical structural JSON: member modules/versions and internal wires/ports/delays, plus its entry/exit ports. External nodes and boundary wire identities/gains are excluded. Changing nodes or wiring elsewhere never changes the loop fingerprint or requests a compile. Bypass, mix, solo, parameter values, gains, macros and geometry also leave it unchanged.
- A missing/pending/failed program runs its installed nodes with every sub-block delayed wire in that SCC raised to 128. It uses the existing ring/soft-clip guard. The guard gain is fixed, with the requested gain applied in a strip, so gain changes do not rebuild the ring. Ordinary non-canvas ring behavior is preserved.
- A ready component is one `canvas:<hash>` effect, with stereo main/tap outputs. Its native parameter is `x/p`; native `mix` and `bypass` retain the earlier collision aliases `x/params/mix` and `x/params/bypass`. Loop values are taken from the current graph, independently of its cached source.
- Node Blends, edge gain strips and every solo route always exist. Node mix uses `<owner>/<canvas>:x:mix`; secondary outputs have a Blend per port. All solo strips remain wired and change mute values. This keeps `structureKey` stable, including outer-canvas bypass and loop fallback gain changes. Bypass/mix use a finite 5 ms Faust fade with an exact endpoint.
- **Control implementation choice:** the installed Blend cannot select an undelayed dry endpoint separately from its latency-aligned dry input. The canvas uses a small prebuilt Faust Blend with three stereo inputs (raw dry, aligned dry, wet). Canvas output gain is in this Faust control, rather than an additional strip, preserving the exact dry endpoint through latent Drive and keeping the face's `out_gain` name. All audio arithmetic stays in Faust. Solo/edge routing uses existing strips. The exact raw endpoint changes the timeline while reported latency/export trimming retains the wet timeline; that endpoint transition is not a claim of seamless fixed-latency playback. This control is built once, never compiled during playback.
- `canvas/blend.dsp` and its generated `blend.ts` are reproducible with `node --import tsx packages/synth/src/canvas/build-blend.ts`. The helper checks imports/metadata and probes its raw-dry impulse. Final build: Faust **2.89.2**, **36.80 ms**, **3,157 bytes** shared-memory WASM. Own-source attribution remains `LicenseRef-Creation-Studio-Original`; notices for `ba.db2linear`, `ma.SR` and `pl.SR` are retained from Utility's descriptor, with the Faust compiled-code exception. No project licence was newly chosen.

### Compile route and quiet command

`POST /api/canvas/compile {song,address}` now returns:

```ts
{
  loops: [{ id, key, hash, facts }],
  warnings: string[],
  errors: [{ id, key, error: string }]
}
```

It processes all supported SCCs in that canvas, with a separate cached program per SCC. Empty/ordinary canvases return empty arrays without starting libfaust. Unsupported SCCs return the exact warning `a loop shorter than 128 samples needs one way in and one way out`; no helper request is made for them. Individual compiler failures are explicit `errors`, while successful sibling loops can still be recorded. A helper exit/abort is a typed compile error. Cached GET never compiles and retains its original file URLs.

**No required routing command change:** to remain compatible with the coordinator's current `set_canvas_compiled`, the page sends its existing `{address,hash,structure}` shape. `hash` is the first successful loop hash; `structure` now holds a JSON manifest:

```ts
JSON.stringify({
  fingerprint: canvasStructureKey(data),
  loops: { [loopStructuralKey]: cachedHash }
})
```

The engine reads that manifest, not the legacy top-level whole-canvas hash. It also accepts `data.compiled = {loops: {[key]: hash}}`, used by offline preparation. A ready quiet-command manifest is preserved by preparation, avoiding gratuitous freeze/render identity changes. Old whole-canvas hashes are ignored and their graphs play inline.

If the coordinator prefers a direct map instead of the compatibility envelope, the exact coordinated follow-up is:

```diff
--- packages/synth/src/routing.ts
+++ packages/synth/src/routing.ts
@@ RoutingCommand variant
- z.object({ op: z.literal("set_canvas_compiled"), address: NodeAddress, hash: z.string().regex(/^[a-f0-9]{64}$/), structure: z.string().max(200_000) }),
+ z.object({ op: z.literal("set_canvas_compiled"), address: NodeAddress, loops: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)), structure: z.string().max(200_000) }),
@@ set_canvas_compiled data
- compiled: { hash: c.hash, structure: c.structure }
+ compiled: { loops: c.loops, structure: c.structure }
```

Then change the page's quiet command to `{op:"set_canvas_compiled",address,loops:Object.fromEntries(body.loops.map(l=>[l.key,l.hash])),structure}`. No schema/commands.ts change is needed for either representation. That optional patch was **not applied**.

The page debounces structural edits, requests each fingerprint once per mount, drops stale/unmounted replies, and reports errors/unsupported loops while fallback plays. It does not repeatedly requeue a failed structure on knob moves. Undo/presets retain matching loop hashes; changed SCCs use block fallback, while unrelated nodes follow the newest song immediately.

### Cables, macros, analysis and loading

- `canvasTarget` is shared by compiler/bay/page. `engineTargetOf` maps an inner address to its inline or compiled-loop key and native/prefixed parameter. Holds and applied-value reads use the resolved parameter too. Song cable counting keeps `cc:x`, and canvas macro mappings count for inner-face rings/readbacks.
- Eight parent macros are bay-owned parameter bases under `<owner>/<canvas>`, independent of WASM slider pruning. Mapping rows use the existing converter's min/max/curve/invert. A song cable into a macro resolves before that macro's inner mappings. Both inlined and looped targets are tested, including live macro events and a cable into a macro. Native readback of these virtual parent macro bases is not added to `core.ts`; inner target readback works.
- Face `tap` remains 1-based over stored `graph.edges`, 0 off. Inline hover watches the source's post-Blend unit (including its secondary output port), so it observes the actual mixed/bypassed wire source. An input wire uses the root's raw-dry pre tap. A compiled-loop wire sets the program's local tap index and watches `<owner>/<canvas>:<loopId>/tap`. Exit wires map to the synthetic loop output. No face edit was needed.
- Browser startup loads ordinary modules first and starts 128-sample fallback; saved loop modules load in the background. During a hash load the previous engine keeps playing. A failed loop module load reports an error and admits the fallback graph. The prebuilt Blend is sent to the audio worklet as **bytes**, following its existing Module-transfer gotcha.
- `canvasClockValues` writes retained `/bpm` and `/beat` controls at scheduled window starts/tempo changes, light-engine arm/updates and seeks. Inline effects keep their real types and existing clock hooks. Window/tempo writes are tested offline; browser behavior is unverified.
- Server export jobs and CLI export/loudness paths prepare loops asynchronously before synchronous rendering and close their owned helper. `renderPreparedSongToFile` is the async wrapper; `renderCanvasSongToFile` remains its compatibility entrypoint. Ordinary canvas data is unchanged by preparation, and current frozen channels skip their hidden source graphs entirely. Compiler failure is explicit for offline export. Freeze refuses a pending loop if preparation would change its captured source hash; wait for the page's quiet compile before freezing. General preparation inside `freeze.ts` remains outside this lane.
- Descriptor CPU budget is marked unavailable for canvases, rather than showing the native container's zero estimate as its inner graph's cost. Measured render CPU remains available. Full budget attribution/phone qualification is not claimed.

### Coordinator validator patch (required for a persisted validation warning)

The route/page already show the warning and the engine applies 128-sample fallback. `validate.ts` is untouched. Add this to its imports and `canvasChecks`, after successful `ChainCanvasData.safeParse`:

```ts
import { canvasLoops, TIGHT_LOOP_WARNING } from "./canvas/loops.ts";
// Inside canvasChecks:
for (const loop of canvasLoops(parsed.data)) {
  if (!loop.supported) warn(`${where}.graph`, TIGHT_LOOP_WARNING);
}
```

This is a warning, not a rejection; the existing one-sample permission and 0.95 gain cap remain. The old whole-canvas comment in that checker should also be updated by the coordinator.

### Evidence, gates and limitations

The old whole-canvas engine assertions were replaced where their behavior is superseded: uncompiled canvases play their modules, unavailable loop hashes use block fallback, unrelated edits play immediately, and POST compiles SCCs. The accepted Stage 0 tests and useful direct Faust codegen/helper/cache contracts remain.

Final focused checks include the requested gate plus helper, page orchestration/bridge and changed CLI tests: **12 files / 185 tests**, exit 0 in **27.20 s**. Typecheck, synth bundle (four regenerated runtime files), web build and `git diff --check` pass. The web build emits its existing large-chunk/dynamic-import warnings. The direct `node --import tsx` sellable audit passes **39 modules / 160 dependencies**; the separate helper's LGPL-3.0 dependency is reported, with nothing GPL/AGPL in the sellable profile. No full suite, browser, network, spend, push or commit.

The actual factory **Psy lead** preset (`public/presets/chaincanvas/psy-lead.json`) renders equal within float tolerance to its plain graph, with no compiler. The Acid melody audition files `/tmp/cc-hybrid-audition/canvas.wav` and `/tmp/cc-hybrid-audition/plain-inserts.wav` are **byte-equal**: 127,448 stereo frames at 48 kHz, 2.655 s, peak −16.111 dBFS in this run. Values are evidence, never test pins. They remain unheard; the writable sandbox excludes Downloads, so the coordinator must copy them there for listening.

The one-node Utility SCC compiled in **61–75 ms** across smoke runs. A real 3D Delay SCC also compiles and its clock test completes in about 5 s; no whole Drive/filter/delay program is requested. The 0.95 one-sample loop is finite over **60 s**, against a fresh render reference. Two separate SCCs are prepared by one request. Pending/missing/unsupported loops play, and bypass/mix/solo/edge/native/macro changes retain `structureKey` in inline, compiled and fallback cases.

**Original hybrid CPU smoke (superseded by the fast path below):** Faust/math of every installed effect is unchanged, but the permanent canvas controls have measurable cost. Using the build's warmed EngineCore runner, the factory chain behind one held Psy Bass note, 48 kHz/128, three alternating 2 s runs:

| PC core percent | Hybrid | Plain inserts |
| --- | ---: | ---: |
| Whole measured program, median | 11.121 | 10.218 |
| Effect increment after subtracting the same source program, median | 10.527 | 9.677 |

The original effect increment was about **8.8% higher** (0.850 percentage points of a PC core). Raw historical results: `/tmp/cc-hybrid-cpu-final.json`. The user subsequently approved the `core.ts` neutral routing change below. No descriptor CPU was changed.

### CPU fast path (approved follow-up, 2026-10-13)

**Done.** Neutral `canvas-blend` controls copy their selected stereo input when mix is exactly 1 (wet) or 0 (raw dry) and `out_gain` is exactly 0 dB. The first real computes initialize the Faust fade; the optimization waits at least the finite 5 ms fade plus two samples and enters at an absolute 128-frame block edge. It does not advance or rewrite the DSP's settled state. Moving a control cancels copying immediately, including an event inside a block, and resumes the existing Faust DSP/fade. Repeated writes of the same f32 slider do not restart the settling wait. Values never change the program or `structureKey`.

Canvas expansion tags only its own routing strips. Fully muted routes into a cleared buffer skip after every ramp settles, and their silent downstream routes skip too. A unity strip uses ordinary addition, preserving positive-zero normalization; successive sole copies of those canonical buffers reuse their span-local meter peaks. This avoids redundant sample scans while retaining strip meters, audio/strip taps, arbitrary sums and live gain/pan/mute/duck ramps. Delays still run and invalidate cached peaks/silence, so returning to dry uses current history. Neutral Blend output uses **copies**, keeping post taps and later in-place writers independent of its source. Faust sources/modules are unchanged; no sound equations moved to TypeScript.

`EngineCore` has an optional `{canvasFastPath:false}` third constructor argument for reference tests/measurement. Production defaults to enabled; ordinary programs and the reference path do not collect routing metadata. `stats.canvasCopies`, `canvasComputes` and `canvasMuted` expose the enabled optimization's executions. No schema, commands, page, compiler helper or dependency changes were required.

**Bit-exact evidence:** factory-chain neutral mixes 0/1, post-Blend taps and meters equal the unoptimized core as float bytes. Mix moves, mid-block reversals, output-gain changes and solo mute ramps also equal that reference throughout the render. Additional tests cover 44.1/48/96 kHz, partial render chunks, subnormal samples, later in-place writes, live edge levels, duck/pan/mute ramps, arbitrary sums and strip taps. Existing no-compile factory rendering, latency, feedback, cable/macro, solo and stable-structure tests remain passing.

**Same-session CPU smoke:** unchanged factory Psy lead graph behind a held Psy Bass note, EngineCore at 48 kHz/128, Node 22.23.3 on this PC. Each core warms with 2 s of audio. Five alternating 2 s measurements compare optimized canvas, plain inserts and the same canvas with optimization disabled, subtracting the same source program beside each run. Five repetitions include the prior implementation as a control and reduce the three-run method's noise; this remains a short run rather than phone qualification.

| PC core percent, median | Fast canvas | Plain inserts | Canvas with fast path disabled |
| --- | ---: | ---: | ---: |
| Whole measured program | 10.904 | 10.875 | Not separately recorded |
| Effect increment after source subtraction | 10.191 | 10.245 | 11.234 |

The final effect overhead is **−0.52%** (−0.054 PC-core percentage points), effectively equal within short-run noise; whole-program overhead is **+0.26%**. The disabled canvas's effect overhead is **+9.66%** in the same session. The immediately preceding completed optimization smoke was likewise within noise (−0.19% effect overhead). The requested **under-2% short-run target is met**, with full qualification left to the coordinator. Early Blend-only routing still measured about 9% extra; unity routing without peak reuse measured about 2.6–3.8%, which motivated the final meter-cache optimization. No measured level or CPU figure is a test pin.

Raw final runs: `/tmp/cc-fast-cpu-final.json`. Reproduce:

```sh
CC_E_HYBRID_REPORT=/tmp/report.json npx vitest run packages/synth/test/chaincanvas-engine.test.ts -t 'records hybrid versus'
```

**Final gates:** `npm run typecheck` exit 0; focused gate **13 files / 192 tests**, exit 0 in **34.54 s**; `npm run bundle -w @creation-studio/synth` exit 0, regenerating four runtime files; `npm run build` exit 0, with existing chunk-size/dynamic-import warnings; `git diff --check` exit 0. The focused command includes the requested Chain Canvas/A3b/bay/boundary/server masks plus the helper, page bridge/orchestration and CLI export contracts from the prior hybrid gate. No full suite, browser, network, spend, commit or push. All worker-started helper/test/build processes completed and closed at handover.

**Proposed commits for this follow-up (not made):**

1. `Skip settled canvas controls and reuse neutral routing peaks — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `Verify canvas routing nulls transitions and CPU and regenerate runtimes — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`


**Readiness:** source/runtime/web builds are ready for coordinator review. No server was started and no browser/live/hardware or ear check was run, so this is not a claim that the DAW is safe to test in a running session. All worker-owned helpers and test/build processes are closed at handover.

### Suggested hybrid commits (not made)

1. `Inline Chain Canvas graphs and compile tight feedback components — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `Route hybrid canvas controls taps clocks and async exports — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `Verify hybrid canvas contracts and report gates and CPU limits — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
