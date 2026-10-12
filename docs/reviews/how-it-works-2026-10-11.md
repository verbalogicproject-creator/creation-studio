# How it all works (2026-10-11)

*Written by the Opus coordinator after the user approved the replan in plan mode. It supersedes `docs/synth/plans/how-it-all-fits-2026-10-02.md`.*

**Read this beside:**
- `implementation-plan-2026-10-11.md` (Phases 0–6 and the tracks);
- `docs/design/workspace-spec.md` (the desk);
- `docs/design/plugin-spec.md` (the faces);
- `docs/design/coverage.md` (every surface).

**What it settles:** how the new desktop frontend is built so that it is complete (no module, synth or panel forgotten), easy for linking an effect to a synth, and modular. It also says who builds what: Sol and Claude workers under the coordinator.

**User decisions in this replan:**

| Topic | Decision |
|---|---|
| Routing depth | **Full modular graph.** Any effect in any slot of any track, bus or master. Inside a chain: splits, parallel branches, dry/wet blends and feedback. Buses, groups, sends and an output picker. A real sidechain. Multi-out instruments. Modulation edges |
| Faces | **Auto face plus custom glass.** Every module gets a plugin-family face built from its layout map, and a test fails if one lacks a face. Hand-made glass for Pro EQ, Pro Filter, Acid, FM and the Drum Kit |
| Old Synth page | The desktop workspace ("the desk") is built behind `?desk=1` until the parity checklist passes, then becomes the desktop default. The old page stays the phone version |
| Workers | **Sol 6.1 at `high`** builds the big UI lanes; `xhigh` is kept for DSP spikes. Claude (the coordinator plus Sonnet) does contracts, engine, faces, integration and Chrome checks. At most 2 Sol and 1 Sonnet worker at a time |

---

## 1. One track, start to finish

A 145 BPM psytrance tune made in the desk. Each step names the surface, what it sends and what the engine does.

- **"New" in the commands** below means added in DK1.
- **Primitives** are `set`, `add`, `remove` and `update` (`packages/synth/src/commands.ts`).

| # | The user does | Surface | Sends | The engine |
|---|---|---|---|---|
| 1 | File → New from template, or Open a `.csp` | File menu (P2.3 registry) | Server `POST /api/songs` or the `.csp` import (P1.4) | Session loads the song; `compile(song)` builds the program |
| 2 | Adds Kick, PsyBass, Acid and a pad (LiteSynth) | Browser "Instruments and effects", drag to the channel rack | `add_track` envelopes (`addtrack.ts`) | New channels, each with an instrument node and an empty graph |
| 3 | Picks Sounds | Sounds window; the instrument face's preset strip | `apply_sound` | The instrument parameters and the Sound's chain arrive in one undo step |
| 4 | Writes a kick pattern and a rolling bass | Step sequencer and Piano roll windows | Pattern and note commands | Event source schedules the notes |
| 5 | Ducks the bass from the kick | Mixer strip, Duck | `update channels/<bass> {duckFrom}` | Note-timed gain ramp (`events.ts`) |
| 6 | Puts Pro Filter on the Acid | Drags "Pro Filter" onto the Acid's chain strip | **`add_insert {owner: acid, module: profilter, after: <last>}`** | `graph()` adds the node between the chain's last node and `out` |
| 7 | Rides the cutoff with an LFO | Right-click Cutoff → "Modulate with…" → LFO 1 | `add` modulator node plus a `connections` row | Bay evaluates every 128 frames; the knob shows a patina arc |
| 8 | Adds a parallel distortion branch to the bass | Routing view: right-click the bass's wire → "Add a parallel branch" → Grind (a utility until W6a) | **`add_insert` plus `connect_audio` ×3** (split, auto-Blend) | The split reuses one buffer; the branches are latency-aligned at the Blend |
| 9 | Sidechains the pad from the kick | Pad's Comp face, key port → picker "Kick, pre-fader" | **`set_key {owner: pad, node: comp, from: {owner: kick, tap: "pre"}}`** | The 4-input comp reads the kick's pre-fader buffer |
| 10 | Sends Acid to delay, delay into reverb | Mixer send matrix; delay return's sends | **`add_send`** on the channel and on the bus (`Bus.sends`, new) | The bus sends after its inserts; buses run in dependency order |
| 11 | Groups the drums | Mixer → New group, output pickers | **`add_bus {kind: group}`, `set_output`** | Children summed into the group's chain |
| 12 | Macro "Tension" on filter, reverb size and pad level | Macros window, "Connect to macro" | `connections` rows | Bay; one knob moves three ports |
| 13 | A filter sweep over the breakdown | Draws a shape and places it as a block | `shapes` + lanes/blocks | The shape clock drives a cable |
| 14 | Arranges intro → build → drop | Playlist window | Block commands | Event source |
| 15 | Plays an extra line live | Arms the Acid, plays keys (P4 MIDI later; the on-screen keys now) | Live arm | **The live path runs the full chain, sends and master** (new, §2) |
| 16 | Saves | Ctrl+S | Song save; journal entry (P1.1); `.csp` with `workspace` | — |
| 17 | Exports WAV, stems and MIDI for FL | Export dialog | `POST /api/songs/:id/export` with the revision (P0.4) | Render job (P1.2) off the main page; the files go to `~/Downloads/` |
| 18 | Reopens tomorrow | Open `.csp` | Import with ids remapped | The same sound (golden check), the same windows (workspace) |

