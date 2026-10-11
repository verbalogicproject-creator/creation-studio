# The plugin family: design spec (PF2, chosen 2026-10-11)

**The decision.**
- **The pick:** after the two-way bake-off (`plugins/brief.md`, `plugins/comparison.md`), the user chose **Claude's "glass and bezel"** as the base, with four parts from **Sol's outboard family**. Each plugin's tint goes on the **bezel only**.
- **The references:**
  - the base: `plugins/claude/` (`pro-eq.html`, `pro-filter.html`, `kit.html`, `DESIGN.md`);
  - the parts to take: `plugins/sol/`;
  - the inspiration: `plugins/reference/` (Stitch; the name is dropped).
- **Where this spec and the mockups differ, the spec wins.**

The design serves two places. **Today**, a face sits inside a workspace window, through the `PluginFrame` (`workspace-spec.md` §2). **Later**, the same web editor runs inside a CLAP/VST3 plugin, in a webview. Both use the one `ParamBridge` (PF3 in the plan).

## 1. Tokens (scoped under `.pf`; they never leak into or out of the workspace)

| Token | Hex | Job |
|---|---|---|
| `--pf-chassis` | `#26282B` | The body |
| `--pf-plate` | `#313438` | Raised control plates |
| `--pf-glass` | `#191D1D` | The display glass, nothing else |
| `--pf-legend` | `#E6D9BF` | Legends and values |
| `--pf-legend-dim` | `#B4AA96` | Secondary legends |
| `--pf-trace` | `#EBBE6A` | The signal: the curve, the user's set values, the selection |
| `--pf-patina` | `#8FC2AE` | Modulation only: cable ranges, live (applied) values, port anchors |
| `--pf-fault` | `#F1A091` | Errors only |
| `--pf-tint` | per plugin | The bezel and wordmark plate only |

**Bezel tints:**

| Plugin | Tint | Material |
|---|---|---|
| Pro EQ | `#6B5236` | Bronze |
| Pro Filter | `#6E4231` | Copper |
| Grind | `#3E4A57` | Blued steel |
| Squash | `#55574F` | Pewter |
| Every instrument (Acid, Wob, and the rest) | `#4E4A5E` | Smoked |

- **Legends engraved on a bezel:** `#F3E9D2` with a 1 px dark shadow below; at least 5.8:1 contrast.
- **Type:** Barlow (OFL; self-host it through `@fontsource` in the app).

