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
| Workers | **Sol 6.1 at `high`** builds the design-heavy lanes (mixer, editors, Routing view); mostly mechanical lanes (preset data, CLI and MCP wrappers) run at `medium` (the user, DK3); `xhigh` is kept for DSP spikes. Claude (the coordinator plus Sonnet) does contracts, engine, faces, integration and Chrome checks. At most 3 Sol and 1 Sonnet worker at a time (raised from 2 Sol in DK3: commands are about 15 % of a run, and workers run focused tests only) |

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
| 8 | Parallel compression on the drums | Routing view: right-click the drum group's wire → "Add a parallel branch" → Comp | **`add_branch {edge, module: comp}`**: one command adds the split, the Comp and a Blend | The split reuses one read-only buffer; the branches are latency-aligned at the Blend |
| 9 | Sidechains the pad from the kick | Pad's Comp face, key port → picker "Kick, pre-fader" | **`set_key {owner: pad, node: comp, from: {owner: kick, tap: "pre"}}`** | The 4-input comp reads the kick's pre-fader buffer |
| 10 | Sends Acid to delay, delay into reverb | Mixer send matrix; delay return's sends | **`add_send`** on the channel and on the bus (`Bus.sends`, new) | The bus sends after its inserts; buses run in dependency order |
| 11 | Groups the drums | Mixer → New group, output pickers | **`add_bus {kind: group}`, `set_output`** | Children summed into the group's chain |
| 12 | Macro "Tension" on filter, reverb size and pad level | Macros window, "Connect to macro" | `connections` rows | Bay; one knob moves three ports |
| 13 | A filter sweep over the breakdown | Draws a shape and places it as a block | `shapes` + lanes/blocks | The shape clock drives a cable |
| 14 | Arranges intro → build → drop | Playlist window | Block commands | Event source |
| 15 | Plays an extra line live | Arms the Acid and plays the piano roll's keys or the drum pads (today's `pressNote`; the keys strip is P4.2 and MIDI is P4.1) | Live arm | Live notes are heard through the chain, sends and master: the architecture is decided by the DK1b spike (§7.1) |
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
  | Lyria designer | `PromptDesigner` | Coverage gap; design pass in DK4. Its Generate key is a paid click that shows its price, like the paid actions on Create, Voice and Library |
  | Export | `ExportSheet` | A dialog |
  | History | new | The Mixer's History tab (spec §4), which can also be detached as its own window over the same view |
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
  - Every parameter declares capability flags: editable, automatable, cablable, host-owned, read-only. Only cablable parameters show a `Port` (`data-port="<node address>#<param>"`). Host-owned (tempo, note-driven), read-only (reduction meters) and structural fields (samples, pads, follower source) are never cable targets.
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

These tests are CI gates from DK1e. Each item sits in exactly one of three lists:
- **DK obligations:** must reach zero by DK5.
- **Approved deferrals** (`desk/deferred.ts`): each has a reason and a plan id, and stays until that plan step.
- **Phone-only** (`desk/phone.ts`): kept for the phone page and not used by the desk.