---

## 2. The data flow

```
gesture ─▶ window or face ─▶ ParamBridge / command registry ─▶ envelope ─▶ song store ─▶ server (revision) + journal
                                                                               │
   faces, cables, meters ◀── applied values, T22 analysis feed ◀── engine ◀── compile(song)
```

**The song is the bus; the connections table is the patch bay.** Views never talk to each other.

### The desk

- **The session** owns the engine and the transport (P2.1). Closing a window never stops the sound.
- **The workspace store:** open windows, positions, plugin scale, cable mode and layouts.
  - It is saved into `.csp` as `workspace`.
  - It never copies song data: a window holds ids only, such as `{type: "plugin", owner: "acid", node: "pf1"}`.
- **The window registry** (`apps/web/src/desk/registry.ts`) is the only list of window types. The Windows menu, the layouts, Detach and the parity test all read it.

  | Window | Wraps today | Notes |
  |---|---|---|
  | Playlist | `PlaylistView` | Logic kept |
  | Piano roll | `RollView`, `RollGrid` | Logic kept |
  | Step sequencer | `DrumRoll` | Logic kept |
  | Channel rack | `RackView`, `AddTrackSheet` | Rows take dropped effects |
  | Mixer | `MixerView`, `TrackFxSheet`, `HqFxView`, `FxControls` | Rebuilt (P2.4): every strip, slots, the send matrix and pickers |
  | Routing | new | §2.3 |
  | Plugin window (one per insert node) | `PluginFrame` + face | `ProEqEditor`, `ProFilterEditor`, `VowelSection`, the lite effects |
  | Instrument window (one per channel) | `PluginFrame` + face + chain strip | `InstrumentPanel`, `FmFlow`, `DrumKitPanel`, `WavePreview`, `SampleBlock`, `EnvelopeEditor`, `MacroRow` |
  | Modulators | `ModulatorPanel` | Kit `Knob`, small glass |
  | Macros and surface | `MacrosView`, `SurfaceControls`, `MarkedSheet` | Kit `Knob` |
  | Shape editor | `ShapeEditor`, `XYPad` | Docks beside the Pro Filter |
  | Cables | `CableSheet`, `Wire` | The list form of the cable layer |
  | Sounds | `SoundSheet` | |
  | Samples, packs and kits | `SamplePicker`, `PackPanel`, `HitsPanel` | |
  | Magic | `MagicSheet` | |
  | Forge | `ForgeView` | Coverage gap; design pass in DK4 |
  | Lyria designer | `PromptDesigner` | Coverage gap; design pass in DK4; the only paid button, with its price |
  | Export | `ExportSheet` | A dialog |
  | History | new | The 3D/ridges/flat spectrum history (spec §4) |
  | Dev | `DevPanel`, `Bench` | Its lamps move to the status bar (`LiveLamp`, `SyncNotice`) |
  | Sing | `SingSheet` | Hidden until W5 |

  The pinned parts are not windows: the transport (`TransportBar`), the window bar and menus (`Header`), the browser, the status bar, `StartAudio` and `Unsupported`.
