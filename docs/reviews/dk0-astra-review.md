# DK0 review: “How it all works”

**Verdict: revise before freezing DK1.** The plan captures the intended desktop experience, but several engine and persistence contracts remain unresolved. The largest blockers are live monitoring architecture, versioned graph migration, port/buffer semantics, and reference-safe commands.

This is a static, read-only review. No files were changed; no builds, tests, servers, browsers, CPU measurements, or audio renders were run. Real-song migration and audible parity remain unverified.

## 1. Completeness

### C1 — Major: the parts inventory is nearly complete, but the coverage gate is too narrow

There are **47 files in `Synth/parts/`**. Only `ViewNav.tsx` and `ParamControl.tsx` are absent by name from the whole plan. `ParamControl` is indirectly covered through instrument panels; it is not an orphan. `ViewNav` needs an explicit phone-only disposition. `EmptyView` is named for cleanup but remains used by the phone page.

Evidence: `apps/web/src/pages/Synth/index.tsx:136`, `apps/web/src/pages/Synth/parts/ViewNav.tsx:26`, `apps/web/src/pages/Synth/parts/ParamControl.tsx:124`. The proposed gate scans only `parts/`: `docs/reviews/how-it-works-2026-10-11.md:135`.

**Fix:** distinguish:

| Item | Required disposition |
|---|---|
| `parts/ViewNav.tsx` | Retain for phone; replace its desktop navigation with the registry. |
| `parts/ParamControl.tsx` | Retain for phone; migrate desktop parameter behavior into the bridge and kit. |
| `parts/EmptyView.tsx` | Remove stale entries deliberately; retain or replace the phone Patch placeholder before deleting its component. |
| `controls/*` | Explicitly retain phone controls and identify shared DOM-free helpers extracted for the plugin kit. A `parts/` scan does not cover these. |

Make the gate test **reachable behavior**, including nested sheets and error states, rather than merely finding an import.

### C2 — Major: stores and services have no explicit ownership or lifetime map

Registered windows give the visible features homes, but do not settle what happens to the state underneath them.

| Unresolved state/service | Evidence | Concrete plan addition |
|---|---|---|
| Roll, drum-roll, playlist selection and navigation: `rollui.ts`, `drollui.ts`, `playlistui.ts`, `toolsui.ts` | `apps/web/src/pages/Synth/drollui.ts:1`, `apps/web/src/pages/Synth/playlistui.ts:32` | Specify shared selection versus window-owned editor context. The drum roll currently shares the piano roll’s pattern. |
| Selected Drum Kit pad and selected HQ insert: `useDrums`, `useHqFx` | `apps/web/src/pages/Synth/drumkit.ts:89`, `apps/web/src/pages/Synth/hqfxui.ts:5` | Key state by song and instance; two instrument windows must not share one global selected pad accidentally. |
| A/B slots, preset preferences, duck memory, fine mode | `apps/web/src/pages/Synth/ab.ts:78`, `apps/web/src/pages/Synth/sounds.ts:89`, `apps/web/src/pages/Synth/fx.ts:228`, `apps/web/src/pages/Synth/controls/fine.ts:5` | Define persistence, reset, instance identity, and retirement rules. A/B currently covers instruments and is keyed only by channel. |
| Wiring mode, marks, pending source | `apps/web/src/pages/Synth/wire.ts:53`, `apps/web/src/pages/Synth/wire.ts:95` | Distinguish existing wiring/edit mode from the new cable visibility mode; preserve marked-target workflows. |
| Audio, live arm, monitoring, applied values, meters | `apps/web/src/pages/Synth/audio.ts:643`, `apps/web/src/pages/Synth/monitor.ts:10`, `apps/web/src/pages/Synth/applied.ts:5` | Assign to the session, including subscription and shutdown ownership. |
| Descriptor, sample and Sound caches | `apps/web/src/pages/Synth/modules.ts:79`, `apps/web/src/pages/Synth/samples.ts:25`, `apps/web/src/pages/Synth/sounds.ts:22` | Define cache scope, missing-media recovery, invalidation and project-switch behavior. |
| Forge and Designer state and preview audio | `apps/web/src/pages/Synth/forgeStore.ts:71`, `apps/web/src/pages/Synth/designer.ts:79`, `apps/web/src/pages/Synth/forgeAudio.ts:1` | Specify whether closing/minimizing preserves work and whether preview audio stops. |
| Agent bridge and consent | `apps/web/src/pages/Synth/bridge-control.ts:1`, `apps/web/src/pages/Synth/index.tsx:108` | Preserve the explicit enable switch; decide session/page lifetime without silently extending consent. |

**Fix:** add a state/service registry alongside the window registry: owner, lifetime, persistence, dependencies, reset behavior, and destination. Pure helpers can inherit their consumer’s home; stores and external resources need explicit entries.

### C3 — Major: some promised deliverables have no build assignment or reachable surface

