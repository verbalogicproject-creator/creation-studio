# Plugin family, entry `claude`: "Glass and bezel"

**Lens:** the instrument's display. The curve is the plugin. Everything else is the bezel that frames it, and the bezel is lettered like a measuring instrument: a lab analyser crossed with a console module.

## Tokens

| Token | Hex | Job |
|---|---|---|
| `--pf-chassis` | `#26282B` | The cast body behind everything. Sits next to the workspace `--bench` `#292D30` so a face never looks pasted in |
| `--pf-plate` | `#313438` | Raised control plates on the deck |
| `--pf-glass` | `#191D1D` | The display glass: a dark with a faint grey-green cast, like old analyser glass. Not a tinted near-black stand-in: it is the only surface with that cast |
| `--pf-legend` | `#E6D9BF` | Champagne legends and values (8.5:1 on the plate) |
| `--pf-legend-dim` | `#B4AA96` | Secondary legends (5.6:1 on the plate) |
| `--pf-trace` | `#EBBE6A` | The signal: the curve, the selected node, the value arcs. Within a few steps of the workspace `--pulse` `#E9BD67` |
| `--pf-patina` | `#8FC2AE` | **Modulation only**: cable arcs, live values, port anchors. Verdigris is the colour bronze turns over time; here it means "something else is moving this" |
| `--pf-fault` | `#F1A091` | Errors only. The same value as the workspace's |

**Per-plugin bezel tints** (`--pf-tint`, set by `data-plugin`). The bezel and the wordmark plate take the tint; nothing else does:

| Plugin | Tint | Material it suggests |
|---|---|---|
| Pro EQ | `#6B5236` | Oiled bronze |
| Pro Filter | `#6E4231` | Fired copper |
| Grind | `#3E4A57` | Blued steel |
| Squash | `#55574F` | Pewter |
| Instruments (Acid, Wob, …) | `#4E4A5E` | Smoked anodising: one tint for every instrument, so effects and instruments read apart (`kit.html`) |

Legends on a bezel are `#F3E9D2`, with a 1 px dark shadow underneath: paint-filled engraving. They score at least 5.8:1 against the lightest bezel.

**Type: Barlow, a single family, with width doing the work.**
- Barlow is a DIN-derived grotesque: the lettering of road signs and German instrument panels. It is legible at 11 px and has true tabular figures (`tnum`). OFL licence.
- **Barlow Semi Condensed** sets the legends and values, so labels fit under knobs without tracking.
- **Barlow Condensed 600** sets only the wordmark.

| Size at 100 % | Use |
|---|---|
| 11 px | Legends |
| 12 px | Values and buttons |
| 14 px | The selected-band readout |
| 20 px | The wordmark |
| 28 px | The large value on the display (the dragged parameter) |

- Sentence case everywhere; no tracking.
- Numbers always use `tabular-nums`.

**Space, elevation and light.**
- **Grid:** 8 px, with 16 px outer margins. Base size **960×600** for every plugin in the family: one window size in a host, so the four plugins tile alike.
- **Light:** one light from the top left, the same as the workspace.

| Elevation | What sits there | How it is drawn |
|---|---|---|
| −2 | The glass | Inset, deepest |
| −1 | Wells: preset name, number entry, segment tracks | Inset |
| 0 | The chassis | |
| +1 | Plates, and the bezel lip | |
| +2 | Knob caps and latched buttons | A latched button sinks to −1 |

- **Radius:** 2 px for controls, 4 px for plates, 6 px for the bezel, 8 px for the chassis.

**Scaling.**
- The face is built in CSS px at 960×600 and scaled with CSS `zoom` at 100, 125, 150 and 200 %. In a host it would be the editor's scale factor.
- Everything is vector: SVG for knobs and curves, and the canvas spectrum re-renders at `devicePixelRatio × scale`. No raster textures; the brushing is a repeating gradient.

## Layout

**Pro EQ:**
```
┌───────────────────────────────────────────────────────────────────────┐
│ [Pro EQ]  ◂ Bass tidy, master ▸   A B  Copy   ↶ ↷         Output ◯   │  name strip (48)
│╔═════════════════════════════════════════════════════════════════════╗│
│║ +18                                                                  ║│
│║   glass: grid, spectrum (fill), summed curve (trace), band nodes    ║│  bezel + glass (352)
│║ −18                                     selected-band flag          ║│
│╚═ 20   50   100   200   500   1k   2k   5k   10k   20k ═════════════╝│  scale engraved in the bezel lip
│ ① ② ③ ④ ⑤ ⑥ ⑦ ⑧  │ Bell ▾ │  Freq ◯  Gain ◯  Q ◯ │ Slope ▭ │ St M S │ │  deck: one band strip (152)
└───────────────────────────────────────────────────────────────────────┘
```