- **The command registry (P2.3):** every action has an id, a label, a key, a menu path and a context entry. Menus and the key map are generated from it.

### Faces and parameters

- **ParamBridge** (`packages/plugin-ui/bridge.ts`, PF3) is the one way a face touches a parameter:
  - `spec` (from the descriptor);
  - `get` / `set`;
  - `begin` / `end` (one undo step, or one host automation gesture);
  - `subscribe` (set and applied values);
  - `analysis` (T22);
  - presets and A/B;
  - `scale`.

  The studio adapter (`apps/web/src/pages/Synth/pluginbridge.ts`) reuses `insertParamsCommand` (`fx.ts`), the instrument parameter command (`store.ts`), `liveParam` (`audio.ts`), `useAppliedValues` (`applied.ts`) and `useModules`. A VST adapter (a mock now) passes the same contract test.
- **Faces** (`packages/plugin-ui/faces.ts`): `faceFor(descriptor)` returns a custom face or **AutoFace**.
  - AutoFace lays out the module's plates from `layouts.ts`, `fxlayouts.ts` or `MOD_ITEMS`, with the kit (`Knob`, `Segments`, `Latch`, `Meter`, `Port`). It uses the module's tint and a generic glass: an output meter for effects, the shape trace for modulators.
  - Custom glass: Pro EQ, Pro Filter, Acid, FM, Drum Kit.
  - Every parameter shows a `Port` (`data-port`), so anything can be cabled.
- **One parameter list, three consumers (E19).** A descriptor parameter is:
  - a cable port;
  - a `ParamBridge` parameter;
  - later, a VST automation ID.

  Its name is never renamed after shipping (CLAUDE.md rule).

### Around the song

- **Undo, journal and jobs** all hang off the same envelopes:
  - undo inverts a batch;
  - the journal (P1.1) stores the batches in IndexedDB and branches on conflict;
  - export and render are jobs (P1.2) that read a revision.
- **One analysis feed (T22):** the spectrum and meters are computed once, off the main thread, and read by the Pro EQ and Pro Filter glass, the meters and the History window.

### 2.1 No loose ends: the four tests

These tests are CI gates from DK1. Each one starts with a "not yet" list that must shrink to zero by DK5.

1. **Every module has a face.** Every descriptor in `apps/web/public/wam/*/` resolves through `faceFor`, and every parameter is placed or marked hidden. This extends today's layout tests.
2. **Every part has a home.** Every file in `pages/Synth/parts/` is used by a registered window, pinned part or face, or is listed in `desk/retired.ts` with a reason and a plan id:

   | Retired item | Plan id |
   |---|---|
   | Sing | W5 |
   | Record | P4.6 |
   | MIDI input | P4.1 |
   | "Pattern from a pack" | P3.2 |
   | Automation clips | P4.4 |
   | Freesound tab | P5.1 |

3. **Every window is reachable.** Each registry window has a command and a menu entry.
4. **Every face passes the state matrix:** rest, hover, focus, active, modulated and disabled (plugin-spec §3).

### 2.2 Routing: the full modular graph

**The schema** (the coordinator only: `schema/**`, `commands.ts`, `validate.ts`):
- **An insert patch is a real graph.**
  - `PatchEdge kind: "audio"` joins node ports. The implicit nodes `in` and `out` are the chain's input and output.
  - A node with several inputs sums them; an output feeding several nodes splits.
  - Feedback only through an edge with `delaySamples`.
  - **Migration:** a patch with no audio edges gets `in → n1 → … → out` from `executionOrder`, so every saved song plays exactly as before. The golden renders must not change.
  - The instrument patch is a graph too: its instrument node has no `in`; post-instrument nodes chain from it.