- **P1.2 render jobs** appear in the walkthrough and data flow, but DK2 A lists only P1.1, P1.3 and P1.4. Evidence: `docs/reviews/how-it-works-2026-10-11.md:49`, `docs/reviews/how-it-works-2026-10-11.md:257`.
- **Versions/restore, journal recovery and missing-media resolution** have no named registry/dialog home. “History” means spectrum history, not project history. Evidence: `docs/reviews/how-it-works-2026-10-11.md:92`, `docs/reviews/implementation-plan-2026-10-11.md:107`, `docs/reviews/implementation-plan-2026-10-11.md:110`.
- **T22 analysis infrastructure** is promised but not explicitly assigned in the lanes. Evidence: `docs/reviews/how-it-works-2026-10-11.md:128`, `docs/reviews/how-it-works-2026-10-11.md:259`.
- **Generated browser engine bundles** under `public/wam/_runtime/` have no explicit owner or regeneration gate. They are committed artifacts, not faces. Evidence: `packages/synth/scripts/bundle-runtime.ts:1`.

**Fix:** assign P1.2 and T22, add the recovery/version/media dialogs and command entries, and assign runtime artifact generation to the engine lane.

### C4 — Major: the other pages are named, but coexistence behavior is unspecified

All seven other production pages—Create, Edit, Studio, Voice, Projects, Costs and Library—are named in DK5. No additional top-level page was found.

However, persistent Synth playback changes their behavior before the DK5 token pass. The app currently quiets its library player when entering Synth; Forge also owns a separate preview context. Evidence: `apps/web/src/App.tsx:61`, `apps/web/src/pages/Synth/forgeAudio.ts:1`, `docs/reviews/how-it-works-2026-10-11.md:267`.

**Fix:** add DK2 session rules for preview/playback coexistence, global Stop/Panic, keyboard focus and page navigation. Preserve the separate Edit document model and Studio’s RealTime controls; a visual token pass does not define their interaction with an always-running DAW.

## 2. The routing graph (§2.2)

### R1 — Blocker: the proposed ports do not yet exist in the runtime descriptor contract

`schema/module.ts` defines `ports` and `params`, but shipped descriptors use WAM-style fields and `parameters`. For example, the compressor descriptor has neither the proposed port list nor `role: "key"`. Browser and Node loaders derive channel counts from Faust metadata; `ModuleInfo` has no named ports.

Evidence: `packages/synth/src/schema/module.ts:9`, `apps/web/public/wam/comp/descriptor.json:7`, `packages/synth/src/engine/compile.ts:16`, `packages/synth/src/host/browser/transport.ts:57`, `packages/synth/src/node/faust.ts:39`.

**Failure:** adding `Port.role` to the schema alone changes neither compilation nor descriptor-based validation. “Every effect descriptor” also needs a reliable category distinction from native modulators.

**Fix:** define one normalized descriptor/port contract, generated for Faust and native modules and consumed by browser, Node, validation, browser catalog and faces. Include stable port names, direction, kind, channel width, role, optional-input behavior and runtime channel mapping.

### R2 — Blocker: “no audio edges” is not a safe migration discriminator

Today `chain()` serializes all non-modulator effect nodes in `executionOrder`; audio edges affect ordering, not actual buffer routing. Thus an old insert patch with apparent parallel edges still renders serially. The proposed migration only rewrites patches without audio edges.

Evidence: `packages/synth/src/engine/compile.ts:241`, `packages/synth/src/engine/compile.ts:246`, `packages/synth/src/schema/patch.ts:167`, `docs/reviews/how-it-works-2026-10-11.md:156`.

**Failures:**

- An old patch containing audio edges suddenly acquires different sound.
- Disconnecting the last edge of a new graph can be mistaken for a legacy chain and reconnect everything.
- Migrating all nodes indiscriminately puts LFOs into the audio chain.
- Instrument head selection can diverge: compilation uses execution order, while the page’s `headNode` uses `nodes[0]`.

Evidence for the last case: `packages/synth/src/engine/compile.ts:290`, `apps/web/src/pages/Synth/params.ts:34`.

**Fix:** introduce an explicit versioned routing representation. Migrate every legacy patch according to its **old executable semantics**, including existing edges, bypasses and modulators. Distinguish empty passthrough from deliberately disconnected silence. Cover instrument, channel, bus, master and Sound patches. Use deterministic IDs and idempotent migration.

### R3 — Blocker: implicit nodes and instance identities need rules before commands are frozen

The validator currently requires every endpoint to be a real patch node; `in` and `out` therefore fail. Execution ordering also assumes real nodes.

Evidence: `packages/synth/src/schema/patch.ts:112`, `packages/synth/src/schema/patch.ts:168`.

There are additional identity collisions: engine keys use `${owner}/${node}`, while channel and bus IDs are validated separately, and instrument-patch and insert-patch node IDs can overlap.

Evidence: `packages/synth/src/engine/compile.ts:252`, `packages/synth/src/validate.ts:26`, `packages/synth/src/validate.ts:63`.

**Fix:** specify reserved endpoint identities and ports, legal directions, instrument-root rules, and whether one instrument per channel remains mandatory. Define an unambiguous address containing owner kind, owner ID, patch location and node ID—or enforce equivalent namespace constraints. Reserve `master` and virtual-node names, with legacy-collision migration.

### R4 — Blocker: summing must happen per port, and shared buffers cannot be mutated

“A node with several inputs sums them” would destroy Blend’s two independently controlled inputs and mix a compressor’s key into its audible input.

The engine currently has stereo buffers, one output buffer per effect, no generic mix unit, and an **in-place** latency delay. Faust output pointers above stereo alias the right channel.