1. **Every module has a face.** The face manifest (`packages/plugin-ui/manifest.ts`, §7.6) lists every descriptor in `apps/web/public/wam/*/` with its layout or custom renderer and its hidden, read-only, host-owned and structural parameters. Every cablable parameter is placed. A generic "More" plate does not count as placed.
2. **Every part has a home.** Every file in `pages/Synth/parts/` and `pages/Synth/controls/` is used by a registered window, pinned part or face, or sits in `deferred.ts` or `phone.ts`.
   - **Approved deferrals:**

     | Item | Plan id |
     |---|---|
     | Sing | W5 (a hidden registry entry, not listed twice) |
     | Record key | P4.6 |
     | MIDI input | P4.1 |
     | Keys strip | P4.2 |
     | "Pattern from a pack" | P3.2 |
     | Modulation recorder and the "Create automation clip" menu item | P4.4 |
     | Freesound tab | P5.1 |

     Existing shape blocks keep working: placing, playing and editing them is a DK obligation.
   - **Phone-only:** `ViewNav`, `ParamControl` (its desktop behaviour moves into the kit and the bridge), `EmptyView` (the phone's Patch placeholder) and the phone's `controls/*`. Any DOM-free helpers are shared with the kit.
3. **Every window is reachable.** Each registry window has a command and a menu entry. A Chrome script (`~/pw/desk-reach.mjs`) also opens each one, its nested dialogs and its error states, so the check tests behaviour, not imports.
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
- **Each stage ends with a concise review by the coordinator:** findings with their severity, plus improvements for the next stage, in `docs/reviews/dk<stage>-review.md`. The user chose this on 2026-10-11, in place of an Astra run per stage. Astra (`high`, read-only) runs only when the user asks.

| Stage | Lane | Owner | Work |
|---|---|---|---|
| **DK0** | Docs | Coordinator | This doc, the contradiction fixes, Astra's review |
| **DK1a** ✅ | Identities | Coordinator | The state and service registry (§7.9); normalized module facts with ports (§7.3); node addresses and reserved ids (§7.3); the workspace format and its id remapping; the reference walker (§7.5). Preinstall the dependencies (`@fontsource` IBM Plex Sans and Barlow, `fflate` as a direct dependency, licences checked) |
| **DK1b** ✅ | Engine spikes | Coordinator | Live monitoring (§7.1); buffers per port, feedback and the combined dependency graph (§7.2, §7.4); prototypes and fixtures only. Nothing executable reaches the old runtime |
| **DK1c** ✅ | Graph schema | Coordinator | The module preset schema and `apply_preset` (§7.11); song format v2, the migration and compatibility policy (§7.2); domain commands (§7.5); `validate.ts`; `apply_sound` v2; the phone's writers (`fx.ts`, `hqfx.ts`, `tracks.ts`, `sounds.ts`) moved onto the domain commands |
| **DK1d** ✅ | Persistence | Coordinator | `schema/project.ts` (`.csp`/`.cspz`), journal and revision boundaries, versions, job APIs, migration entry points (§7.2) |
| **DK1e** ✅ | UI contracts | Coordinator | `ParamBridge` v1 (§7.7), the pure layout data moved into `packages/plugin-ui/layouts/` (§7.6), the face manifest, `desk/registry.ts` with placeholder factories, the opener `openPlugin(address)`, drag payload types, port anchors, the four tests |
| **DK2** ✅ | A | Sol | In narrow briefs, one after another: P1.1 journal; P1.2 render jobs; P1.3 versions; P1.4 routes, CLI and MCP; the Project window with Versions, Recover and Missing media |
| | B | Sol | Tokens and IBM Plex; the window manager (workspace store, snap, Tile, layouts, browser, status bar); the P2.3 command registry; the desk shell behind `?desk=1`; shared grid and gesture helpers deduplicated (roll, playlist, droll) |
| | C | Claude | P2.1: the session owns the engine (the session API lands first, so A and B build on it), plus the coexistence rules (§7.9); `graph()`, keys, latency (P2.5), pad outputs, live monitoring from the DK1b decision; the utility modules and comp 2.0; the T22 feed with per-instance taps; runtime bundle regeneration and its freshness test; golden renders and the whole-song benchmark |
| **DK3** ✅ (updated after the DK2 review) | Step 0 ✅ | Coordinator | Before any lane starts:<br/>• the studio adapter `pluginbridge.ts`, passing `bridgeContract` with the real store and engine values;<br/>• `DragPayload` song and pack-file kinds;<br/>• window bodies registered through `Desk.tsx` `bodyOf`;<br/>• `~/pw/desk-reach.mjs` (every built window and dialog, 0 page errors, on the check song);<br/>• the receipts kept in the sidecar only (DK2 finding 4);<br/>• the briefs, with the test rules (workers run focused tests, the coordinator runs the whole suite) |
| | B | Sol (wave 1) | The Playlist, Piano roll, Step sequencer and Channel rack moved into windows, with their logic kept and `grid.ts` reused. The Project window gets the desk tokens and a dated version list (finding 3) |
| | A | Sol (wave 1) | The full mixer (P2.4), on the DK1c commands that the graph engine now runs:<br/>• every strip, including groups;<br/>• slots, with the "+" list of every effect and the utilities;<br/>• the send matrix, including bus to bus;<br/>• output and key pickers (any channel or bus, before or after the fader);<br/>• pad outputs (`set_pad_output`) and parallel branches (`add_branch` with a Blend);<br/>• bus and group create and delete;<br/>• drop targets;<br/>• strip meters from the ring |
| | Kit | Sonnet (wave 1) | The PF3 kit with state-matrix tests, then AutoFace and the face registry for all 24 modules |
| | P (presets) | Sol (wave 2, after A or B merges) | Factory presets, at least 4 per module (§7.11), for all 24 modules, the four utilities included, with audition renders for the user's ear; the server routes for user presets; reading presets and Sounds moves into `synth/node` so the CLI and MCP list them too (`studio sounds`, MCP `list_sounds`, `list_module_presets`) |
| | M (agent surface) | Sol (wave 2) | The CLI and MCP catch up with DK1–DK3 (audit of 2026-10-11): a `command_schema` tool and `studio song commands` (the JSON schema of `Command`, the routing commands named in `apply_commands`, examples); versions, restore and branch (`studio song versions/restore/branch`, MCP `song_versions`, `restore_version`, `branch_song`; P1.4 promised them); the module catalogue (`studio modules [id]`, MCP `list_modules`, `module_spec`: parameters, ranges, ports); MCP `export_song` with `render_job_status` and `cancel_render_job`; `relink`/`missing` for project media. New tools live in their own files (`packages/mcp/src/synth-tools.ts`, `packages/cli/src/song-tools.ts`), registered by one line each, so AL0 merges beside them |
| | AL0 | Sonnet (wave 2, after Kit) | The AL track's first step (§7.13): the listening report from what we already measure, `studio listen` and MCP `listen_take`, spectrogram PNGs. It does not touch the desk |
| | Faces | Coordinator | • **Pro EQ and Pro Filter glass** (PF4): the curve maths moved from `proeq/` and `profilter/`, the band strip, the spectrum backdrops on the T22 feed (`transport.spectrum`), presets and A/B. This is where the features the user found missing arrive.<br/>• Acid, FM and the Drum Kit.<br/>• `PluginFrame`; the instrument face layout (the user looks first).<br/>• The comp meter checked in Chrome (finding 5) |
| **IF** ✅ | Instrument faces | Coordinator designs, Sonnet, Terra, Sol | Psy Bass, Acid, FM, Lite Synth, Kick and the Drum Kit as hand-made faces (`docs/design/instrument-spec.md`), with the kit's envelope graph, step lane, key strip, ratio drum and wave glyphs |
| **DK4** ✅ | A | Sol | The Routing view |
| | B | Sol | Modulators, Macros and surface, Shape editor, Cables, Sounds, Samples/packs/kits, Magic, Export dialog, the Dev lamps into the status bar |
| | C | Sol (cables), coordinator (Forge, designer) | The cable layer (spec §3 and §5.1); "Modulate with…", "Connect" and "Automate" on every control (`ParamBridge.menu`); Forge and the Lyria designer as windows |
| **DK5** ✅ | Finish | Mixed | 3D history (spec §4) and Detach; workspace-token pass for Create, Edit, Studio, Voice, Projects, Costs and Library; dead code removed (`controls/index.ts`, the `EmptyView` leftovers, stale comments in `ab.ts` and `DevPanel`). The parity "not yet" lists reach zero, the desk becomes the desktop default, and a concise review of the whole desk (Astra if the user asks) |

**The engine tracks (from 2026-10-12, plan `docs/synth/plans/wavetable-psyfx-2026-10-12.md`):** WT (the Wavetable instrument), FX (the Psy FX instrument) and RV (Space 3D, the reverb).

| Track | Done | Next |
|---|---|---|
| **WT** | WT0 to WT2 ✅ (engine, tables, import); **WT3 ✅** the Wavetable face with the kit's `Tabs` and `Rail` (the frame stack, tabs, rail, table picker, read-only table frames on the bridge). The Instrument faces were also made compact with tabs (one tabbed deck, a rail for macros or output) at the user's request | **WT4 ✅** the thirty Wavetable Sounds (leads, pads, plucks, basses, psychedelic), auditioned soloed and measured |
| **FX** | FX0 and FX1 ✅; **FX2 ✅** the Psy FX step sequencer (16 to 64 steps, tempo-synced with swing, five lanes, seeded chance, deterministic from the song frame; three sequencer mod sources; report `docs/workers/reports/fx2.md`) | **FX3 ✅** the Psy FX face (the sweep glass drawn from the DSP's curves, tabs, the Time and output rail, the Sequencer tab; report `docs/workers/reports/fx3-face.md`, LABS §89). **FX4 ✅** forty Psy FX Sounds (risers, downlifters, zaps and lasers, impacts, textures; some sequenced), now 157 factory Sounds with WT4's; a level pass set one-shots to peak about -4.5 dBFS and textures to RMS about -17 dBFS. The Psy FX optimisation ✅ removed four zero-weight phaser stages (8.42 to 7.22 % of a phone core per voice, every Sound sample-identical; LABS §90) | A Grok finding on the Psy FX sequencer's gate tick after a voice sleeps is briefed, not merged (`docs/workers/briefs/grok-fixes.md`) |
| **RV** | RV0 and RV1 ✅ | RV2 to RV4 |

**Track SG, the glassbox surface graph and the grounded Copilot (from 2026-10-12, plan `docs/workers/briefs/sg-plan.md`):** the next step of the L track (§7.12). A deterministic graph of the DAW's declared facts grounds the Copilot, and SAG gives the desk a stable identity for every control. Reviews: `docs/reviews/kg-rag-cookbook-2026-10-12.md` (the pattern it follows), `terra-review-2026-10-12.md` and `terra-fixes-2026-10-12.md`.

| Phase | What | State |
|---|---|---|
| **SAG** | `data-sag-id` on every interactive control, the declared `apps/web/public/sag-surface.json`, `window.__sag` (list, find, open, act), bridge verbs `ui.*`, MCP `desk_*`, `studio desk`, the geometry sweep `apps/web/scripts/sag-geometry.ts` | ✅ (LABS §76); a fix lane made `__sag.open` report a window only once its identity is drawn (LABS §85) |
| **Journeys** | The director package's eight DAW journeys and the Journeys window | ✅ |
| **SG0** | `packages/glassbox` (the generic core) and the DAW graph `packages/synth/surface-graph.json` (drift-gated), `studio surface check`, `show` and `find` | ✅ (LABS §77) |
| **SG1** | 39 candidate findings from LABS and the Copilot rules; the coordinator admitted 34, rejected 2 and kept 3 as candidates | ✅ |
| **SG2** | Findings in the graph, deterministic retrieval, the song overlay, budgeted packing with a receipt, the evidence gate before any model call (clarify with candidates) | ✅ (LABS §79) |
| **SG3** | Derived cites, the citation gate, the noop envelope, refusals that name findings, `studio surface relocate` | ✅ (LABS §81; `docs/workers/reports/sg3.md`) |
| **SG4** | SAG declarations joined to the graph; the Copilot's workspace context (focused and open windows, selection) | ✅ (LABS §78) |
| **SG-UI-a, b, c** | The Glassbox window; the Findings window (admission review); the grounded Copilot window (chips, cited steps, clarify, nothing to do, withheld, the receipt tape) | ✅ (LABS §82) |
| **SG gaps** | Mixer strip parameters and saved presets grounded; relevant clarify candidates | ✅ |
| **SG5** | The evaluation harness (`studio copilot eval`, retrieval-only checks, the naive A/B). Five coordinator seed queries stand in; the user's 20 or more queries are missing | Harness ✅ (LABS §84). Live A/B not run; model quality is NOT_ESTABLISHED until it is |
| **Keys gate** | Every key of every instrument pressed through SAG and judged by its director journey (`apps/web/scripts/keys-gate.ts`, the dev-only `__director`) | ✅ merged (LABS §87). The second browser run passed: 9 instruments, 545 keys, every journey complete, stopped and playing (`docs/reviews/keys-gate-run2.json`). It also found the output passing 0 dBFS, which the output guard below fixed |
| **Faces check** | One script that opens every face and the new windows, clicks every tab, checks heights, clipped controls and errors, and makes a contact sheet (`apps/web/scripts/faces-check.ts`) | Briefed (`docs/workers/briefs/faces-check.md`); the script is not in the tree yet |
| **Grok's SG-wave review** | 4 Major, 2 Minor (`docs/reviews/grok-wave-oct12.md`) | Majors 1 and 3 fixed (cloud asks pack to the provider's real budget; a billed but unusable reply settles to its usage). Major 2 (price both repair rounds), Major 4 (the Psy FX sequencer tick) and the Minors are briefed |

**Phase 3 and the inventory items (2026-10-12):**

| Item | What | State |
|---|---|---|
| **P3.1** | Playlist lane mute latch and reorder (drag, Alt+Up/Down, the lane menu), one undo step | ✅ |
| **P3.2** | Drum patterns from a pack's MIDI files: list, hear on the kit, load as a new pattern in one undo step, unmapped notes listed | ✅ |
| **P3.3** | Export options (WAV 16 or 24 bit or 32 float, 44.1 or 48 kHz by soxr) in the Export sheet; the release report (integrated loudness, true peak, range against streaming targets) in the result, as a file beside the export, on the sheet, in `studio song export` and in MCP `export_song`. The CLI and MCP have no bit-depth or rate flag | ✅ |
| **P3.4** | Pro Filter Stage B+ (0.2.0): Comb, Formant and Phaser types, 6 dB slope, Stereo/Mid/Side, the vowel A to B morph, six presets, the face's controls; legacy audio bit-identical (`docs/reviews/p34-profilter-b-report.md`) | ✅ |
| **P3.4c** | Pro Filter Stage C (engine and patch bay work) | Not started |
| **P3.5** | FM face: ghost envelope curves for the two unselected operators | ✅ |
| **P3.6** | The real CPU readout in the transport bar and status bar (chunk render time against audio time, a 10 s peak, ring depth, underruns), apart from the descriptor budget (`docs/reviews/p3.6-cpu-report.md`) | ✅ (the browser checks were left to the coordinator) |
| **P3.7** | A keyed compressor's gain reduction read live on the duck row and the desk's insert rows; no signal reads as "No signal" | ✅ |
| **Output guard** | A fixed -1 dBFS limiter after the master strip when the master has an active limiter, and a dedicated guard at the browser destination. The saved check song had peaked at +4.5 dBFS through limiter, then Pro EQ boost; it now peaks at -1.0 (LABS §91) | ✅ |
| **Song end** | `lengthBeats` on the song (optional; absent follows the last block); one helper (`songEndBeat`) read by unroll, `songLength`, `arrangementEnd`, export and render; the ruler's End marker is a handle | ✅ |
| **INV-047 Playlist extras** | A sections row (add, rename, resize, delete), adaptive snap with a grid name, loop handle keys, pattern search | ✅ |
| **INV-036 Kick and bass fit** | The kick's tail against the first bass note (30 to 120 Hz overlap, a verdict), measured offline on one rendered bar (`POST /api/songs/:id/fit`) and live from the analysis feed; a lamp on the bass strip | ✅ |
| **INV-051 Modulation recorder** | Arm a macro or surface control, ride it while playing, the moves thinned in memory, one envelope per control on stop (punch over an existing take); a Rec key on each macro | ✅ |
| **INV-044 Drive insert** | A Drive effect (Soft, Tube, Tape, Hard, Fold, Bit), presets | ✅ Merged with an Eco/HQ switch: HQ (4x) meets −60 dBc in every shaping mode at 6.1–7.2 % of a phone core; Eco (1x ADAA) 2.2 %; LABS §102 |
| **INV-011 Track freeze** | Render a track to an audio asset and play it through the strip; stale by hash; unfreeze one undo step; `Channel.frozen` | ✅ (a frozen four-voice Psy FX: 15.5 to 0.2 % of a PC core) |
| **INV-016 Modulators everywhere** | Modulators in insert, bus and master patches, their parameters as cable targets; validation in `validate.ts` | ✅ |
| **INV-015 Bus latency** | Keys from latent channels and buses aligned, stems and freeze aligned, the transport's latency figure | ✅ (LABS §100) |
| **INV-013 Insert taps** | Up to four on-demand pre and post taps; Pro EQ and Pro Filter draw input and output | ✅ (LABS §98) |
| **INV-008 Time-stretch** | Audio patterns follow the tempo with the pitch kept (`stretch.mode`, Signalsmith Stretch, MIT) | ✅ (about 2.2 % of a core per stretched block) |
| **INV-043 Pro Compressor** | `procomp`: lookahead, auto release, keyed sidechain, transfer curve face, six presets | ✅ (1.94 % of a phone core; LABS §97) |
| **INV-035 Perc** | Hats, shakers, rides, claps, snares, toms; 16 Sounds | ✅ (4.5 % for four voices, above the 2 % target: open; LABS §99) |
| **Pro EQ listen** | Per-band listen (0.2.0), zero cost when off | ✅ |
| **Voice feed** | The Wavetable face draws the live post-FM cycle; the Psy FX playhead follows the engine | ✅ (LABS §101) |
| **SG1b** | 44 findings from LABS §72 to §95; 38 admitted, 6 candidates; evidence counts surface identity only | ✅ |

**DK3 exit gates:**
- `desk-reach.mjs`: every built window opens with 0 page errors.
- Built windows: Playlist, Roll, Steps, Rack, Mixer, Plugin and Instrument.
- The state-matrix and preset "not yet" lists shrink by every face and module done.
- The user looks at the Pro EQ and Pro Filter faces.

Concurrency: at most 3 Sol and 1 Sonnet at once (from DK3). Lane M needs no desk lane, so it starts beside wave 1; P and AL0 follow when A or B and the Kit merge.

**Reviews (from 2026-10-12):** after each merge wave, Grok 4.7 at `medium` reviews the merged code read-only (`--sandbox read-only --permission-mode plan`, the brief pattern in `docs/workers/briefs/grok-dk4-review.md`); its Major findings are fixed before the next wave, its Minor ones go to a fix lane. The coordinator's stage review stays.

**Saving Sol's time** (measured on DK2: about 2.5 h a lane, of which about 20 min ran commands; the rest is reading and reasoning, about 300k tokens):
- a gap check before launch: the coordinator checks each brief against the code for missing commands, fields and targets;
- a missing contract never stops a lane (`rules.txt` 12): build the rest, leave that piece out, report it;
- briefs name the exact sections to read and paste the signatures to call, instead of whole specs;
- workers typecheck while they work (`npx tsc -p apps/web --noEmit`) and build once at the end;
- follow-up fixes resume the same run (`codex exec resume`) rather than starting fresh.

**After DK, on the desk:**
- **The L track** (§7.12): the local LLM. L1 and L2 (the local provider and the Copilot) are done, and Track SG (above) has grounded the Copilot; the local model stays Qwen3.5-9B (LABS §71), with Claude Haiku 5.5 as a paid option per ask.
- **The AL track** (§7.13): AI listening, ears for Claude and the local model. AL0 and AL1 are done. **AL2 is done** (fingerprints: Chromaprint through ffmpeg for exact and re-encoded matches, our landmark index for excerpts with offsets; indexing on library entry and a resumable backfill; `studio fingerprint`, `studio identify`, MCP `identify_audio`; LABS §88). **AL3 is done** (the Ears window, a tuner, momentary and short-term loudness, tempo follow, MCP `listen_live`; `docs/workers/reports/al3.md`); its live identify is bound to AL2's landmark index (`apps/server/src/ears.ts`). AL4–AL6 and FT0–FT2 follow. Qwen2.5-Omni's own hearing was tried and is too coarse to be the ears (LABS §71).
- **Phase 3:**
  - Done: P3.1 to P3.7 except P3.4c (the Pro Filter Stage C engine work), see the table above. The inventory lanes are merged too: Drive with Eco/HQ, freeze, modulators everywhere, bus latency, insert taps, time-stretch, the Pro Compressor and Perc (the table above).
- **Phase 4:** done except P4.5 (loopback latency calibration).
- **Phase 5:** content-aware arrangement.
- **The Wob track** after 2026-10-23:
  - W3: Wob, an AutoFace plus a custom glass;
  - W6a: Grind;
  - W6b: Squash, on the Crossover.
- **PF-E:** the CLAP spike.
- **Phase 6:** the yardstick.
- **The Oracle track** (the user, 2026-10-13; plan `docs/synth/plans/oracle-2026-10-13.md`): local GPU models in the studio and **Oracle**, a generative desk instrument (a clip-launcher grid plus a keyboard phrase player).
  - C1: the GPU service (`packages/gpu`), Split stems, Groove capture.
  - C2: the Oracle core (quantised launch, recording as audio blocks, the key/tempo gate, the stem switch).
  - C3: prompt knobs, Continue this loop, MiniMax quote cells.
  - C3b: the live Lyria row.
  - C4: the Copilot fills the grid.
  - Parallel lanes: Wavetable W3 and W4, the limiter's true-peak mode, LFO sync to the bar. Phone motion moves to the future roadmap.

**Ordering rules:**
- DK1 lands before any lane starts, because every lane builds on its contracts.
- Lane B merges before lane A whenever both touch `apps/web/src/desk/`.
- The v2 migration stays switched off until lane C's `graph()` merges: no v2 song may reach the old compiler.
- Lane C's `graph()` must merge before the mixer and Routing view use the new commands at runtime. Their unit tests run on the DK1 commands alone.

---

## 5. Proof

**At each stage:**
- typecheck, tests, build and the sellable licence audit;
- a Chrome check by the coordinator (new `~/pw/desk-*.mjs`) at 1920×1080 and 2560×1440, with faces also at 100 % and 200 %;
- the concise stage review (`docs/reviews/dk<stage>-review.md`);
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

---

## DK progress

- **DK1a done (2026-10-11).** It added:

  | Piece | File |
  |---|---|
  | `ModuleSpec`: ports, categories, parameter capability flags | `packages/synth/src/schema/spec.ts` |
  | Node addresses and reserved ids | `schema/address.ts` |
  | The workspace format and its id remapping | `schema/workspace.ts` |
  | The reference walker | `packages/synth/src/refs.ts` |
  | The state and service registry, with a test that fails on an unlisted store | `apps/web/src/desk/state.ts` |

  - **The page's lists:** `NOTE_DRIVEN` and `HOST_WRITTEN` now come from the spec.
  - **One deliberate difference from the page:** the spec treats a descriptor's `hidden` parameter (kick's `accent_on`) as host-owned, so not cablable. The page's cable picker (`bay.ts` `sliderLike`) still offers it until it reads the spec in DK1e.
  - **Checked on the real data:** the walker read 366 references across the 36 real songs, with none dangling and no reserved-id collisions.
  - **Gates:** 142 files and 2,532 tests passed (25 skipped); typecheck, build and the sellable audit passed.
