# INV-016 — modulators in every patch and as cable targets

Worker checkout: `../cs-modall`, branch `codex/modall`. No network, spend, push, browser or server. No changes to schema, commands, validator, DSP, plugin UI or browser host sources. This file is the worker's delivery report / `-o` content.

## Parts 1–4

| Part | Status | Delivered and remaining |
|---|---|---|
| 1. Modulators in any patch | **Blocked** on the strict non-silent seek requirement; location support implemented | LFO, Random and Follower register independently of audio reachability in instrument, channel insert (including audio tracks), bus and master patches. Channel inserts retrigger from their owning instrument; bus/master have no own note instrument. Followers default to their owning strip and can choose any strip. All locations are sources. LFO/Random fresh-at-beat-8 parity and all three types' audio chunk parity are covered. Follower fresh-at-beat-8 parity is proven on silence only; non-silent follower history requires audio preroll. |
| 2. Modulator parameters as cable targets | **Blocked** on coordinator validation; engine implemented | Parameters with native specs, including `rate_hz`, resolve through the unchanged shared converter. Native targets settle before their output is evaluated, including mixed control/macro/modulator chains. Ordinary edits change the cable base; applied values are readable. Self/ring cables are refused by compiler/runtime and page planning. Exact validator requests below. There is no native LFO `depth` parameter in the installed contract; cable depth already exists. |
| 3. Page and desk | **Done** for browser insertion and location listing | Browser module drops and insert menus accept all three types on channels, buses and master. The Modulators window lists their actual locations; addressed parameter edits, parameter ports, source shelf entries and reference cleanup cover all locations. New-modulator parameter menus build creation and connection together. Bus/master cable submission and instrument-patch native parameter targets still await Part 2 validation. |
| 4. Tests | **Blocked** on pending coordinator validation and the seek limitations above; executable coverage implemented | New fixtures test all four locations, arbitrary chunk sizes, source/rate modulation, mixed ordering, self/ring refusal, bypass/value edits, audio-track/disconnected sources, pass-through audio, ambiguity, reference cleanup, UI drops/location/parameter ports, and original tests. Two validation tests are explicitly skipped with the coordinator's name in comments. Gate results below. |

## Implementation evidence

- All-patch native registration, default follower strip and owning-channel note binding: `packages/synth/src/engine/compile.ts:115`. Native parameter target facts: `compile.ts:187`. Modulator cycle compiler refusal: `compile.ts:133`.
- Shared song-address lookup and unique owner/node resolution: `packages/synth/src/engine/modulation.ts:11`; native parameter targets normalize to the modulator's **node**, not its individual parameter, at `modulation.ts:25`; mixed dependency DAG (including disabled cables): `modulation.ts:31`.
- Runtime dependency order: `packages/synth/src/engine/bay.ts:273`; apply incoming native parameters **before** `tick`: `bay.ts:460`. Native base composition/readback: `bay.ts:345`; core event/readback forwarding: `packages/synth/src/engine/core.ts:285`, `core.ts:321`, `core.ts:430`.
- Actual source/target addresses for delete, move and undo cleanup: `packages/synth/src/refs.ts:107`, `refs.ts:128`. Follower strip references also use actual owner kinds.
- Browser insert inventory/category check and cross-patch ID allocation: `apps/web/src/desk/mixer/model.ts:48`, `model.ts:80`; listing/location and addressed commands: `apps/web/src/pages/Synth/mods.ts:25`, `mods.ts:48`, `mods.ts:64`, `mods.ts:84`.
- Target catalog covers instrument-patch native nodes using the node-addressed insert target shape: `apps/web/src/pages/Synth/bay.ts:436`. Native instrument parameter target: `apps/web/src/pages/Synth/automation.ts:8`. Same-owner menu creation/cables: `apps/web/src/pages/Synth/pluginbridge.ts:119`.
- Location labels and phone/desk parameter ports: `apps/web/src/pages/Synth/parts/ModulatorPanel.tsx:56`, `ModulatorPanel.tsx:135`, `ModulatorPanel.tsx:171`. Source shelf and target-address opening: `apps/web/src/desk/panels/model.ts:15`.
- Engine fixtures: `packages/synth/test/modall.test.ts:34` (location determinism), `modall.test.ts:66` (rate cables), `modall.test.ts:83` (mixed chain), `modall.test.ts:93` (compiler rings), `modall.test.ts:156` (ambiguous IDs), `modall.test.ts:162` (non-silent follower history evidence). UI fixtures: `apps/web/src/pages/Synth/modall.test.tsx:21`.

## Exact validation request — coordinator (main session / Claude)

Only the coordinator edits `packages/synth/src/validate.ts`. Keep the schema and cable row shapes unchanged in this handover:

- `{ kind: "modulator", channel: <owner id>, ref: <node id> }`: `channel` is the existing field spelling, now an owner ID (channel, bus or `master`). A channel's native node may be in either patch.
- `{ kind: "insert", owner, node, param }`: the existing node-addressed target shape also addresses an instrument-patch **native modulator**, since `instrument` targets have no node field and continue to mean the root instrument.
- Preserve existing engine keys `<owner>/<node>`. Modulator node IDs must be unambiguous across the owning channel's two patches; UI creation allocates against both. Do not silently choose one duplicate.

Apply these rule changes:

1. **Source owner and native node existence** (`validate.ts:136`). Replace the shared note/meter/modulator channel predicate with:

   ```ts
   if ((s.kind === "note" || s.kind === "meter") && !channelIds.has(s.channel))
     err(at, `Cable ${c.id} starts at channel ${s.channel}, which isn't in the song.`);
   if (s.kind === "modulator") {
     if (!ownerIds.has(s.channel))
       err(at, `Cable ${c.id} starts at owner ${s.channel}, which isn't in the song.`);
     else if (!modulationNode(song, s.channel, s.ref))
       err(at, `Cable ${c.id} starts at modulator ${s.ref} of ${s.channel}, which doesn't exist or is ambiguous.`);
   }
   ```

   Import `modulationNode` from `engine/modulation.ts`. Bypassed nodes remain valid references; compiler leaves their rows out. Non-native modules cannot be modulator sources.

2. **Modulator parameter target** (`validate.ts:140`). Replace `nodeOf(t.owner).some(...)` for insert target existence with `cableNode(song, t.owner, t.node)`. If no node resolves, retain the existing message:

   ```ts
   `Cable ${c.id} ends at insert ${t.node} of ${t.owner}, which doesn't exist.`
   ```

   For a resolved native modulator, enforce its spec:

   ```ts
   if (t.kind === "insert") {
     const node = cableNode(song, t.owner, t.node);
     if (!node) err(at, `Cable ${c.id} ends at insert ${t.node} of ${t.owner}, which doesn't exist.`);
     else if (isModType(node.module.id) && !Object.hasOwn(MOD_PARAMS[node.module.id], t.param))
       err(at, `Cable ${c.id} ends at ${t.param} of modulator ${t.node} of ${t.owner}, which isn't a cable parameter.`);
   }
   ```

   Import `cableNode` from `engine/modulation.ts`, `isModType`/`MOD_PARAMS` from `engine/modulators.ts`. This allows rate, sync, phase, retrigger, smoothing and follower parameters with specs; rejects `source_channel`, sample, routing, module, `value` meter and any invented `depth` parameter. Preserve the existing schema's refusal of structural target kinds and all existing non-native target rules.

3. **Ambiguous native IDs.** For each native node in `allNodes(song)`, count nodes with its owner ID and node ID across that owner's patches. If count differs from 1, error at the addressed node:

   ```ts
   `Modulator ${owner}/${node.id} has an ambiguous node id across patches.`
   ```

   Do this even for bypassed/uncabled native nodes. The compiler already refuses an active ambiguity (`compile.ts:121`). Other owners may reuse a node ID.

4. **Self-target identity** (`validate.ts:145`). Use shared `sourceKey(c.source)` (`engine/nodes.ts`, preserves XY axis identity) and `modulationTargetKey(song, c.target)` (`engine/modulation.ts`). The target key for **any** native modulator parameter is `modulator:<owner>/<node>`. If source key equals target key, retain:

   ```ts
   `Cable ${c.id} targets its own source.`
   ```

5. **All mixed cycles**, replacing the control/macro-only edge predicate and DFS (`validate.ts:147`, `validate.ts:158`). Use the shared `modulationOrder(song).cycle`; it includes controls, macro nodes, native modulator nodes and **all** cables, on or off. If defined, error at `connections` with the existing exact message:

   ```ts
   `Cables loop: ${cycle.join(" → ")}. A source can't end up driving itself.`
   ```

   Preserve cycle refusal across parameter names: LFO A → B.rate and B → A.phase is a ring. A → slider → macro → A.rate is also a ring. A chain must not gain a hidden one-block feedback loop.

Coordinator tests (enable/extend the skipped tests at `packages/synth/test/modall.test.ts:120`, `modall.test.ts:127`; each skip comment names **coordinator (main session / Claude)**):

- Accept LFO/Random/Follower sources on instrument, channel insert including audio tracks, group bus, return bus and master, including bypassed node references.
- Reject missing owner, missing native node, non-native source and ambiguous native node ID with the messages above; permit duplicate node IDs across different owners.
- Accept instrument-patch modulator `insert` targets and native rate/follower parameters at all locations; preserve root-instrument target behavior.
- Reject unknown/native structural fields and meters with the specified parameter message; existing tempo/sample/module/routing target-kind tests stay rejected.
- Refuse direct self-cables and two-modulator rings across locations/parameter names, including a disabled row; refuse rings through a control and through a macro; accept a three-modulator acyclic chain.
- Re-run parameter-menu envelopes for bus/master creation + connection, native instrument parameter cables, bus-modulator deletion/undo and cross-owner source movement once validation lands. Existing executable menu tests currently verify the validator's refusal reason; that expectation must become success after this change.

## Remaining contract gaps

1. **Non-silent seek history.** LABS §33 describes free-running LFO/Random seek parity but also documents stateful LFO smoothing and retrigger history limits. Follower attack/release state likewise depends on prior strip audio. A fresh core given only the target frame and no preceding audio cannot reconstruct that history. `modall.test.ts:162` demonstrates the difference with a nonzero strip input and proves plan updates keep history. Exact non-silent seek parity needs preceding audio/events replay or a saved engine snapshot, including the upstream instrument/effect/strip state; browser-host changes are outside this worker's lane. No claim of follower non-silent seek parity or dynamically cabled-rate fresh-seek parity is made. Rate cables keep the existing phase-preserving speed-edit behavior; repeated cable-rate changes integrate a history that a fresh core also lacks.
2. **LFO depth.** `packages/synth/src/engine/modulators.ts:33` and the shipped LFO descriptor expose shape, rate, sync, phase, retrigger and smoothing, not a native depth knob. `Connection.depth` already scales additive cable reach in the shared converter. A new native depth parameter requires a coordinator-defined descriptor/layout contract in protected files; this worker did not invent it. The engine passes only existing spec'd native parameters.
3. **Legacy flat cable addressing.** Nodes are unique within a patch, while cables/engine keys omit the patch slot. This branch avoids ambiguity for new UI-created native nodes and refuses existing ambiguous native IDs. A future fully qualified address contract would remove that limitation; it requires coordinator schema/migration work.
4. **Commit permission.** `git add` failed with `Unable to create .../.git/index.lock: Read-only file system`. This environment explicitly mounts `.git` read-only and cannot grant approval. No commits were created and no push attempted. The coordinator must review and commit the working-tree changes.
5. **Manual/audible evidence.** No browser, running server or listening gate was used. This worker cannot write to `~/Downloads/`; the executable offline engine tests demonstrate audible modulation through differing rendered samples. The coordinator should render an audition to Downloads and announce safe testing after merge/validation and server build.

## Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **Pass**, exit 0. |
| `npx tsc -p apps/web --noEmit` | **Pass**, exit 0. |
| Requested Vitest regression selection | **Blocked only by sandbox ffprobe**: 222 files; 3,145 passed, 5 ffprobe failures, 2 coordinator-owned validation skips; exit 1. |
| `npm run bundle -w packages/synth` | **Pass**; all four committed runtime bundles rebuilt. |
| `npm run build` | **Pass**; Vite's existing chunk-size and ineffective dynamic-import warnings remain. |
| Sellable licence audit | **Pass** using `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` (the npm/tsx wrapper could not create its IPC socket). |
| `git diff --check` | **Pass**. |

The whole suite was never run; no flock was used; no server was started. All invoked commands have exited; nothing from this task remains running.

Final requested test command: `npx vitest run packages/synth/test apps/web/src/pages/Synth apps/web/src/desk`. The five remaining failures are `spawnSync ffprobe EPERM`: `packages/synth/test/core.test.ts`'s s16/s24/f32 format probes (3) and `packages/synth/test/render.test.ts`'s continuous-export and seeded-dither probes (2). There are **no remaining engine or UI assertion failures**. The original modulator suite passes. The two skips are precisely the pending coordinator validation tests. Focused final verification before the source-graph refresh: **9 files, 160 passed, 2 coordinator skips**. The broader gate caught the stale committed LABS source hash after the documentation note was added; deliberately regenerating `packages/synth/surface-graph.json` with `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` passed **12 tests**. Only the final LABS section's line range/hash changed in that artifact; cited findings kept their original line numbers. The final regression includes the extra mixed ring and rate-modulated audio parity fixtures.

## Commits

Created commits: **none**, because `.git` is read-only. Intended reviewable steps:

1. `INV-016: run native modulators in every patch and settle rate cables in dependency order` — engine, shared resolution, reference cleanup, engine fixtures and rebuilt runtime bundles.
2. `INV-016: allow modulator insert drops and expose their locations and parameter ports` — page/desk models and UI tests.
3. `INV-016: document validation handover, seek limits and verification` — this report, LABS, HANDOFF and the refreshed source-graph citation artifact.

Each coordinator-created commit must include:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