Evidence: `docs/reviews/how-it-works-2026-10-11.md:154`, `packages/synth/src/engine/core.ts:29`, `packages/synth/src/engine/core.ts:43`, `packages/synth/src/engine/core.ts:581`, `packages/synth/src/engine/core.ts:602`.

**Failure:** a split buffer delayed for one branch also changes another reader; a multi-output Crossover cannot be represented correctly by the existing output mapping.

**Fix:** define buffer references per node port. Sum multiple edges arriving at the **same input port**, never all input ports together. Specify channel conversion, disconnected inputs, clear/write/add behavior and deterministic sum order. Treat shared outputs as immutable; compensation needs separate destination buffers. Extend native and Faust unit mappings together.

### R5 — Blocker: feedback delay semantics contradict the existing schema

`delaySamples` accepts any nonnegative integer; any positive value currently makes an audio cycle legal. The plan says feedback reads the previous block.

Evidence: `packages/synth/src/schema/patch.ts:57`, `packages/synth/src/schema/patch.ts:159`, `docs/reviews/how-it-works-2026-10-11.md:200`.

**Failures:** a one-sample feedback edge becomes 128 samples; a 512-sample edge becomes one block. Reusing the current in-place delay does not provide a separate “read old state, later write new state” feedback schedule.

A delayed feedback loop is also not inherently bounded. Gain above unity can diverge.

**Fix:** choose and document either sample-accurate feedback execution or a minimum supported feedback delay, rejecting unsupported values. Specify ring initialization, separate read/write scheduling, seek/reset behavior and maximum allocation. Add an explicit feedback gain/protection policy. Test exact delay and chunk invariance; “bounded” should describe a specified stable fixture, not every legal graph.

### R6 — Blocker: scheduling and cycle checks must cover the combined song graph

Separate “bus cycles” and “key loops” are insufficient.

Examples:

- Bus A sends to B; B outputs to A.
- Track A outputs to group G; A’s compressor keys from G post-fader.
- A source-derived channel participates in a key dependency back to its source.

Current channel ordering only follows `sidechainFrom` and `duckFrom`; bus ordering only follows `output`.

Evidence: `packages/synth/src/engine/compile.ts:262`, `packages/synth/src/engine/compile.ts:350`, `packages/synth/src/validate.ts:67`.

**Fix:** construct one dependency graph for outputs, sends, keys and source channels. Validate and schedule that graph, including mixed-edge cycles and self-references. State whether disabled sends retain structural dependencies. Keep cross-owner feedback forbidden unless an explicit delayed representation and runtime are implemented.

### R7 — Blocker: latency compensation and unchanged legacy renders conflict

Current compensation aligns channel paths before bus processing. Bus insert latency is not included in the final reported latency.

Evidence: `packages/synth/src/engine/compile.ts:324`, `packages/synth/src/engine/compile.ts:358`, `packages/synth/src/engine/compile.ts:378`.

A legacy song with a limiter on one group and a direct channel already has misaligned paths. Correcting that alignment changes its PCM. Therefore universal bit-identical legacy rendering and correcting P2.5 cannot both hold without a compatibility decision.

**Fix:** distinguish:

1. Graph-representation migration, which must preserve old rendering.
2. Deliberate routing corrections, which need a versioned compatibility policy and separately approved audible changes.

Define latency propagation to every merge, including key inputs, groups, sends and master; exclude intentional echo/feedback time from automatic compensation. Update stem timing and export preroll as well as playback. Specify bypass latency and graph-change behavior.

### R8 — Major: the sidechain migration needs audible semantics, not just a field move

Today’s compressor is a two-input self-detector. `sidechainFrom` only reaches modules with more than two inputs, so it does not drive this compressor.

Evidence: `packages/synth-dsp/dsp/comp.dsp:50`, `packages/synth/src/engine/compile.ts:254`.

**Failure:** migrating an old `sidechainFrom` to a newly functional compressor key activates compression that the song previously did not have.

The plan also leaves unanswered which node receives the migrated key when there are zero, one or several compressors.

**Fix:** specify migration eligibility and compatibility behavior; version the compressor build. Define disconnected-key fallback to the main detector, silence versus absence, key-port identity, and exactly where pre/post taps sit relative to inserts, fader, pan, mute, solo and duck. Add `clear_key` or nullable `set_key`, and main/key alignment tests.

### R9 — Major: Drum Kit source channels need a complete ownership model

The sampler currently accumulates every pad into one stereo output. Channels currently support only instrument and audio sources.

Evidence: `packages/synth/src/engine/sampler.ts:179`, `packages/synth/src/engine/sampler.ts:212`, `packages/synth/src/schema/song.ts:106`.

**Failures:** routing a pad to another strip can double its signal if it remains in the parent sum; rendering a sampler separately for each output can break shared choke/voice behavior.

**Fix:** define whether assigning a pad removes it from the main output, where per-pad taps occur, and how parent/child mute, solo, sends and meters work. Render the kit once. Define legal `source` channel combinations, port validation, duplicate assignments, parent replacement/deletion and stem behavior. Add a domain command for assigning or creating pad-output channels.

### R10 — Major: patch `mod` edges introduce a second, incompatible modulation representation

Patch edges have signed depth and curve; song connections have target-unit ranges, add/set mode, depth, inversion and smoothing. Compilation currently builds the bay from `song.connections`, and only discovers modulators in instrument patches.