**Pro Filter:**
```
┌───────────────────────────────────────────────────────────────────────┐
│ [Pro Filter] ◂ Talk wow ▸  A B  Copy  ↶ ↷                 Mix ◯ Lvl ◯│
│╔═══════════════════════════════════════════════╗ ┌──────────────────┐│
│║ response curve, cutoff/reso point, keep-lows  ║ │ Vowel  A u ── B a││  glass (left) + a side well:
│║ shade; in Formant mode the formant peaks      ║ │ morph track      ││  the vowel pair or the note
│╚═ 20  100  1k  10k ════════════════════════════╝ │ Note env (ADSR)  ││  envelope shape
│ Character │ Type (8) │ Slope │ Cutoff ◯ Reso ◯ │ Drive ◯ style pre/post│
│ Spread ◯ │ Keep lows ◯ │ Env A D S R Depth                            │
└───────────────────────────────────────────────────────────────────────┘
```
- Alignment: left-aligned legends under centred knobs. Values sit under their legends.
- The display scales are the only centred text, because they mark positions.

## Principles

1. **The display is the product.** It takes 60 % of the face. Its scales are engraved into the bezel itself, never floated inside the glass, so the glass carries only sound: the grid, the spectrum and the curve.
2. **Material says which plugin; colour says what is happening.**
   - The bezel tint names the plugin.
   - Amber is the signal and the user's own setting.
   - Verdigris is modulation: anything a cable or the host is moving.
   - Coral is an error.
   - No other hues.
3. **Honest hardware.** Every control is a real or planned parameter. There are no lamps without a job, and nothing reports what the DSP does not measure.
4. **Boldness is spent once,** on the bezel with its engraved scales. The deck stays a quiet row of plates.

## First plan → changed to → because

1. **Monospace numerals** (the Stitch default) → **Barlow's tabular figures** → the brief bans monospace labels, and a DIN grotesque with `tnum` already stops the jitter.
2. **An amber glow under the curve** → **a crisp 1.5 px trace over a flat 14 % fill** → a glow blurs at 200 % and reads as neon; analyser traces are sharp.
3. **A titled section on every deck group** ("Filter", "Tone", "Output" in caps) → **groups separated by machined seams, with only the legends** → the titles repeated what the controls already say.
4. **Blue for modulation** (the workspace's `--pitch`) → **verdigris** → blue means notes in the workspace, and a face sitting in a window must not reuse it with a different meaning. Verdigris also belongs to bronze.
5. **A separate base size per plugin** → **one 960×600** → one host window size for the whole line is part of feeling like a family.

## The accessory removed

Corner screw heads on the chassis. They were drawn, looked good at 100 %, and said nothing.

## Beyond effects (kit.html)

The same kit covers more than effects:
- **Instruments:** an Acid face shows steps and the filter ride; a Wob face shows the wobble shape.
- **Macros** show how many cables each one drives, in verdigris.
- **Modulators:** an LFO shows its shape in a small glass, with its synced rates.

That way the instruments, macros and modulators that sit in neither design system have a home.

## How it maps to code

- **The root:** `.pf[data-plugin]` carries the tokens as CSS variables, scoped so the workspace tokens never leak in and these never leak out.
- **The kit components:**
  - `Knob` (sizes L 56 px and S 40 px; the props `value`, `mod` (a range and a live value) and `port`);
  - `Segments`;
  - `Latch`;
  - `NumberEntry`;
  - `PresetStrip`;
  - `Glass` (the bezel, scales and canvas layers);
  - `Meter`.
- **The bridge:** each component reads and writes only through `ParamBridge`:
  - `spec`, `get` and `set`;
  - `begin` and `end` around a gesture: one undo step in the studio, a host automation gesture in a VST;
  - `subscribe`, which delivers both set and live values, so the verdigris arc comes from the bridge, not from app stores;
  - `analysis`: the spectrum feed;
  - `presets`;
  - `scale`.
- **Port anchors** are `<i class="port" data-port="b4_gain">`. The studio's cable layer reads their positions; VST mode hides them with `.pf[data-host="vst"] .port { display: none }`.