- **DK1a review:** `docs/reviews/dk1a-review.md` (one finding fixed, three improvements carried into DK1b).
- **DK1b done (2026-10-11).** It added:
  - the graph planner (`engine/graph.ts`), the routing dependency graph (`engine/deps.ts`) and the feedback ring (`engine/ringdelay.ts`);
  - `moduleInfoOf`, one module-facts builder for both loaders;
  - the bundle freshness test (the committed bundles were stale; now rebuilt).

  The live spike (LABS §66) recommends **option A, the shared graph**: B and C clip at +1.8 dBFS, and A costs 4.5 % of a block. **The user chose A (2026-10-11).** Review: `docs/reviews/dk1b-review.md`.
- **DK1c done (2026-10-11).** It added:
  - song format 2 (graph patches, keys, bus sends, master pan and mute);
  - the upgrade on parse;
  - the compiler on explicit chains;
  - the v2 validation rules;
  - 18 routing and preset commands with exact undo;
  - `apply_sound` v2 and the preset schema;
  - the page's writers moved onto the commands.

  **One deliberate deviation from §7.2:** format 2 is live now, because all 36 real songs compile to the identical program. Review: `docs/reviews/dk1c-review.md`.
- **DK1d done (2026-10-11).** It added the project file and its safe archive (`schema/persist.ts`, `project.ts`), asset relinking on import, the journal's replay rule (apply, done, branch or refuse), and the version and render-job contracts. Review: `docs/reviews/dk1d-review.md`.
- **DK1e done, so DK1 is complete (2026-10-11).** It added:
  - `packages/plugin-ui`: the layouts as pure data, ParamBridge v1 with a mock and the contract, the face manifest for 20 modules, and the gates;
  - `apps/web/src/desk/`: the window registry, the commands, the drag payloads, and the deferred and phone-only lists;
  - all five no-loose-ends gates, live with exact "not yet" lists.

  Review: `docs/reviews/dk1e-review.md`.