- **Utility modules** (new, native, cheap; each gets an AutoFace):

  | Module | What it does |
  |---|---|
  | Blend | Two inputs, dry/wet |
  | Utility | Gain, pan, width, phase |
  | Crossover | LR4, 3 bands, 3 outputs; later feeds Squash |
  | Mix | 4 inputs, each with its own gain |

- **Sidechain as a port.**
  - A module input port can have `role: "key"`. The node's `state.data.key = {owner, tap: "pre"|"post"}` names any channel or bus.
  - `Channel.sidechainFrom` migrates into it.
  - `comp` gets a 4-input build (main plus key).
  - Duck stays as it is.
- **Buses and master:**
  - `Bus.sends`, so delay can go into reverb, with a cycle check.
  - The master gets `mute` and `pan`.
- **Multi-out instruments.** The Drum Kit exposes per-pad outputs. A channel with `source: {channel, port}` takes one pad's output through its own chain and strip.
- **`mod` edges.** A modulator node's output into a parameter inside the same patch, compiled at block rate (128 frames) like bay cables. Per-sample modulation only for modules that declare `mod` input ports. None do today; FM and Wob may, after a CPU spike.
- **Domain commands** (so the UI never rewrites a whole patch):

  | Command | Notes |
  |---|---|
  | `add_insert`, `remove_insert`, `move_insert` | `remove_insert` also removes the node's edges and cables |
  | `connect_audio`, `disconnect_audio` | |
  | `set_bypass` | |
  | `add_bus`, `remove_bus` | `remove_bus` reroutes its users to the master and removes its sends and cables |
  | `set_output` | |
  | `add_send`, `remove_send` | |
  | `set_key` | |
  | `remove_track` | Removes its cables, note-clock shapes and key references; fixes the bug in `tracks.ts:70` |

- **`validate.ts`:**
  - bus and master patches are validated as well;
  - output and send targets must exist, with no cycles across buses;
  - key sources must exist, with no key loops;
  - cable parameters are checked against descriptors when descriptors are given.

**The engine** (Claude, lane C):
- `compile.ts` `chain()` becomes `graph()`:
  - it runs a topological sort over audio edges;
  - each node gets a summed input buffer (a `mix` unit when it has more than one input), and splits share a buffer;
  - feedback reads the previous block through a `delay` unit;
  - branches are latency-aligned at every merge.
- **Bus latency** is compensated (P2.5).
- **Key inputs** are wired for `role: "key"` ports.
- **Per-pad outputs** come from `sampler.ts`.
- **Live path parity:** `engine/live.ts` plays an armed track through its full chain, sends and master. This answers open decision Q4 with the full graph.
- **Golden checks:**
  - the sum of two branches equals the two branches rendered separately;
  - feedback with delay stays bounded;
  - a kick key makes the pad comp reduce gain;
  - old songs render unchanged.
- **CPU:** measured with `measure.ts` before and after, in phone units, and logged in LABS.

### 2.3 How the user links an effect to a synth

1. **Drag** an effect from the browser onto any of these:
   - a mixer slot;
   - a channel rack row;
   - an instrument window's chain strip;
   - a wire in the Routing view, where it is inserted.
2. **Mixer slots:** every strip (channels, returns, groups, master) has insert slots. The "+" key lists every effect descriptor, with search. Slots drag to reorder, and a latch bypasses them.
3. **The instrument window's chain strip:** the chain as mini-keys under the face. Click one to open its plugin window.
4. **The Routing view** (custom SVG, no new dependency):
   - every channel, chain node, bus and the master as a box;
   - ports by kind: round for audio, a notch for the key, hex for modulation, square for notes;
   - drag port to port;
   - right-click a wire for "Insert effect…" or "Add a parallel branch", which adds a Blend.