Evidence: `packages/synth/src/schema/patch.ts:47`, `packages/synth/src/schema/bay.ts:40`, `packages/synth/src/engine/compile.ts:95`, `packages/synth/src/engine/compile.ts:136`.

**Failures:** the same modulation represented in both places can apply twice; modulation cycles are not checked by `validatePatch`; modulators inside bus insert patches would not be discovered.

**Fix:** choose one canonical representation, or explicitly lower patch edges into the same bay resolver with stable IDs, ordering and deduplication. Define conversion units, summation/override precedence, feedback rules, note retrigger and previous-block meter timing. Extend parameter addressing to arbitrary nodes.

The Routing view also advertises note ports without event-routing commands or execution rules. Either implement those rules or make unsupported note ports non-connectable. Evidence: `docs/reviews/how-it-works-2026-10-11.md:224`.

### R11 — Blocker: full live parity requires a host architecture decision

Today the live engine renders separately and adds its output to the already-rendered playback mix. `liveSong` strips sends, buses, keys, duck and master inserts.

Evidence: `packages/synth/src/engine/live.ts:27`, `packages/synth/src/host/live.ts:293`.

Adding those processors to the separate live engine does not establish shared processing:

`limiter(playback) + limiter(live)` generally differs from `limiter(playback + live)`.

Shared compression, nonlinear effects, feedback state and cross-track keys have the same issue. Live bindings also filter out bus/master parameters.

Evidence: `packages/synth/src/host/live.ts:378`.

**Fix:** make a DK1 architecture spike decide where live notes enter the shared graph and where downstream processing runs. Define scheduling, clock alignment, key-source availability, shared state, monitoring latency and transition behavior when arming/disarming. Qualify simultaneous playback plus live input through nonlinear shared buses/master—not merely an isolated armed track. A light-monitor mode is an explicit alternative, not proof of full parity.

## 3. The domain commands

### D1 — Blocker: the command list does not yet specify every routing gesture

Evidence: `docs/reviews/how-it-works-2026-10-11.md:177`, `docs/reviews/how-it-works-2026-10-11.md:213`.

| Gesture | Missing contract |
|---|---|
| Insert an effect on a wire | Address the exact edge and atomically replace it with two edges. `after: node` is ambiguous at a split. |
| Add a parallel branch | Atomically create the branch and Blend, identify dry/wet ports, replace the original edge and establish a non-surprising initial mix. |
| Reorder or move an insert | Define behavior inside a branch, across owners, and for nodes with multiple inputs/outputs or keys. Array reordering no longer changes wiring. |
| Remove/bypass an insert | Define reconnection and latency rules. Removing incident edges alone can silence the track. Arbitrary multi-port nodes cannot use an unconditional splice rule. |
| Edit sends | Provide level, on/off and pre/post updates for channels **and buses**, plus stable identity or duplicate-target rules. |
| Change feedback delay or edge gain | Provide supported edge-edit commands and validation. |
| Modulate/automate a knob | Add the modulator/shape, its target and any block placement in one envelope; define ownership for bus/master targets. |
| Assign a Drum Kit output | Provide source-assignment/channel-creation commands and cleanup. |
| Edit node parameters | Address arbitrary instrument-patch, insert-patch and utility nodes without UI-owned patch replacement. |

The planned adapter still reuses helpers that clone and replace entire patches: `apps/web/src/pages/Synth/fx.ts:137`, `apps/web/src/pages/Synth/store.ts:144`.

**Fix:** add typed command payloads, preconditions, inverse expectations and examples for each gesture. Distinguish registry actions/page helpers from real domain verbs; `add_track` is currently described more like a domain command than the implementation supports.

### D2 — Blocker: deletion requires reference-closure cleanup

The existing track deletion removes MIDI-note entries and the channel only. Other references are either blocked or missed.

Evidence: `apps/web/src/pages/Synth/tracks.ts:59`, `apps/web/src/pages/Synth/tracks.ts:70`.

The new commands need this matrix:

| Reference | `remove_track` | `remove_bus` |
|---|---|---|
| Connections | Remove all sources and targets referencing the track, its nodes/macros and affected sends. | Remove bus/node targets and send-level cables targeting the removed bus. |
| Shapes | Handle note-clock shapes; if deleted, also remove their cables and surface tiles. | No current bus note clock; validate any newly introduced equivalent. |
| Keys/followers | Clear node keys, legacy `sidechainFrom`, and `state.data.source_channel` references. | Clear keys/followers naming the bus where supported. |
| Duck | Clear `duckFrom` in surviving channels. | Preserve only valid channel-based references. |
| Outputs/sends | Apply an explicit policy to source-derived child channels. | Reroute channel/bus outputs; remove incoming sends from channels and buses. |
| Patterns/blocks | Remove MIDI entries; explicitly delete, reassign or refuse audio patterns and their placements. | Normally unaffected. |
| Macros | Clean legacy song/patch macro targets and connection-based macro references. | Clean targets referencing removed bus nodes. |
| Surface controls | Remove invalid shape tiles; preserve unrelated controls even when their last cable disappears. | Preserve unrelated controls. |
| Workspace/session | Clear or repair selection, open editors, arm state, marks and bindings after the song transaction. | Same for affected bus/plugin windows. |