- **DK2 done (2026-10-11).** Review: `docs/reviews/dk2-review.md`.
  - **A (Sol):** Phase 1 persistence: the journal, render jobs, versions, `.csp`/`.cspz` with the CLI and MCP, and the Project window's content.
  - **B (Sol):** the desk shell behind `?desk=1`.
  - **C (coordinator):**
    - the session owns the engine;
    - the graph engine (36/36 real songs compile identically) with P2.5 bus latency compensation;
    - Blend, Utility, Crossover and Mix;
    - comp 2.0 with a key;
    - Drum Kit pad outputs (`Channel.source`, `set_pad_output`);
    - shared monitoring (§7.1 option A, LABS §68);
    - the T22 analysis feed and the whole-song benchmark (LABS §69).
- **DK3, IF, DK4 and DK5 done (2026-10-12).** Review: `docs/reviews/dk3-dk5-review.md`; Grok's reviews: `docs/reviews/dk4-grok-review.md` and `dk5-grok-review.md`.
  - **DK3:** the studio bridge (`pluginbridge.ts`, passing `bridgeContract`); the kit, the state matrix and AutoFace; Pro EQ and Pro Filter faces; the Mixer; the editor windows; lane M (CLI and MCP); AL0; factory and user presets.
  - **IF:** six hand-made instrument faces.
  - **DK4:** the Routing view; the panel and tool windows; Forge and the Lyria designer; the cable layer and the parameter menu on every control.
  - **DK5:** the token pass; Detach; History (the master's spectrum over time in 3D); the desk is the desktop's Synth tab (a wide screen with a mouse; `?desk=0` and `?desk=1` force either); the state-matrix and preset not-yet lists are empty; dead code removed.
  - **Alongside:** the psychedelic Sound pack (87 factory Sounds), Sounds carrying modulators, AL1, L1 and L2 (the local model and the Copilot), WT0 and FX0.
  - **Gates:** 22 of 22 windows built (`~/pw/desk-reach.mjs`); the wording gate (`apps/web/src/desk/wording.test.ts`).
  - **Open:** the user's look (Pro EQ, Pro Filter, History's Surface, the cable layer) and the ear gates (§5).
