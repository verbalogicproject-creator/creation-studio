# DK2 review, with improvements for DK3 (2026-10-11)

*A concise stage review by the coordinator.*

## What DK2 built

| Lane | Owner | Built |
|---|---|---|
| **A, persistence** | Sol (`gpt-6.1-sol`, `high`) | P1.1 the edit journal: IndexedDB, replay receipts that survive a server restart, recovery as a branch, never a discard. P1.2 render jobs: a child process with progress and cancel, one folder per job, interruption reported after a restart. P1.3 named versions, and restore as a new song. P1.4 `.csp`/`.cspz` routes, CLI (`studio song save/open`) and MCP (`save_project`, `open_project`), with relinking by sha256. The Project window's content: Versions, Recover, Missing media, Save and Open. `docs/synth/recovery.md` |
| **B, desk shell** | Sol (`gpt-6.1-sol`, `high`) | Workspace tokens and IBM Plex scoped to `.desk`. The workspace store (per song, pruned against the song). Snap, Tile, the three layouts and saved layouts. Window chrome with keyboard move and resize. The browser and the status bar. Every registry command through menus, keys, the palette and context menus. Shared grid arithmetic for the three editors' gestures |
| **C, engine** | Coordinator | P2.1, the session owns the engine (`pages/Synth/session.ts`): playback outlives the page, the dock has a Stop lamp, and the mini player quiets the session. **The graph engine** (`compile.ts` `graph()`): splits, merges with alignment, edge levels as strips, feedback rings, further outputs, key taps from channels and buses, before or after the fader, and P2.5 bus-path latency compensation; 36/36 real songs compile identically. The utility modules Blend, Utility, Crossover and Mix. Comp 2.0 with a key. Drum Kit pad outputs (`Channel.source`, `set_pad_output`). **Shared monitoring** (option A, LABS §68). **The analysis feed** (T22, LABS §69). The whole-song benchmark |
| **Integration** | Coordinator | The desk is mounted behind `?desk=1`, and the phone page is unchanged. `session.onSong` prunes the workspace. The Project window mounts lane A's content. Pro EQ shows an empty-state hint and adds a band on a double-click (from the user's test) |

## The honest count of what is not done yet

| Gate | Not yet |
|---|---|
| Windows | 20 of 22 are still placeholders. Project is built; Sing stays hidden until W5 |
| Face parameters | 13 not placed (unchanged since DK1e). The four new modules are fully placed |
| State matrix | 24 faces (no face exists before DK3) |
| Presets | 20 modules have fewer than 4 (the four new utilities joined the list) |

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major | Worker sandboxes cannot run the whole suite (`ffprobe` is denied), and a lane B test run left behind inside `flock` held the shared lock for about 25 minutes. Five orphaned test runs from an earlier `cs-sol` clone were also still alive | Fixed now: the orphans are killed. **DK3 briefs:** workers run focused tests plus typecheck and build; the coordinator runs the full suite on the merge; never `flock` inside a worker; the coordinator uses `flock -w 900` |
| 2 | Major | Headless checks without a fixed song created a new "Psy Roll" song in the user's library on every run (dozens accumulated over the weeks) | Fixed: `~/pw/check-song.mjs` makes one "Browser checks" song through the page's template, and every check reuses it (`~/pw/.check-song`). The first attempt left one bare "Browser checks" song made from the server's template. Old "Psy Roll" duplicates are the user's to delete |
| 3 | Minor | The Project window shows raw ISO times and uses the browser's plain file button; other text there is plain and good | DK3 B restyles it with the desk tokens and a dated list |
| 4 | Minor | Lane A writes replay receipts into the song file (`_applied`) and into a sidecar. The schema strips the field on read, but it doubles the data | DK3: keep only the sidecar, once the crash ordering is checked again |
| 5 | Minor | Comp's `reduction` meter reads 0.99 on silence in the offline probe, in the old build too (LABS §67) | DK3 Faces: check it in Chrome before the comp face draws it |
| 6 | Minor | `DragPayload` has no song or pack-file kind (lane B's request) | DK3: added with the drop targets |
| 7 | Minor | The analysis feed has no page consumer yet: the Pro EQ backdrop still uses an `AnalyserNode` on the master | DK3 Faces: the PF4 backdrops and the meters read `transport.spectrum` |
| 8 | Minor | Monitoring is checked in headless Chromium only (0 underruns in 25 s at a 20 ms floor); one Dev-panel reading showed "buffered 0 ms" without an underrun | The user's ear on real hardware; the phone's floor rises on its own |
| 9 | Info | There is no Testing Library or DOM test environment: desk tests render markup and drive handlers | Chrome scripts are the DOM gate: `~/pw/desk-smoke.mjs` now, `desk-reach.mjs` (every window and dialog) from DK3 |

## Improvements carried into DK3

1. **The studio `pluginbridge.ts` comes first** (Faces lane), and it passes `bridgeContract`. The kit, AutoFace and every face build on it.
2. **Lane B (Sol)** moves the Playlist, Piano roll, Step sequencer and Channel rack into windows, with their logic kept. It reuses `grid.ts`, and the window bodies register in `Desk.tsx`'s `bodyOf`.
3. **Lane A (Sol)** builds the full mixer on the DK1c routing commands, which the graph engine now runs: groups, sends, the key picker (any channel or bus, before or after the fader), pad outputs and Blend branches.
4. **Kit (Sonnet):** the PF3 kit with state-matrix tests, then AutoFace for the 24 modules.
5. **Lane P (Sol):** at least 4 factory presets per module, including the four utilities, with auditions for the user's ear.
6. **Faces (coordinator):**
   - the Pro EQ and Pro Filter glass, with the curve maths moved from `proeq/` and `profilter/`;
   - their spectrum backdrops on the analysis feed;
   - Acid, FM and the Drum Kit;
   - `PluginFrame`.
7. **Briefs:** the test rules from finding 1, and the check song for any browser work (the coordinator's).

## Gates on the merge

- **Tests:** 165 test files and 2,747 tests passed (25 skipped).
- **Other gates:** typecheck, build, and the sellable licence audit (no GPL or AGPL) passed.
- **Chrome:**
  - `desk-smoke.mjs`: 0 page errors; the Project window and the palette open.
  - `proeq-empty.mjs`: the empty hint, and a double-click adds a band that saves.
  - `desk-monitor.mjs`: 0 underruns while armed.

## Worker runs

| Run | Model, effort | Result |
|---|---|---|
| DK2 A | `gpt-6.1-sol`, `high`, about 2.5 h | All four parts done, clean ownership. One extra file: the two-line route mount in `app.ts`, which the report named. Merged with no conflicts |
| DK2 B | `gpt-6.1-sol`, `high`, about 2 h | All four parts done, and it asked one good question (the reconcile hookup, answered with `session.onSong`). Merged with no conflicts |