5. **Any knob:** the right-click menu offers "Modulate with…", "Connect to macro" and "Automate". The cable layer draws the result over the windows (spec §3).
6. **Sends and outputs:** the send matrix (tracks × buses), the output picker on each strip, and the key picker on any key port.

---

## 3. Boundaries

| Question | Answer |
|---|---|
| **Studio vs FL Studio** | The studio is where sounds are designed and tracks sketched to a finished mix. FL receives WAV, stems and MIDI exports (Phase 6 yardstick), and later the plugins themselves (PF-E). We do not rebuild FL's whole feature set (audio recording and comping come later) |
| **What becomes a VST** | Plugin-family faces with a Faust DSP: Pro EQ and Pro Filter first, then Grind, Squash, Wob and the instruments. Studio-only: the desk, playlist, mixer, routing, cables between modules, macros, shapes, Forge, Lyria. Natives (Drum Kit, Sample Synth, modulators) need a C++ port before they can be VSTs. Face ports hide in VST mode |
| **Lyria and Create** | Generation stays a priced click (Create, the Lyria designer). A take enters a song through the browser's "Generated takes": drag it to the playlist as an audio block, or into Forge to chop it into a kit. Judging and analysing never generate |
| **Phone** | The old Synth page stays the phone version (Lite profile, "On PC" chips). The desk is desktop-only (1280×800 and up). A phone light version is later (Q2) |
| **Parents (`~/projects/parents`)** | Not touched by this work. Parents work takes priority when the user calls for it; DK pauses at a stage boundary. Deadline 2026-10-23 |

---

## 4. One merged order of work

**Phase numbers** are the implementation plan's: Phases 0–6 plus the PF and Wob tracks. **DK** ("the desk") is the build track that runs Phase 1, Phase 2, PF3–PF4 and the routing graph together.

**How workers run:**
- Sol runs at `high` through recipe B, in a local clone `../cs-<task>` (`docs/workers/clones.md`). Codex cannot commit, so the coordinator commits after reading the diff.
- Sonnet runs as an `Agent` in a clone.
- Astra reviews at `high`, read-only, at the end of each stage (the user, 2026-10-11: `high` is enough for reviews).

| Stage | Lane | Owner | Work |
|---|---|---|---|
| **DK0** | Docs | Coordinator | This doc, the contradiction fixes, Astra's review |
| **DK1** | Contracts | Coordinator | `schema/project.ts` (the P1.4 format); the routing schema, migration, domain commands and validation (§2.2); `plugin-ui/bridge.ts` and its contract test; `desk/registry.ts` and `retired.ts` types; the four no-loose-ends tests |
| **DK2** | A | Sol | P1.1 journal, P1.3 versions, P1.4 routes, CLI and MCP (`.csp`/`.cspz`, with `fflate` licence-checked) |
| | B | Sol | Tokens and IBM Plex; the window manager (workspace store, snap, Tile, layouts, browser, status bar); the P2.3 command registry; the desk shell behind `?desk=1`; shared grid and gesture helpers deduplicated (roll, playlist, droll) |
| | C | Claude | P2.1 the session owns the engine; `graph()`, keys, P2.5, per-pad outputs, live parity; the utility modules and the 4-input comp; golden renders and CPU |
| **DK3** | B | Sol | Playlist, Piano roll, Step sequencer and Channel rack moved into windows |
| | A | Sol | The full mixer (P2.4): every strip including groups, slots, the "+" list, the send matrix, output and key pickers, bus and group create/delete, drop targets |
| | Kit | Sonnet | The PF3 kit with state-matrix tests, then AutoFace and the face registry |
| | Faces | Coordinator | Instrument face layout (the user looks first); custom glass for Pro EQ and Pro Filter (PF4, the curve maths moved from `proeq/` and `profilter/`), Acid, FM, Drum Kit; `pluginbridge.ts`; `PluginFrame` |
| **DK4** | A | Sol | The Routing view |
| | B | Sol | Modulators, Macros and surface, Shape editor, Cables, Sounds, Samples/packs/kits, Magic, Export dialog, the Dev lamps into the status bar |
| | C | Coordinator or Sonnet | The cable layer (spec §3 and §5.1); "Modulate with…", "Connect" and "Automate"; design pass and window for Forge and the Lyria designer (the user looks first) |
| **DK5** | Finish | Mixed | 3D history (spec §4) and Detach; workspace-token pass for Create, Edit, Studio, Voice, Projects, Costs and Library; dead code removed (`controls/index.ts`, the `EmptyView` leftovers, stale comments in `ab.ts` and `DevPanel`). The parity "not yet" lists reach zero, the desk becomes the desktop default, and Astra reviews the whole desk |