Evidence: `packages/synth/src/validate.ts:41`, `packages/synth/src/validate.ts:75`, `packages/synth/src/validate.ts:110`, `packages/synth/src/schema/bay.ts:60`, `apps/web/src/pages/Synth/mods.ts:70`.

**Fix:** define a shared typed reference walker used by deletion, duplication, import/remapping and Sound replacement. Test one-envelope deletion and exact undo restoration with all reference types present.

### D3 — Blocker: `apply_sound` must become graph-aware in the domain layer

`apply_sound` rebuilds the instrument patch with `edges: []`, preserves only recognized modulator nodes, and optionally overwrites inserts/sends/duck. It does not process `Sound.connections`.

Evidence: `packages/synth/src/commands.ts:207`.

The page compensates for some cable cleanup in `loadSoundCommands`, so direct CLI/MCP/domain use does not have identical behavior. Its cleanup checks node existence, not complete parameter/port compatibility.

Evidence: `apps/web/src/pages/Synth/sounds.ts:198`, `apps/web/src/pages/Synth/sounds.ts:213`.

**Graph failures:**

- Instrument post-processing branches and mod edges disappear.
- Surviving external cables can point at removed or incompatible parameters.
- Copied keys can name owners from the originating song.
- A reused node ID can silently redirect an old cable to a different processor.
- Replacing a Drum Kit can invalidate source-derived channels.
- Saving a Sound currently captures the head instrument, not a complete instrument graph.

Evidence for saving: `apps/web/src/pages/Synth/sounds.ts:169`, `packages/synth/src/schema/sound.ts:17`.

**Fix:** define and version Sound graph scope, internal identity remapping and external-reference policy. Move replacement and cable cleanup into the domain command. State whether external keys are preserved, cleared or rebound explicitly. UI, CLI and MCP must pass the same round-trip and undo tests.

## 4. ParamBridge and faces

### F1 — Major: all 20 descriptors have an intended face, but AutoFace cannot directly reuse the current maps universally

No shipped descriptor is wholly excluded by the plan’s “every module” promise. The implementation inputs are uneven:

| Descriptors | Current coverage and required fix |
|---|---|
| `kick`, `psybass`, `acid`, `litesynth`, `fm`, `samplesynth`, `vowel`, `proeq`, `profilter` | Registered layouts exist. Preserve envelope tabs, link-dependent visibility, choices and custom behavior—not just parameter placement. Evidence: `apps/web/src/pages/Synth/layouts.ts:514`. |
| `eq3`, `comp`, `limiter` | Item arrays exist, but no complete face layout registration. Add plate composition and read-only reduction meters for comp/limiter. Evidence: `apps/web/src/pages/Synth/fxlayouts.ts:9`, `apps/web/src/pages/Synth/fxlayouts.ts:20`, `apps/web/src/pages/Synth/fxlayouts.ts:90`. |
| `room`, `zita`, `space` | Layouts deliberately omit `wet` because they were designed for returns. That is too thin for arbitrary inserts. Add context-aware wet controls/defaults. Evidence: `apps/web/src/pages/Synth/fxlayouts.ts:73`; actual parameters include `apps/web/public/wam/room/descriptor.json:103`. |
| `delay` | `sync` is missing from the item arrays; time is a separate conditional control, and BPM is host-owned. Add a complete layout with sync choices and conditional free time. Evidence: `apps/web/src/pages/Synth/fxlayouts.ts:80`, `apps/web/public/wam/delay/descriptor.json:103`. |
| `drumkit` | `padLayout`/`padFacts` cover one selected pad, explicitly exclude mute, and omit the kit-wide `accent_gain`. Add pad paging, mute controls and kit-wide controls. Evidence: `apps/web/src/pages/Synth/layouts.ts:351`, `apps/web/src/pages/Synth/layouts.ts:366`, `apps/web/public/wam/drumkit/descriptor.json:955`. |
| `lfo`, `envfollow`, `random` | `MOD_ITEMS` covers numeric controls, but generic `visibleParams` hides `retrig` globally although it is editable here. Follower source selection is structural and outside the map. Evidence: `apps/web/src/pages/Synth/mods.ts:96`, `apps/web/src/pages/Synth/layouts.ts:80`, `apps/web/src/pages/Synth/parts/ModulatorPanel.tsx:128`. |

**Fix:** create an explicit face manifest for all 20 descriptors, with layout, custom renderer, hidden/read-only/host-owned parameters and structural capabilities. Add entries for each new utility when it lands. A generic “More” plate must not satisfy completeness automatically.

### F2 — Blocker: the bridge needs instance addressing, structural capabilities and grouped gestures

The proposed method list does not specify how it addresses an arbitrary node. Existing instrument helpers resolve a channel’s head; `ParamTarget` has no modulator target or instrument-patch effect location.

Evidence: `apps/web/src/pages/Synth/store.ts:144`, `apps/web/src/pages/Synth/params.ts:46`.

Drum Kit parameters require intact names such as `pad3/tune`; samples, pad assignments, Sample Synth root/loop and follower source live in `state.data`, not numeric parameters.

Evidence: `packages/synth/src/schema/patch.ts:23`, `packages/synth/src/schema/patch.ts:36`, `apps/web/src/pages/Synth/drumkit.ts:135`.