- **After DK, on 2026-10-12 (late):**
  - **WM, one wiring mode** (workspace-spec §3.1), done.
  - **Phase 4 brought forward:** P4.1 MIDI input and learn, P4.2 note recording with the Record key, count-in and metronome, P4.3 note repeat and tap tempo, P4.4 the modulation recorder with touch takeover, P4.6 the Record key: done (P4.5 latency calibration remains).
  - **Engine tracks:** WT0–WT4 and FX0–FX4 done (faces, Sounds, the voice feed); RV0 and RV1 done.
  - **Track SG** (the glassbox surface graph and the grounded Copilot) SG0–SG5 done; the inventory lanes merged, Drive last (LABS §102).
- **Next** (kept in `HANDOFF.md`): the user's ear (WT4, FX4, FX2, RV1, which unlocks RV2 to RV4); 20 user-written Copilot queries; Perc, Psy FX and Drive HQ CPU; Chrome checks of today's UI; the yardstick.

## 7. Contracts settled after Astra's review (DK0)

**The review:** Astra (`gpt-6-astra`, `xhigh`, read-only) reviewed this doc, and its review is in `docs/reviews/dk0-astra-review.md`. Its verdict: the direction is right, but several contracts were not settled.

**Checked by the coordinator:**
- Shipped descriptors are WAM-style (`parameters`, `hasAudioInput`) with no `ports` field (R1).
- The live engine renders apart from playback and is added to the mix afterwards (`host/live.ts`, R11).
- None of the 36 real songs in the data folder has patch edges, uses `sidechainFrom` or sends a channel to a bus. Their 48 bus insert chains are the reverb and delay returns.

Each item below names the review's finding ids, and DK1a–e build these contracts.

### 7.1 Live monitoring (R11): a DK1b spike decides, with numbers

Adding the chain to the separate live engine is not real parity: `limiter(playback) + limiter(live)` is not `limiter(playback + live)`. Two candidates:

| Option | How it works | Cost |
|---|---|---|
| **A. Shared graph** | While a track is armed, its live notes enter the main engine, and the session shortens render-ahead to the live buffer for as long as anything is armed | Exact sound, but higher CPU and underrun risk |
| **B. Approximate monitor** | The live engine runs the armed track's chain plus a copy of its sends and the master chain | The status bar says "Monitor: approximate" |

- **Pass criteria:**
  - with the §1 song playing, end-to-end monitoring latency stays within LABS §64 + 5 ms;
  - zero underruns over 5 minutes;
  - CPU measured;
  - playback plus live through a non-linear master (the limiter) is compared with the offline render.
- **Decision: A, the shared graph** (the user, 2026-10-11, after hearing the DK1b WAVs; measurements in LABS §66). While a track is armed, its notes enter the main engine, and the render-ahead shortens. DK2 C builds it and checks the short render-ahead in Chrome. A per-track light monitor stays an explicit user choice, never a silent fallback.

### 7.2 Versions, migration and compatibility (R2, R7, R8, K4)

- **Song format v2** adds `routing: 2`.
- **What the v1 migration does:**
  - It follows **the old executable meaning**: modulators stay out of the audio graph, and the non-modulator nodes are chained in `executionOrder`.
  - Legacy audio edges are ignored for routing, as today's compiler ignores them; none exist in the real songs.
  - Bypass is kept.
  - An empty patch becomes an explicit `in → out` edge. After migration, a node with no path is silent and shown as disconnected, never re-chained.
  - Edge ids are deterministic (`e-<from>-<to>`), and the migration is idempotent.
- **Entry points:**
  - server load;
  - version restore;
  - `.csp`/`.cspz` import;
  - Sounds;
  - queued envelopes: a v1 envelope against a v2 song is refused, and the page reloads; old whole-patch updates are never replayed.
  - Originals and failed imports are kept.
- **Representation vs correction:** the migration must render every real song bit-identically (golden test over a read-only copy of the songs). Deliberate audible corrections are separate and ear-gated:
  - bus latency (P2.5);
  - the working sidechain key.
- **The real data:** no song uses `sidechainFrom`, and the returns have no latency. So no current song should change. If the golden test shows one that does, the user hears it before it merges.

### 7.3 Module facts, ports and addresses (R1, R3)