**After DK, on the desk:**
- **Phase 3:**
  - P3.4 / P3.4c: the Pro Filter Stage B+/C DSP. Its UI goes into its face.
  - P3.1, P3.2, P3.3, P3.5–P3.7.
- **Phase 4:** MIDI, recording and the Record key, which each leave `retired.ts`.
- **Phase 5:** content-aware arrangement.
- **The Wob track** after 2026-10-23:
  - W3: Wob, an AutoFace plus a custom glass;
  - W6a: Grind;
  - W6b: Squash, on the Crossover.
- **PF-E:** the CLAP spike.
- **Phase 6:** the yardstick.

**Ordering rules:**
- DK1 lands before any lane starts, because every lane builds on its contracts.
- Lane B merges before lane A whenever both touch `apps/web/src/desk/`.
- Lane C's `graph()` must merge before the mixer and Routing view use the new commands at runtime. Their unit tests run on the DK1 commands alone.

---

## 5. Proof

**At each stage:**
- typecheck, tests, build and the sellable licence audit;
- a Chrome check by the coordinator (new `~/pw/desk-*.mjs`) at 1920×1080 and 2560×1440, with faces also at 100 % and 200 %;
- Astra's read-only review;
- the user's look.

**The tests:**
- the four no-loose-ends tests (§2.1);
- the routing command tests, including the cleanup when a track or bus is deleted;
- the graph golden checks (§2.2);
- the bridge contract test (studio and mock VST adapters);
- the boundary test: `packages/plugin-ui` never imports `apps/web` or a store.

**In Chrome:**
- every registry window and every module's face opens with 0 page errors;
- dropping an effect on a synth changes the meter;
- a parallel branch can be built;
- the pad can be sidechained from the kick;
- the cable modes cycle with C.

**Ear gates** (a render in `~/Downloads/` the user approves):
1. After DK2 lane C: the golden song through `graph()`, which must sound unchanged.
2. After DK3: the §1 track up to step 11.
3. After DK5: the whole §1 track.

**Phase 6, the yardstick:** the user makes the §1 track from scratch in the desk, exports it and opens it in FL Studio.

---

## 6. Risks

| Risk | Guard |
|---|---|
| CPU with graph branches and many windows | `measure.ts` before and after `graph()`; meters and faces on one requestAnimationFrame loop (`meters.ts`); hidden and minimised windows stop drawing; 3D under 2 ms per frame |
| Old songs sound different after the edge migration | A migration test over a read-only copy of the real songs; the golden renders must not change |
| Live latency with the full chain | Re-measure LABS §64 with live parity on; if the full chain costs too much, a per-track "light monitor" switch (a user choice, never silent) |
| Merge conflicts between Sol lanes | Disjoint "Files you own"; B merges before A in `desk/` |
| Sol quality slips (the bake-off had native selects and middle dots) | Each brief lists the spec's bans; the state-matrix tests; one fix pass |
| The webview inside a VST (PF-E) | The face never imports `apps/web`, and it talks only to `ParamBridge` (boundary test); the spike comes after PF4 |
| The wrapper licence stack (clap-wrapper, choc, VST3 SDK, iPlug2) | Unverified; check before PF-E. Never JUCE |
