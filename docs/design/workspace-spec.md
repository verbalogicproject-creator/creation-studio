# The desktop workspace: Phase 2 design spec (chosen 2026-10-11)

**The decision.**
- **How it was chosen:** the user picked a hybrid after the four-way bake-off (`docs/design/bakeoff/brief.md`). The base is **Sol's precision-instrument design**, with the user's refinements (`f77b120`). On top of it is the **cable layer from Claude's patch-bay entry**. Perplexity merged the two, and the user approved the result.
- **Rejected:** the Grok and Gemini entries.
- **The reference file:** [`bakeoff/hybrid/index.html`](bakeoff/hybrid/index.html).
- **The two parents** are kept for reference: `bakeoff/sol/` (with `DESIGN.md`) and `bakeoff/claude/` (with `DESIGN.md`).
- **Checked:** the hybrid has 0 page errors at 1920×1080 and 2560×1440 in Chrome (`~/pw/bakeoff-shots.mjs`).

This spec is what Phase 2 (P2.1–P2.5 in `docs/reviews/implementation-plan-2026-10-11.md`) builds. Where the reference HTML and this spec differ, the spec wins. The spec also lists the fixes the mockup still needs.

## 1. Tokens (CSS variables, from the reference)

| Token | Hex | Job |
|---|---|---|
| `--bench` | `#292D30` | The workspace behind the windows |
| `--face` | `#3A3F43` | Window and panel faces |
| `--well` | `#22272B` | Recessed areas: lanes, grids, meters, inputs |
| `--paper` | `#E8ECEB` | Primary text |
| `--etched` | `#BCC4C7` | Secondary text, rules and markings; drums |
| `--pulse` | `#E9BD67` | Amber: the playhead, the active state, the kick (and the bass, mixed toward it) |
| `--pitch` | `#8EB9D4` | Blue: notes and pitched material; acid (texture and shapes are mixed from it) |
| `--fault` | `#F1A091` | Errors and missing media only |

- **Derived tokens:** `--edge`, `--lip` and `--key-face` are made with `color-mix` from the base tokens; do not add new hues.
- **Track colours:** these are roles, not decoration (`--kick`, `--bass`, `--acid`, `--drums`, `--texture`, `--shape`).
- **Mapping to today's app:** these replace the `--cs-*` slate, aluminium and tape tokens in `apps/web/src/styles.css`. The `--cs-*` names stay as aliases until the old views are gone.

**Type:**
- Face: **IBM Plex Sans** (SIL OFL 1.1; self-host it through `@fontsource`, as Archivo is today), weights 400, 500 and 600.
- Scale at 1080p: **11 / 12 / 13 / 18 / 24 px**. 12 px is the body size; 11 px for dense labels; 13 px for window titles and values; 18 px for the transport; 24 px for the position readout.
- Sentence case everywhere. **Tabular figures** (`font-variant-numeric: tabular-nums`) for every number.
- Permanent Marker is retired from the chrome.

**Shape and depth:**
- Radius: 1–3 px for controls, 5–6 px for windows only.
- Elevation: three shadows with one light from the top left:
  - `--depth-rest` for unfocused windows;
  - `--depth-focus` for the focused window;
  - `--depth-drag` while dragging.
- The browser is 240–264 px wide, and resizable.

## 2. The workspace model (P2.1–P2.3)

- **Pinned:** the transport bar on top, then a window bar (Windows menu, quick toggles, key, length, Cables, Snap, Tile, Layouts), and the browser on the left (Project, Samples and packs, Sounds, Instruments and effects, Generated takes, with search and an empty state). A status bar at the bottom shows the hint for the control under the mouse, the sample rate, the latency and the underruns.
- **Floating windows:** Playlist, Piano roll, Mixer (all strips, master pinned, Details/History tabs), Channel rack, and effect editors (Pro EQ first).
  - Every window has a title bar with detach, minimise, maximise and close, plus a resize grip.
  - **Snap** to edges and to other windows, with an amber guide.
  - **Tile.**
  - **Layouts:** Arrange, Mix, Sound design, Save current…
  - **Detach** opens the window in its own browser window, for a second monitor. It needs engine wiring and comes last (§6).
  - **Plugin windows (added 2026-10-11):** an effect editor of the plugin line opens in a `PluginFrame`. That is this window chrome around a plugin face with a fixed base size, and resizing snaps to 100, 125, 150 or 200 %. Inside the frame, the face uses the plugin family's own tokens (`docs/design/plugins/`), scoped under `.pf`, so the two systems never mix. See `docs/design/coverage.md` for which surfaces are plugin faces.
- **Session:** the song session owns the engine and the transport (P2.1). Windows are views; the window layout lives in its own workspace store (persisted, and written into `.csp` as `workspace`, P1.4) and never copies song data.
- **The input contract (P2.3):**
  - mouse: click, Ctrl and Shift selection, box select; double-click opens, never deletes; right-click menus; Esc; wheel and zoom;
  - the keyboard map from Astra §3; the C key cycles the cables.

## 3. The cable layer (from the patch bay)