- **One normalized `ModuleSpec`** (`packages/synth/src/schema/spec.ts`; the page's older `ModuleFacts` in `modules.ts` becomes a cache of it in DK1e) is generated from each descriptor:
  - for Faust, a `ports` block written by the DSP build;
  - for natives, a table.
  
  It holds:
  - category: instrument, effect, modulator or utility;
  - named ports: direction, kind, channels, `role: main|key`, optional;
  - the runtime channel mapping;
  - parameter capability flags.
  
  The browser loader, the Node loader, `validate.ts`, the browser catalog and the faces all read it.
- **`NodeAddress`:** `{owner: {kind: channel|bus|master, id}, patch: instrument|inserts, node}`. The engine key is `kind:id/patch/node`, so ids never collide.
- **Reserved ids:** `in`, `out` and `master`. The migration renames any collision.
- **One instrument per channel stays the rule:** the instrument is the patch root with no audio input.

### 7.4 Buffers, feedback and scheduling (R4, R5, R6, R7)

**Buffers:**
- They are per port.
- Only edges into the **same input port** are summed, in edge-id order. A key port is never summed into the main input.
- A disconnected input is silence.
- Mono feeds both sides of a stereo input; stereo into mono is averaged.
- Output buffers are read-only for readers. A compensation delay writes a new buffer.
- Outputs beyond stereo (Crossover) map per port in Faust and native units alike.

**Feedback:**
- The minimum feedback delay is one block: `delaySamples ≥ 128` on any edge that closes a loop; validation refuses less.
- The delay is exact: a ring read before it is written, at most 2 s, cleared on seek and stop.
- Feedback edges carry `gain ≤ 0.98` and a soft-clip guard.
- Tests: the exact delay, chunk invariance, and a defined stable fixture.

**Scheduling:**
- **One dependency graph** for the whole song: outputs, sends (on or off, both structural), keys and pad-output sources. Mixed cycles are refused, for example:
  - bus A sends to B while B outputs to A;
  - a track keyed from its own group.
- This graph is validated in `validate.ts` and drives the compile order.

**Latency:**
- It is propagated to every merge, key input, group, send and the master.
- Intentional delay and feedback time is excluded.
- Stems and export preroll use the same totals.
- A bypassed node keeps its latency as a delay, so toggling bypass never shifts timing.

### 7.5 Domain commands and the reference walker (D1, D2, D3, R8, R9, R10, K3)

**The commands:**

| Command | Payload and rule |
|---|---|
| `add_insert` | `{owner, patch, module, onEdge}`: the edge is split atomically |
| `add_branch` | `{edge, module}`: split, the module, a Blend at 50 %; one undo step |
| `remove_insert` | `{address}`: heals a single-in/single-out node; a multi-port node asks first |
| `move_insert` | `{address, onEdge}`: within one owner |
| `connect_audio` / `disconnect_audio` | Port to port |
| `set_edge` | `{edge, delaySamples?, gain?}` |
| `set_params` | `{address, params}`: grouped, for EQ handles and envelope points |
| `set_bypass` | `{address, on}` |
| `set_key` | `{address, from: {owner, tap: pre|post} | null}` |
| `add_bus` / `remove_bus` | — |
| `set_output` | — |
| `set_send` | `{owner, bus, levelDb?, on?, pre?}`: channels and buses alike |
| `add_send` / `remove_send` | — |
| `add_modulation` | Modulator, cable and optional block in one envelope |
| `route_pad` | `{channel, pad, to: new|channelId|null}` |
| `remove_track` | — |
| `apply_sound` v2 | §7.5 below |

Every command has typed preconditions, an inverse test and an example in its test file.

**The details:**
- **Taps:**
  - a `pre` tap is after the inserts, before the fader, pan and mute;
  - a `post` tap is after the fader and pan, before the sends.
  
  Comp 2.0.0 has an optional key port. With no key it uses its own detector, as today.
- **Pad outputs:**
  - The kit renders once.
  - A pad's tap is after its gain and pan.
  - Routing a pad removes it from the kit's main sum.
  - The child channel has `source: {channel, port}`; the parent's mute and solo carry to it.
  - Each channel is its own stem.
  - Deleting the parent deletes its children, after a confirmation.
- **Modulation has one home:** `song.connections`. Bay targets extend to any `NodeAddress`: effects inside an instrument patch, bus and master inserts, and utilities. `PatchEdge kind: "mod"` stays unused until per-sample modulation. Note ports are drawn but cannot be connected in DK.
- **The reference walker** (`packages/synth/src/refs.ts`) is one typed walker. `remove_track`, `remove_bus`, duplicate, import remapping and `apply_sound` all use it. It covers the review's D2 matrix:
  - cables;
  - shapes with note clocks, and their tiles;
  - keys, `source_channel`, `duckFrom`;
  - outputs, sends, pad children;
  - patterns and blocks (a deleted track's audio patterns go too, after a confirmation);
  - macros;
  - workspace selections, marks and arm.
  
  Its test deletes a track or bus with every reference type present, in one envelope, and checks that undo restores it exactly.
- **`apply_sound` v2:**
  - A Sound holds the whole instrument graph, optionally the insert graph, sends and duck.
  - Ids are remapped on apply.
  - Cables to parameters that no longer exist are removed by the walker in the same command.
  - A Sound never carries keys to outside owners.
  - Replacing a Drum Kit removes its pad routes, after a confirmation.
  - The cleanup that today lives in the page's `loadSoundCommands` moves into the command, so the UI, CLI and MCP behave the same.
- **The phone (K3):** the phone page's writers (`fx.ts`, `hqfx.ts`, `tracks.ts`, `sounds.ts`) move onto these commands in DK1c, so they edit graphs correctly. Where the phone cannot show a graph (a branch), it plays it and says "Edit on PC".

### 7.6 Faces: the manifest and pure layouts (F1, F4)

- **`packages/plugin-ui/manifest.ts` lists all 20 shipped descriptors.** Each has its layout or custom renderer, its hidden, read-only, host-owned and structural parameters, and its capabilities. Utilities are added as they land.
- **Gaps to fill:**

  | Module(s) | What to add |
  |---|---|
  | `eq3`, `comp`, `limiter` | Full layouts; reduction meters for comp and limiter |
  | `room`, `zita`, `space` | A wet control, so they work as inserts too |
  | `delay` | `sync` |
  | `drumkit` | Pad paging, mute, `accent_gain` |
  | `lfo`, `envfollow`, `random` | `retrig`, and the follower source (a structural action) |

- **Moved, not copied:** `layouts.ts`, `fxlayouts.ts` and `MOD_ITEMS` move as pure data into `packages/plugin-ui/layouts/`, and `apps/web` re-exports them. When the EQ maths moves, the generator's destination moves with it (`tools/proeq/scripts/generate-daw.mjs`).
- **Analysis:**
  - the master analysis is labelled as the master's;
  - per-instance taps come with the T22 feed (DK2 C);
  - the analyser is reference-counted, so closing one editor never stops another's.

### 7.7 ParamBridge v1 (F2, F3)

- **Binding:** a bridge is bound to a `NodeAddress`. Parameter ids are canonical, for example `pad3/tune` stays as it is.
- **Numbers and data:** numeric parameters (`get`, `set`, `begin(ids[])`, `end`) are separate from typed data actions (`action(name, payload)`): sample, pad assignment, root, loop, follower source. Data actions are never cable targets.
- **Gestures:** a gesture can span several parameters. It has preview, commit and cancel, and it cancels cleanly if its owner is deleted, the project switches, or the commit is refused.
- **Presets, A/B and undo** are scoped per address, for effects too.
- **Capabilities:** `audition`, `media` and `analysis`.
- **Values:** `{base, gesture?, applied?, appliedFrame, available, source, voicePolicy, modulation: {cables, range}}`.
  - One batched subscription per face, not one poll per control.
  - Native readback is added for the sampler and Sample Synth, or they report `available: false`.
  - The B21 base-only handover is kept: an applied value is never written back as the base.

### 7.8 Lanes, files and resources (W1, W2, W3, K1, K2)

- **DK1 is split** into a–e (§4), and each part is committed and reviewed on its own.
- **Integration files are the coordinator's:** `App.tsx`, `Synth/index.tsx`, `desk/registry.ts` and the package exports. Workers own their own directories.
- **Interfaces frozen before the lanes start:**
  - the session API;
  - placeholder window factories;
  - `openPlugin(address)`;
  - drag payload types;
  - port anchors `data-port="<address>#<param>"`;
  - window geometry events.
- **Briefs are narrow**, one substep each, with exact "Files you own". Workers prove pure state and gesture logic with tests. Browser, IndexedDB, audio, visual and multi-window checks are the coordinator's.
- **Resources:**
  - at most 3 workers;
  - full test suites, Faust builds and CPU measurements are serialized across clones (`flock /tmp/claude-1000/cs-heavy.lock`);
  - workers run focused tests;
  - the media library is copied only when a task needs a server;
  - RAM and disk are watched after the first wave.
- **CPU (K1):** besides `measure.ts` per module, `packages/synth/scripts/bench-song.ts` renders the §1 song: render-time distribution, memory and underruns, with branches, sends, keys, pad outputs and live monitoring. It also sets limits on graph size and delay buffers. CPU numbers never go into correctness tests.

### 7.9 State, services and coexistence (C2, C3, C4)

- **`desk/state.ts`** lists every store and service with its owner, lifetime, persistence, reset on project switch, and future home.
  - The owner is one of: session, workspace, window instance or global preference.
  - Selections are keyed per instance (the Drum Kit pad, the FX target, A/B), so two windows never share one by accident.
  - Wiring mode and marks stay a separate thing from the cable visibility mode.
  - Forge and the Designer keep their work when minimised and ask before closing with unsaved work; their preview audio stops on close.
  - Agent-bridge consent stays per page load.
- **Coexistence:**
  - one global Stop and Panic stops the desk and every page preview;
  - the Library player quiets while the desk plays, as today;
  - desk shortcuts work only when focus is inside the desk;
  - Edit keeps its own document model, and Studio keeps its RealTime controls.
- **Assigned:**

  | Item | Lane |
  |---|---|
  | P1.2 render jobs | DK2 A |
  | The Project window (Versions, Recover, Missing media) | DK2 A |
  | The T22 feed | DK2 C |
  | Runtime bundle regeneration (`packages/synth/scripts/bundle-runtime.ts`) and a freshness test, so tests and the browser run the same engine | DK2 C |

### 7.11 Presets for every module (the user, 2026-10-11)

"I want presets, for synth sounds, for plugins, fx … so each has a few."

**Today:** instruments have factory Sounds (Lite Synth 14, FM 9, Acid 8, PsyBass 8, Kick 2, Sample Synth 2, Drum Kit 1). No effect, plugin or modulator has a preset.

**The format:**
- **A module preset** (`schema/preset.ts`, DK1c) holds one module's parameters and data: `{ id, name, module {id, version}, params, data?, tags, origin: factory|user, description? }`. It serves every effect, plugin, modulator and utility.
- **An instrument's presets are its Sounds** (a Sound is track-level: it may also carry inserts, sends and duck).
- **Applying one:** the face's preset strip (previous, name, next, A/B) lists the module's presets, or its Sounds for an instrument. One command, `apply_preset {address, preset}`, applies it in one undo step:
  - parameters the preset names are set;
  - the others go back to their defaults, so a preset always sounds the same.

  A preset from a newer major version is refused with the plugin-spec message ("This preset is from a newer …").
- **Where they live:**
  - factory presets in `apps/web/public/presets/<module>/<id>.json`, with an index;
  - user presets in the data folder `presets/`, behind server routes like the Sounds' (`apps/server/src/sounds.ts`);
  - "Save as preset…" on every face.
  - The `.csp` export inlines the user presets a song uses.

**The content (lane P, in DK3, Sol at `high`):**
- **At least 4 factory presets for every module.**
  - Effects and plugins get named starting points for psytrance work, for example:
    - Pro EQ: "Kick tidy", "Bass carve", "Air lift", "Mid cut".
    - Pro Filter: "Acid squelch", "Slow sweep", "Vowel talk", "Band ride".
    - Comp: "Glue", "Punch", "Bus squash", "Gentle".
    - Delay: "Dotted 1/8", "Ping-pong 1/4", "Dub throw", "Slap".
    - Reverbs: "Small room", "Plate", "Hall", "Psy space".
  - Modulators: LFO shapes and rates per role (wobble 1/8, slow drift, gate 1/16, random steps).
  - Top-ups for the thin instruments: Kick, Sample Synth and Drum Kit (kits) to at least 4 each.
- **Rules:** no artist names; tags from a fixed list. Each set is rendered as a short audition (one per preset) to `~/Downloads/` for the user's ear before it merges.

**The no-loose-ends gate:** test 5, "every module has at least 4 factory presets (Sounds for instruments)", joins the four tests in §2.1, with a "not yet" list that reaches zero by DK5.

### 7.12 The L track: a local LLM in the DAW (the user, 2026-10-11)

**The machine:**
- **The model:** Qwen3.5-9B IQ4_NL on llama.cpp (CUDA), set up in `~/Desktop/codex/my_project/ai-llm/`.
- **The server:** `scripts/serve-qwen.sh iq4` serves an OpenAI-compatible API on `127.0.0.1:8080`, with vision through `mmproj`.
- **Measured:** about 25 tokens/s, about 7 GB of the RTX 3060's VRAM, an 8k context (96k is safe for text).
- **Limits:** no audio input and no embeddings model.

**The rules:**
- Calls are free and offline, logged in the ledger at $0. Features hide when the server is down.
- The model only **proposes**: output is constrained to a JSON schema (llama.cpp grammar), checked by `validateSong`, shown as a preview, and applied in one undo step.
- Measured numbers (key, BPM, levels) still come from DSP; the model may read them, never invent them.
- It runs as a separate helper process, outside the shipped code. **Check the model's licence before L1 ships.**

*✅ marks the rows done by 2026-10-12; the unmarked rows are open.*

| Step | What | When | Who |
|---|---|---|---|
| L1 ✅ | Local provider in `packages/core`: an OpenAI-compatible client, `/health`, a server route behind the Origin guard (the browser never calls port 8080), `$0` ledger rows, a status-bar lamp | After DK2 (the desk shell exists) | Sol `high` |
| L2 ✅ | **Copilot:** plain words → DK1c routing and cable commands (`add_insert`, `connect_audio`, `add_modulation`…), schema-constrained, validated, previewed, one undo step | After L1 | Coordinator (prompt and schema) + Sol (the panel) |
| L3 | **Photo → Sound:** a photo of the TD-3 (or a screenshot of any synth) → its knob positions mapped onto Acid's (or another module's) parameters, then tuned by ear | After L1 | Sol |
| L4 | Free Lyria prompt drafting and lint on Create, beside the billed path | With L1 | Sol |
| L5 | Preset drafts for lane P: parameter sets from a module's spec, named and tagged; the user's ear decides | With lane P | Sol |
| Later | Riffs as notes in the song's scale; a first arrangement draft that respects locked sections; mix hints from DSP meters; search by words over Sounds, presets and packs; offline help over LABS and the docs | After L2 | — |

**The grounded Copilot (Track SG, done 2026-10-12).** The Copilot no longer sends the whole catalogue. `packages/synth/src/node/surface/` retrieves the facts a request touches (exact names, text, one hop, rank fusion) from the committed surface graph and packs them under a budget with a receipt. If the request names nothing real, the host asks a question with candidates before any model call. The model's answer is one of four shapes: commands, a problem, a question, or a noop with a fixed code (`already_done`, `unsupported`, `out_of_scope`, `insufficient_evidence`). The model writes no citations: the host derives them from the ids in each command, and the citation gate withholds a command that names something not in the graph (after one repair). Refusals name the admitted finding behind them, such as LABS §71 for a backwards sidechain. The desk's Copilot window shows the chips, the cited steps and the receipt. The window also chooses the provider: local Qwen (free) or Claude Haiku 5.5 (`packages/core/src/anthropic.ts`, paid per ask at about $0.001, reserved then settled in the ledger, sent only from the user's click). This changed no `schema/**`, `commands.ts` or `validate.ts`. The measured quality of grounding versus the old prompt is not yet established (SG5).

**Providers and cost (merged 2026-10-12).** The CLI (`studio song copilot --provider cloud`) and MCP (`copilot_propose {provider, confirm}`) now take the provider too. A cloud ask is priced first from the real packed prompt (a chat that records its input and throws), shown as a worst case, and sent only after a yes: the CLI asks `[y/N]` (or needs `--yes` without a terminal), and the MCP tool returns only the estimate until `confirm` is true. A request the host answers by itself costs nothing. Grok's review (`docs/reviews/grok-wave-oct12.md`) found two things still open: the estimate covers the first model call and not the repair call, and the desk's Ask key does not show a price before the click. Both are briefed (`docs/workers/briefs/grok-fixes.md`). The ledger fix that did merge: a billed but unusable reply settles to its usage, and a reply with no usage figure keeps its reservation.

**Risks:**
- **VRAM:** about 7 GB beside Chrome and the 3D view. The engine is on the CPU, so audio is not at risk; the 3D view falls back to Flat if WebGL memory runs short.
- **Small context:** the song is summarised for the model (`inspect.ts`), never sent whole.

### 7.13 The AL track: AI listening (the user, 2026-10-11)

**The idea:** "A programmatic music listening software for AI": a tuner, a frequency detector, a timer and a Shazam in one, with more beside.
- **Why:** an AI cannot hear. This gives Claude and the local model ears that **measure** (the DSP rule: numbers come from measurement, never from a model) and a report they can reason about.
- **The user's answers:**
  - listeners: Claude (MCP and CLI) and the local Qwen;
  - inputs: our renders and Lyria takes, any audio file, and a live microphone;
  - uses: many (mix feedback, transcription, checking a generation against its prompt, library search, reference tracks);
  - it is part of Creation Studio.
- **The research**, with verified licences: `docs/synth/research/ai-listening-2026-10-11.md`.

**The design** (research §4):
- **Three tiers:**
  - pure TypeScript `packages/listen` for real time (files, the engine's feed, the microphone);
  - a uv Python helper for heavy offline analysis;
  - GPU jobs on the RTX 3060 (stems, embeddings, an audio-language model), run as DK2's cancellable render jobs.
- **One report, `listen.report/v1`:**
  - a summary, a per-bar timeline, stems, matches and an A/B diff;
  - every value with its unit and source, and `measured` kept apart from `judged`;
  - a compact text form for Qwen's context.
- **A Shazam-like index:**
  - Chromaprint through our ffmpeg for exact matches;
  - our own landmark fingerprints for excerpts and the microphone (the audfprint method, MIT);
  - CLAP embeddings for "sounds like" and search by words.

**The rules:**
- Free and local. No call spends; cloud judging stays where it is.
- Numbers come from DSP; a model's numbers are discarded unless they quote the report.
- Shipped code stays permissive. GPL and AGPL tools only as separate helpers. **Non-commercial weights are refused** (research §7: MERT, MuQ, the Essentia models, madmom's models, the Flamingo models).
- Every tool records its code and weight licence in the report's `provenance`, and the licence audit learns about helper venvs before any of this ships.
- Reference tracks the user imports stay local and indexed in place, like sample packs.

*✅ marks the rows done by 2026-10-12; the unmarked rows are open.*

| Step | What | When | Who |
|---|---|---|---|
| AL0 ✅ | The report from what we already measure (`analyze()`, `releaseReport`, ffmpeg loudness series and per-bar spectral statistics); `studio listen <id>`, MCP `listen_take`; spectrogram PNGs (`showspectrumpic`, `showcqt`) | DK3, wave 2 | Sonnet. **Done** (`packages/analysis/src/listen.ts`, `listen.report/v1`) |
| AL1 ✅ | `packages/analysis` (the pure TypeScript tier, not a new package): band energies, crest, onsets, timing and swing, chords from beat chroma, key over time, repeats; `listen_diff` (A/B), `listen_region` beside `inspect_region` | After DK3 | Sonnet. **Done** (pure TypeScript in `packages/analysis/src/listen/`: `musical.ts`, `diff.ts`, `region.ts`; `listen.report/v1` bars gain bands, crest, onsets, timing, swing, chord, key, repeats, `groove`; `listenDiff`, `listenRegion`; `toText` columns; `studio listen diff`, `studio song listen`, MCP `listen_diff`, `listen_region`) |
| AL2 ✅ | Fingerprints: Chromaprint for every asset and render; the landmark index; `identify` (duplicates, "which take is this", copy check for generations) | After AL1 | Sol |
| AL3 ✅ | Live ears: tier 1 in an AudioWorklet over the microphone and the engine's analysis feed (T22); a tuner (note and cents), live loudness, tempo follow, live identify; `listen_live` | After AL1 and DK4 | Coordinator + Sol |
| AL4 | The uv helper: Beat This! (downbeats), BTC (chords), all-in-one (sections), timbral_models, CLAP; cached in the asset's meta | After AL1 | Sonnet |
| AL5 | Stems: an HT-Demucs job; per-stem reports and transcription | After AL4 | Sol |
| AL6 | A local model that hears: Qwen2.5-Omni-7B (then Gemma 4 E4B) on the L-track server; report, audio and spectrogram in; schema-constrained qualities out | After L1 | Coordinator + Sol |
| FT0 | Baselines and held-out evaluation sets: the untrained 9B with grammar and a few examples, for commands (L2), report Q&A and descriptions | With L2 | Coordinator |
| FT1 | A text adapter: Qwen3.5-4B bf16 LoRA (Unsloth) on command pairs our engine generates and `validateSong` checks, then preset and prompt drafts; GGUF or `--lora` on llama.cpp | After FT0, only if it can beat the baseline | Coordinator + Sol |
| FT2 | A listening adapter: Qwen3.5-4B on report Q&A and spectrogram descriptions; Gemma 4 E4B QLoRA on engine-rendered clips | After AL1, AL6 and FT1 | Coordinator + Sol |

**Fine-tuning facts** (research §5):
- On a 12 GB RTX 3060, models up to about 4–5B train. The 9B we serve does not: bf16 LoRA needs 22 GB, and Unsloth advises against QLoRA on Qwen3.5.
- Full base weights are downloaded once for training, and the result goes back to GGUF for llama.cpp.
- Training data is made by our own engine, with labels for free: renders of known songs, DSP measurements, and command JSON checked by `validateSong`.
- Unsloth's core package is Apache-2.0. Its Studio UI (AGPL) and its notebooks (LGPL) are not vendored.
- Training stops the inference server while it runs, because of VRAM.

**Proof:** fixtures with known answers. A click track at a set tempo and swing, a sine at a set cents offset, chords rendered by our own synths (whose true chords we know), and a take with its re-export for fingerprints. Tests are structural; measured numbers are never pinned.

### 7.10 Proof additions (K5)

- **Chrome:** also at 1280×800.
- **Plugin scale:** the `PluginFrame` offers only the scales that fit the screen.
- **More checks:**
  - several instances of one plugin;
  - minimised windows;
  - project switching;
  - two windows editing one thing.
- **Audio:**
  - chunk invariance;
  - bypass and reorder transitions;
  - mixed cycles refused;
  - disconnected graphs;
  - pad routing;
  - live plus playback through the master.
- **Monitoring latency:** measured end to end. A real loopback test needs the hardware (Q6, P4.5).