| Face | Size | Job |
|---|---|---|
| Barlow Semi Condensed 400/500 | 11 px | Legends |
| Barlow Semi Condensed 400/500 | 12 px | Values and buttons |
| Barlow Semi Condensed 400/500 | 14 px | Readouts |
| Barlow Semi Condensed 400/500 | 28 px | The large display value |
| Barlow Condensed 600 | 20 px | The wordmark |

  Use tabular figures, sentence case and no tracking. **No middle-dot meta strings** (Sol's `Band 4 · Bell` becomes "Band 4, bell").
- **Size and scale:** every face has a fixed **960×600** base and scales as a whole at 100, 125, 150 and 200 %. Everything is vector; a canvas re-renders at `devicePixelRatio × scale`.
- **Light:** one light, from the top left.

| Elevation | What |
|---|---|
| −2 | The glass |
| −1 | Wells and segment tracks |
| +1 | Plates and the bezel |
| +2 | Knob caps |

- **Radius:** 2 px for controls, 4 px for plates, 6 px for the bezel, 8 px for the chassis.

## 2. The face layout (every plugin)

1. **The name strip:**
   - the wordmark plate (tinted);
   - the preset well: previous, the name, next;
   - A and B, and "Copy A to B";
   - Undo and Redo;
   - the plugin's own output controls, if it has them (Pro EQ: Output, Bypass).
   - No host chrome: no I/O, no oversampling, no global bypass unless the DSP has the parameter.
2. **The bezel and glass:**
   - the glass takes about 60 % of the face;
   - its scales are engraved on the bezel lip (frequency below, dB on the left), never inside the glass;
   - the large value sits top right in the glass;
   - **"Set vs applied" (from Sol):** whenever a cable or the host moves the parameter being shown, the readout reads, for example, "Set 1.42 kHz, applied 1.58 kHz", with the applied part in patina.
3. **The deck:** plates separated by seams, with no section titles.

**Pro EQ:**
- **The band strip (from Sol)** runs between the glass and the deck: eight permanent keys. Each key shows:
  - the band number;
  - a small shape icon;
  - the frequency;
  - the channel (Stereo, Mid or Side);
  - an on lamp, which is a latch.

  Clicking a key selects the band; clicking its lamp turns the band on or off. This replaces the entry's 1–8 buttons.
- **The deck:**
  - Shape (segments);
  - Frequency, Gain and Q (large knobs);
  - Slope (segments; enabled only for low-pass and high-pass; bands 1 and 8 offer 6–48, bands 2–7 offer 6 and 12);
  - Applies to (Stereo, Mid, Side);
  - Output, with a meter.

**Pro Filter:**
- **The glass:** the response; a cutoff/resonance handle that sits on the curve; the shaded "lows kept" region; the cable's range as a patina bar along the top; the set curve dashed when a cable moves the cutoff.
- **The side well:** the vowel pair (A and B as segments a, e, i, o, u, and the Morph knob, with the word it says) and the note envelope (an ADSR drawing, plus Attack, Decay, Sustain, Release and Depth).
- **The deck:**
  - row 1: Character, Slope, Shape (8 types), Process (Stereo, Mid, Side), Cutoff and Resonance;
  - row 2: Drive style, Drive placement, Drive; Spread and Keep lows; Mix and Level.
- **Planned controls:** they appear as their DSP lands (P3.4, P3.4c). A face never shows a control without a parameter.

## 3. The kit (one component each; React in `packages/plugin-ui/kit/`)

| Component | Spec |
|---|---|
| `Knob` | Sizes L (52–56 px) and S (36–44 px); 270° travel; engraved ticks; an amber value arc (bipolar from the centre); a patina outer arc for the cable range and a patina dot for the live value; a port anchor in its legend. Drag (Shift for fine), double-click to reset, wheel, arrow keys. Its value line is a **number entry (from Sol)**: always visible under the knob as a small well; click to type ("3.24k", "−6"), Enter to commit, Esc to cancel. The live value shows under it in patina while a cable moves it |
| `Segments` | A recessed track; the active segment is a raised plate with an amber legend. It replaces every native `<select>` (no native dropdowns in a face). With more than 5 options, it wraps into two rows |
| `Latch` | A square key that sinks when on, with an amber bar |
| `BandKey` | The Pro EQ band strip key above |
| `PresetStrip` | The well, previous/next, A/B, Copy, Undo/Redo. The error line sits under the strip in fault colour, with "Keep current settings" |
| `Glass` | The bezel (tint), the engraved scales, and layers: grid, analysis (T22 feed), curve, handles, readout |
| `Meter` | Thin; the level in legend-dim, the peak hold in amber |
| `Port` | A 7 px ring in patina, filled when cabled, carrying `data-port="<param>"`. Hidden when `.pf[data-host="vst"]` |

**The state matrix (from Sol's `kit.html`) is the acceptance format.** Every component is shown, and tested, in rest, hover, focus, active, modulated and disabled.
- Focus is a 2 px amber outline, offset 2 px.
- Disabled keeps the legends readable, at 45–50 % opacity on the control only.

## 4. Behaviour (shared through `ParamBridge`)

- **Undo:** each gesture calls `begin(param)`, then `set`, then `end(param)`, which makes **one undo step** in the studio and one automation gesture in a host.
- **Values:** `subscribe` delivers both the set and the applied value. Amber shows set; patina shows applied.
- **Planned controls:** a "mark planned controls" toggle exists only in the mockups and in dev builds, never in a shipped face.
- **The empty state:** Pro EQ with no band on reads "Double-click the curve to add a band".
- **The preset error:** "This preset is from a newer Pro Filter. Update the plugin to open it."
- **Reduced motion:** freeze the spectrum and the live animations, but keep the values updating.

## 5. Beyond effects (from `coverage.md`)

- **Instruments** use the same face, with the smoked tint and a signature glass: Acid shows its steps and the filter ride; Wob shows its wobble shape.
- **Macros and modulators**, inside the workspace, use this kit's `Knob` and patina cable counts, so a knob looks the same everywhere. This closes the macro and modulator gaps in `coverage.md`. They stay workspace panels, not plugin faces.
- The instrument face layout is designed when the first instrument is moved: Acid, in Phase 2 step 4, or the Wob (W3), whichever comes first.

## 6. Build order (PF3 → PF4; the plan's PF track)

1. **PF3:** `packages/plugin-ui`: the bridge, its contract test and the boundary test (the coordinator); the kit with its state-matrix tests (a worker).
2. **PF4:** the Pro EQ face, then the Pro Filter face, mounted in the `PluginFrame` at Phase 2 step 4; the curve maths moves from `apps/web/src/pages/Synth/proeq/` and `profilter/`.
3. **Gates for each step:** typecheck, tests, build, the sellable audit, a Chrome check at 100 % and 200 % inside a workspace window, and the user's look.