Each row of `song.connections` is drawn as a cable between the ports of the windows it joins (for example "LFO 1 → Acid cutoff", "Kick env → PsyBass duck"). Cables follow their windows as they move. Ports have a shape: round for audio, hex for modulation, square for notes.

**Visibility modes, cycled by the C key** (the user's decision, 2026-10-11):

| Mode | Cables touching the focused window | Other cables |
|---|---|---|
| **Full** | 100 % | 100 % |
| **Dim** | 45 % | 45 % |
| **Focused** (default) | 100 % | 45 % |
| **Off** | hidden | hidden |

- Hovering over any cable or port brings that cable to 100 % in every mode except Off.
- The chosen mode is a per-viewer preference, kept in the workspace store.
- **Ports on plugin faces:** a plugin face marks each parameter's port with `data-port="<param>"`. The cable layer anchors cables there exactly as on rack panels. The face hides its ports in VST mode.

### 3.1 Wiring mode on the desk ("WM", 2026-10-12)

The desk had two ways to make a modulation cable that did not meet: the phone's wiring mode (marks on `<Wire>` controls, only inside the Cables window, blind to every plugin face) and the cable layer (drag from a source jack, but the jacks live only in the Modulators, Macros, Shape and Cables windows). WM makes them one mode.

- **The Wire key** (W, and a "Wire" key on the window bar beside "Cables: …"). Wiring is a mode for making cables; the C key's visibility mode stays separate. Esc or W leaves it.
- **While wiring:**
  - every parameter port on every open window lights (plugin faces, mixer strips, panels), and controls stop editing: a click on a control picks its port, a drag on it starts a cable (as the phone's `WireHost` does now);
  - **the source shelf** slides in along the bench's bottom edge: one jack per source in the song (each LFO, Random and envelope follower, each macro, each shape layer, each XY axis, note velocity, pitch and accent), grouped by track, plus "New LFO" and "New Random" for the focused track.
- **Connect in any direction:** drag a source jack to a port, drag a port to a source jack, or click one then the other. Keyboard: Tab moves between lit ports and jacks, Enter picks, Enter on the other end connects, Esc drops the pick. One accepted connection is one undo step (`addCable`, as the menu does).
- **While one end is picked,** only the ends it can legally join stay lit (the same rule as now: the cable picker's catalogue, no structural target, no self-target, no cycle); the others dim to 30 % and say why on hover ("Tempo can't take a cable").
- **Marks:** "Mark for connection" joins the parameter menu on every control; a marked port shows a small amber notch. The Cables window lists the marks and connects all of them to one source in one undo step. The phone's `WireHost`/`WireBar` stay on the phone page only.
- **Audio stays in Routing.** WM is for modulation cables only.

## 4. The 3D view

- **Where:** the mixer's History tab, showing the master's spectrum history.
- **Modes:** Surface (react-three-fiber, monochrome, lit by the same top-left light; you drag to turn and tilt it; it never rotates on its own), Ridges, and Flat (2D).
- **Fallback:** Flat is chosen automatically under `prefers-reduced-motion` or when WebGL is unavailable.
- **Data:** it shares one analysis feed with the Pro EQ and Pro Filter backdrops and the meters (insight T22).
- **Budget:** under 2 ms of main-thread time per frame, and the FFT stays off the main thread.

## 5. Fixes the reference still needs (build these, do not copy the mockup)

1. **Cables cover content.** At both sizes the LFO cable runs over the piano roll's notes and velocity lane, and over the rack's "Space" macro label. Route each cable behind any window that is not one of its ends, then over the bench; the §3 dimming covers what is left.
2. **"Focused" does not dim in the mockup.** Implement §3 exactly.
3. **The empty state was lost in the merge.** Restore Sol's browser empty state ("No Sounds match …", a suggestion, Clear search). Keep the missing-sample error (Locate sample).
4. **At 1080p the browser cuts off "Generated takes".** Sections must collapse or scroll inside the panel, with sensible heights.
5. **Pass the brief's quality floor in the real app:** visible focus (the mockup has `:focus-visible`), reduced motion (one rule in the mockup; the real app needs it everywhere), text contrast of at least 4.5:1, and nothing broken at 1280×800.

## 6. Build order (inside Phase 2)

1. **Tokens and type:** CSS variables and IBM Plex Sans, with the old tokens kept as aliases.
2. **The session owns the engine (P2.1),** so playback survives a page change.
3. **The window manager:** the workspace store, snap, Tile, layouts, the browser and status bar.
4. **Windows:** Playlist, Piano roll, Channel rack, Mixer (P2.4), Pro EQ. Each moves today's view into a window, without rewriting its logic. Effect editors go into the `PluginFrame`; the new Pro EQ and Pro Filter faces replace today's editors when PF4 lands (PF track in the plan).
5. **The cable layer,** with §3 and §5.1.
6. **The 3D history (§4).**
7. **Detach to a second window.**

Gates for each step: typecheck, tests, build, the sellable licence audit, a Chrome check at 1920×1080 and 2560×1440, and the user's look.