**Fix:** define:

- Bound instance identity and canonical parameter IDs.
- Numeric parameter operations separately from typed sample/pad/data actions; structural fields never become cable targets.
- A gesture transaction spanning several parameters, needed for EQ handles and envelope points.
- Preview, commit and cancel behavior, including owner deletion, project switch and rejected commits.
- Preset, A/B and undo scope for effects as well as instruments.
- Capability-based note audition and waveform/media access for native instruments.

### F3 — Major: set/applied values need timing, availability and modulation metadata

Current applied readback comes from the render cursor, potentially hundreds of milliseconds ahead of audible playback. Faust instrument readback uses voice zero. Native sampler/Sample Synth numeric parameters are not returned by the current `readParam` path.

Evidence: `LABS.md:594`, `packages/synth/src/engine/core.ts:235`, `packages/synth/src/engine/core.ts:262`.

`subscribe` delivering two numbers also does not provide cable ranges, connection state or the distinction between persisted base and an uncommitted drag. Per-control polling currently creates separate requests.

Evidence: `apps/web/src/pages/Synth/applied.ts:13`, `docs/design/plugin-spec.md:105`.

**Fix:** specify saved base, current gesture value, applied value, availability, source engine, timestamp/frame and voice-selection policy. Add native parameter readback or explicitly report it unavailable. Provide host-neutral modulation metadata and batched visible subscriptions. Preserve the B21 base-only handover; never write the displayed applied value back as the base.

### F4 — Major: package independence requires extracting layout and analysis contracts

The maps live under `apps/web`; `mods.ts` also imports application helpers. A `plugin-ui` AutoFace cannot import these directly while passing the promised boundary test.

Evidence: `apps/web/src/pages/Synth/layouts.ts:14`, `apps/web/src/pages/Synth/mods.ts:6`, `docs/reviews/how-it-works-2026-10-11.md:302`.

The generic effect output meter also lacks a matching feed: current spectrum access is explicitly master-only. Individual EQ editors currently release that shared analyzer on unmount.

Evidence: `apps/web/src/pages/Synth/audio.ts:411`, `apps/web/src/pages/Synth/parts/ProEqEditor.tsx:78`.

**Fix:** extract pure descriptor/layout data before AutoFace work; inject host capabilities. Define analysis scope, instance taps, timestamps, subscription ownership and reference counting. Label master analysis honestly until instance taps exist. When moving EQ mathematics, update its generator destinations and preserve the single equation source: `tools/proeq/scripts/generate-daw.mjs:11`.

## 5. Order of work and lanes (§4)

### W1 — Blocker: split DK1 into reviewable contract steps

DK1 combines project persistence, routing migration, commands, validation, a plugin API, registry design and four future-facing gates. These contracts depend on unresolved runtime choices.

Evidence: `docs/reviews/how-it-works-2026-10-11.md:256`.

**Fix:** split it into independently committed steps:

1. **DK1a — Inventory and identities:** state ownership, descriptor normalization, owner/node/port addressing, workspace serialization and reference policy.
2. **DK1b — Engine feasibility contracts:** live architecture, buffer model, feedback, keys and latency; narrow prototypes and fixtures before schema freeze.
3. **DK1c — Graph schema and migration:** explicit versions, compatibility policy, reference walker and domain commands.
4. **DK1d — Persistence contracts:** `.csp`/`.cspz`, workspace remapping, journal/revision boundaries, versions and job APIs.
5. **DK1e — UI contracts:** bridge, neutral layouts, registry, drag payloads and coverage allowlists.

Do not activate migrations or emit executable new graphs into the old runtime between DK1 and DK2 C. The existing compiler cannot consume virtual endpoints correctly.

### W2 — Major: merge order does not resolve shared ownership or hidden dependencies

Evidence for the lanes and ordering: `docs/reviews/how-it-works-2026-10-11.md:257`, `docs/reviews/how-it-works-2026-10-11.md:284`.

| Dependency/conflict | Required adjustment |
|---|---|
| DK2 A journal and DK2 C session both concern `store.ts`, `sync.ts`, startup/project switching | Give one lane ownership of lifecycle integration; freeze hooks before parallel work. |
| DK2 B shell and DK2 C persistent session both concern `App.tsx`, `Synth/index.tsx`, audio startup and keyboard ownership | Land a small session API first; assign integration files explicitly. |
| DK2 A project files need DK2 B workspace serialization | Put workspace version, validation, restore and ID-remapping rules in DK1. |
| DK2 B opens registered windows before DK3 windows/faces/kit exist | Provide explicit placeholder factories and injected mounts; avoid importing nonexistent implementations. |
| DK3 mixer needs PluginFrame/face opening from the coordinator and kit lane | Freeze the opener contract, then merge kit before face integration. |
| DK3 face registry and coordinator custom faces both touch package exports, layouts, styles and dependencies | Give one owner to integration files; workers own separate implementation directories. |
| DK3 drag/drop and DK4 routing require typed payloads scheduled under P5.5 | Pull the necessary instrument/effect/Sound payload subset into DK1/DK2. |
| DK4 window movement and cable layer share registry IDs and port anchors | Define instance-qualified anchors and geometry events before either lane starts. |

“B merges before A” only orders conflicts; it does not prevent incompatible assumptions.

