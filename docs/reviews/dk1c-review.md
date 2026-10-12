# DK1c review, with improvements for DK1d (2026-10-11)

*A concise stage review by the coordinator.*

## What DK1c built

**Song format 2:**
- Patches are graphs with explicit audio edges between the implicit ends `in` and `out`.
- Nodes may carry a sidechain `key`.
- Buses have `sends`; the master has `pan` and `mute`.
- Edges may carry `gain`.

**The upgrade from format 1** (`schema/upgrade.ts`):
- It runs inside `Song.parse` and `migrateSong`, and writes the old executable meaning as explicit chains.
- `sidechainFrom` becomes a key on the inserts.

**The compiler:**
- It follows explicit chains.
- It refuses splits, merges, key cables, and edge gain or delay with a plain "needs the graph engine" message until DK2 C.
- It runs bus sends and the master's pan and mute.
- It upgrades unparsed v1 objects itself.

**Validation:**
- a channel and a bus may not share an id, and `master` is reserved;
- every patch goes through `planGraph` (loops, feedback of at least 128 samples);
- one routing graph (`engine/deps.ts`) covers outputs, sends and keys;
- bus sends and key sources must exist;
- bus and master patches are validated too.

**18 routing and preset commands** (`routing.ts`), each with exact undo:

| Group | Commands |
|---|---|
| Inserts | `add_insert`, `remove_insert` (heals the wire), `move_insert`, `add_branch` |
| Wires | `connect_audio`, `disconnect_audio`, `set_edge` |
| Node settings | `set_params`, `set_bypass`, `set_key` |
| Buses and outputs | `add_bus`, `remove_bus` (full cleanup), `set_output` |
| Sends | `add_send`, `remove_send`, `set_send` |
| Tracks | `remove_track` (full cleanup through the walker) |
| Presets | `apply_preset` |

**Also:**
- `apply_sound` v2.
- The module preset schema (`schema/preset.ts`).
- The page's writers moved onto the commands or onto wired chains:
  - `hqfx.ts`: add, remove and move;
  - `vowel.ts`: add;
  - `tracks.ts`: delete;
  - `fx.ts`: the Lite effects;
  - `addtrack.ts` and `forge.ts`: the chains of new tracks.

## Deviation from the plan, on purpose

**What changed:** §7.2 said the v2 migration stays off until `graph()` (DK2 C). Instead, format 2 is live now.
- **Why it is safe:** the compiler runs v2 chains exactly, and refuses everything else with a plain message.
- **The evidence:**
  - all 36 real songs compile to the **identical** program before and after;
  - they all validate;
  - the walker finds 815 references and none dangle.

So no song changes sound, and the phone's writers already produce wired graphs.

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major | `moveHqFx` changed meaning: it used to swap array slots, and now moves an effect past its HQ neighbour in signal order. With Lite effects between them, the result differs from the old swap (A, L, B becomes L, B, A, not B, L, A) | Accepted. Signal order is what the user hears; the desk's mixer uses `move_insert` directly. The test was rewritten |
| 2 | Major | The page's own cleanup in `sounds.ts` `loadSoundCommands` (cables to parameters the new module lacks) still lives in the page; the domain `apply_sound` cleans only cables to insert nodes that went | DK1e: ParamBridge and the spec cache give the domain command module specs, and the cleanup moves in |
| 3 | Minor | `remove_track` is refused by the page when another track ducks or keys from it, although the command could clean those up | Kept as a deliberate ask-first UX. The desk shows the reason and an "Remove anyway" choice later |
| 4 | Minor | `route_pad` (Drum Kit pad outputs) is not built: the sampler engine has no per-pad outputs yet | Moved to DK2 C with the engine |
| 5 | Minor | The browser engine bundles had to be rebuilt again after the schema change | Expected; `runtime-fresh.test.ts` caught it. Always run `npm run bundle -w @creation-studio/synth` after changes in `packages/synth/src` |

## Improvements carried into DK1d

1. `.csp` / `.cspz` import runs `migrateSong`, so a v1 project upgrades. Ids are remapped with the walker and `remapWorkspace` (address-keyed nodes).
2. The journal (P1.1) stores envelopes, so a queued v1-era envelope must be refused against a v2 song; the stale-client rule from §7.2.
3. User presets need server routes, like Sounds; their schema is ready (`ModulePreset`).

## Gates

- 145 test files and 2,575 tests passed (25 skipped); the new `dk1c.test.ts` has 19.
- Typecheck, build and the sellable audit passed.
- Real songs: 36 of 36 compile identically and validate.