### W3 — Major: the lanes are too broad for the stated worker conditions

Sol at `high` is a reasonable fit for bounded UI implementation with stable contracts. DK2 A currently combines crash recovery, versions, portable projects, server routes, CLI and MCP; DK2 B combines a desktop shell, window manager, command system and gesture refactoring. Both need smaller acceptance units.

Worker sandboxes have no network or browser; dependencies must be installed first. Evidence: `docs/workers/clones.md:18`, `docs/workers/clones.md:49`, `docs/workers/prompting-headless-codex.md:65`.

**Fix:** split briefs into narrow substeps with exact file ownership and explicit coordinator integration points. Preinstall declared dependencies and local fonts; current web dependencies do not include the planned IBM Plex or Barlow packages (`apps/web/package.json:18`). `fflate` exists transitively, but its direct ownership and licence still need declaring.

Require pure state/gesture tests from workers and assign IndexedDB/browser, visual, audio and multi-window checks to the coordinator. Do not treat a mocked VST adapter or DOM-free tests as browser qualification.

## 6. Risks the plan misses

### K1 — Major: module CPU measurements do not measure graph or desk cost

`measure.ts` benchmarks an isolated Faust module against a baseline. It does not exercise the graph compiler, native utility graph, feedback buffers, duplicate live processing or many visible faces.

Evidence: `packages/synth-dsp/scripts/measure.ts:67`, `docs/reviews/how-it-works-2026-10-11.md:324`.

**Fix:** keep the existing phone-equivalent module measurements, and add separate whole-song benchmarks for branches, bus sends, keys, pad outputs, live monitoring and graph edits. Record memory, render-time distribution, underruns and UI cost. Introduce graph/delay-buffer limits. Keep CPU observations out of pinned correctness assertions.

### K2 — Major: three clones need an explicit resource and test schedule

The machine has 15 GB RAM. Each clone has its own dependencies; hard-linked Git objects do not share `node_modules`, test processes, audio buffers or build heaps. The documented full suite already takes about 70 seconds, and Vitest’s serial file execution does not serialize independent suite processes.

Evidence: `docs/reviews/implementation-plan-2026-10-11.md:29`, `docs/reviews/implementation-plan-2026-10-11.md:31`, `docs/workers/clones.md:18`, `vitest.config.ts:10`.

**Fix:** serialize full suites, Faust builds and CPU measurements across clones. Use focused worker tests and one integrated stage checkpoint. Avoid copying the entire media library into browserless workers. Set resource budgets after observing RSS/disk use and reduce concurrency when needed.

**Unverified:** actual peak RAM, disk consumption and concurrent build behavior.

### K3 — Major: the phone page’s old mutation helpers can corrupt or fail to edit graphs

The phone page remains supported, but its helpers still append/reorder node arrays and replace patches. For example, `addHqFx` adds no edges; `moveHqFx` only swaps array entries.

Evidence: `apps/web/src/pages/Synth/hqfx.ts:21`, `apps/web/src/pages/Synth/hqfx.ts:43`, `apps/web/src/pages/Synth/fx.ts:44`.

**Failure:** after migration, adding an effect can create a disconnected node; moving one can do nothing audibly. Removing a node can break the signal path.

**Fix:** migrate shared writers to the domain commands before either UI saves graph songs. If the phone cannot edit arbitrary graphs, show an explicit unsupported-edit state while preserving playback and untouched graph data. Add phone regression gates and retain scoped CSS aliases. Define desktop selection below 1280×800 and stale-client behavior.

### K4 — Major: migration must include journals, versions, Sounds and project remapping

The song format is still version 1 and its migration table is empty. The current sync conflict path reloads the server song, confirming that recovery work is substantive.

Evidence: `packages/synth/src/schema/song.ts:9`, `packages/synth/src/migrate.ts:9`, `apps/web/src/pages/Synth/sync.ts:113`.

**Fix:** document migration entry points for server loads, versions/restore, `.csp`, Sounds and queued envelopes. Reject incompatible stale clients; do not replay old whole-patch updates over migrated graphs. Preserve originals and failed imports. Remap workspace/plugin IDs and all routing references consistently. Specify archive limits, checksum validation and atomic import/replace behavior.

### K5 — Major: proof must cover the shipped runtime and realistic desktop conditions

Root `npm run build` builds the web app; engine runtime bundling is a separate script. Tests can exercise new TypeScript while the browser loads stale committed runtime JavaScript.

Evidence: `package.json:11`, `packages/synth/scripts/bundle-runtime.ts:8`.

The current proof list also omits the minimum supported 1280×800 viewport. Fixed 960×600 faces at 200% require an explicit overflow/scale policy.

Evidence: `docs/reviews/how-it-works-2026-10-11.md:293`, `docs/design/workspace-spec.md:89`, `docs/design/plugin-spec.md:49`.

**Fix:** add runtime regeneration and artifact freshness checks, then coordinator browser checks against those artifacts. Include 1280×800, multiple instances, minimized windows, project switching and two-window editing. Extend audio proof to chunk invariance, bypass/reorder transitions, mixed dependency cycles, disconnected graphs, pad routing and nonlinear live-plus-playback parity. Measure end-to-end monitoring latency; LABS §64 is not a loopback measurement (`LABS.md:639`).

## 7. Remaining contradictions

| Severity | Contradiction and evidence | Concrete fix |
|---|---|---|
| **Major** | DK’s walkthrough uses Grind before W6a, calling it a utility, but DK2’s utility list contains only Blend, Utility, Crossover and Mix. `docs/reviews/how-it-works-2026-10-11.md:40`, `docs/reviews/how-it-works-2026-10-11.md:160`, `docs/reviews/how-it-works-2026-10-11.md:277`. | Use an existing effect for the DK branch example, or explicitly schedule a defined distortion implementation. |
| **Major** | Automation clips are listed as retired until P4.4, while the walkthrough needs shape blocks and the schema already supports them. P4.4 is the recorder. `docs/reviews/how-it-works-2026-10-11.md:143`, `packages/synth/src/schema/song.ts:82`, `docs/reviews/implementation-plan-2026-10-11.md:159`. | Retire only the unfinished recorder workflow. Preserve existing automation-pattern/block playback and editing. |
| **Major** | The walkthrough promises on-screen keys during DK, while P4.2 schedules the keys strip later. Existing roll/pad audition is a narrower capability. `docs/reviews/how-it-works-2026-10-11.md:47`, `docs/reviews/implementation-plan-2026-10-11.md:157`. | State exactly which live-input surface ships in DK; move the keys strip earlier if required by the acceptance story. |
| **Major** | The coverage document assigns Lite effects to workspace rack panels as later face candidates; DK requires faces for every module. `docs/design/coverage.md:19`, `docs/reviews/how-it-works-2026-10-11.md:18`. | Update coverage to the accepted AutoFace decision. |
| **Minor** | History is a separate registered window in DK but a Mixer tab in the workspace/coverage specs. `docs/reviews/how-it-works-2026-10-11.md:92`, `docs/design/workspace-spec.md:77`. | Choose one model, or explicitly define a detachable Mixer tab backed by the same view. |
| **Major** | The implementation plan still places Patch view and optional 3D later, and PF-E during Phase 3; DK places Routing/3D inside DK and PF-E after the later tracks. `docs/reviews/implementation-plan-2026-10-11.md:185`, `docs/reviews/implementation-plan-2026-10-11.md:194`, `docs/reviews/how-it-works-2026-10-11.md:264`, `docs/reviews/how-it-works-2026-10-11.md:279`. | Mark superseded schedule rows and maintain one authoritative dependency order. |
| **Major** | “Every parameter … anything can be cabled” ignores host-owned, note-driven, read-only and structural fields. `docs/reviews/how-it-works-2026-10-11.md:114`, `apps/web/src/pages/Synth/layouts.ts:77`, `packages/synth/src/schema/bay.ts:5`. | Publish separate capability flags for editable, automatable, cablable, host-owned and read-only values. |
| **Major** | Lyria Designer is called “the only paid button,” while Create, Voice and Library have other explicit paid actions. `docs/reviews/how-it-works-2026-10-11.md:90`, `apps/web/src/pages/Create.tsx:93`, `apps/web/src/pages/Voice.tsx:110`, `docs/reviews/implementation-plan-2026-10-11.md:94`. | Say it is that window’s generation action; preserve cost previews and explicit authorization across all pages. |
| **Major** | Four “not yet” lists must reach zero by DK5, while `retired.ts` includes features deliberately deferred beyond DK. Sing is also both a registered hidden window and retired. `docs/reviews/how-it-works-2026-10-11.md:94`, `docs/reviews/how-it-works-2026-10-11.md:132`, `docs/reviews/how-it-works-2026-10-11.md:267`. | Separate unfinished DK obligations from approved deferrals and phone-only components. Define reachability tests by capability/profile. |
| **Minor** | Older ownership guidance still describes Sonnet worktrees, while current rules require local clones. `docs/synth/PLAN.md:16`, `docs/workers/clones.md:3`. | Replace the active ownership section or prominently mark it historical. |

## Top 10 changes before DK1 starts

1. **Resolve live monitoring architecture** with a shared nonlinear bus/master example and explicit latency requirements. **R11**
2. **Choose versioned migration and compatibility semantics**, separating representation preservation from audible routing corrections. **R2, R7, R8, K4**
3. **Freeze normalized descriptors, port identities and buffer contracts**, including virtual endpoints and instance namespaces. **R1, R3, R4**
4. **Specify one combined routing dependency graph**, latency propagation and exact feedback-delay behavior. **R5, R6, R7**
5. **Complete domain-command contracts and reference cleanup**, especially deletion, branch operations and `apply_sound`. **D1–D3**
6. **Expand ParamBridge before faces depend on it**: arbitrary instances, native instruments, structural capabilities, grouped gestures and timed readback. **F2, F3**
7. **Split DK1 and freeze cross-lane interfaces**, with explicit file ownership and migration activation gates. **W1, W2**
8. **Assign missing work**: render jobs, analysis feeds, recovery/version/media dialogs, runtime bundles and state/service lifetimes. **C2, C3, F4**
9. **Publish the complete face manifest and phone compatibility policy**, including deficient layouts and old patch writers. **F1, K3**
10. **Rewrite acceptance and resource gates**, covering shipped artifacts, representative graphs, 1280×800, real live monitoring, serialized heavy checks and corrected schedule contradictions. **K1, K2, K5, §7**