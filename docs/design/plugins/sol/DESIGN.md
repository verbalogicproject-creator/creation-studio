# Sol · plugin family proposal

2026-10-11. Starting lens: boutique outboard. These are silent, standalone design prototypes, not connected to the studio or a DSP. No vendor name is proposed.

## Tokens, written before the faces

| `.pf` token | Hex | Job |
| --- | --- | --- |
| `--chassis` | `#282B2D` | Frame, rotary bodies, neutral page surround |
| `--well` | `#191E20` | Display glass, number-entry recesses |
| `--ink` | `#F0E5D1` | Primary legends, values and plugin wordmark |
| `--legend` | `#C7BBA8` | Champagne secondary legends and scales |
| `--signal` | `#E8BA72` | Amber response, selected controls and set-value index |
| `--cable` | `#A5CAD0` | Cable range, applied-value index and studio ports |
| `--fault` | `#F0AAA0` | Preset compatibility error and invalid typed values |
| `--edge` | `#777268` | Non-text machining edges, ticks and separator rules |

Four solid anodised faceplate tints are additional per-plugin material tokens: EQ **warm nickel `#48433A`**, Filter **petrol `#304A4C`**, Grind **oxide `#553D39`**, Squash **indigo `#3D4056`**. Tint covers the header and the continuous control deck, rather than a tiny colour badge; it survives a 25% thumbnail. Signal remains amber on all four. Blue-green means an applied cable value, not a second signal colour. All legend text uses ink or champagne, never the machining-edge colour.

Typography: **Barlow** 400/500/600/700 for sentence-case legends and tabular values; **Barlow Condensed** 500/600 for the small plugin wordmark only. Both load from Google Fonts, with Arial / Arial Narrow fallbacks when offline. Base sizes: 11 px ticks and helper text, 12 px legends, 13 px buttons, 16 px values, 20 px display readout, 32 px wordmark. No monospace or tracked capitals. The condensed wordmark reads like a stamped model name; it is not a vendor logo.

Spacing: 4 px unit; 8 px control gaps; 16 px group gutters; 20 px face inset. Shape: 2 px keys and entry recesses, 6 px chassis corners, circular rotary controls at 68 and 42 px. One light from the top left: pale top/left lips, black bottom/right occlusion; display inset 2–5 px, control deck raised 1 px, rotary cap raised 3 px. Small local knob bevels are allowed; there is no full-face gradient wash, blur texture or signal glow. All graphics are SVG, CSS and text.

## Base size and scale

Both faces are **920 × 600 CSS px**. The dense target Filter earns the extra 40 px over the brief's approximate 560 px height. Each page centres a fixed-size stage and scales its entire face with one transform, at 100/125/150/200%. The stage's width and height change to match the transformed face; small viewports scroll, never rearrange the plugin. SVG viewBoxes preserve curves, ticks and knob markings at 200%. The page toolbar sits outside the face and is excluded from the future plugin editor.

## Layout concept

The object is a single slab with an instrument aperture and a continuous deck. The bold move is the **band index rail**: eight permanent keys, each carrying its own miniature filter glyph, frequency and channel mode. Selection moves one common control deck beneath that rail. Off bands keep their positions and settings. There are no eight duplicate parameter cards.

```text
Pro EQ · 920 × 600
┌──────────────────────────────────────────────────────────────┐
│ Pro EQ                  [Preset ▾] [A B] [↶ ↷]      [Bypass] │
├──────────────────────────────────────────────────────────────┤
│  Band 4 · Bell                       Mid ┄  Side ···  Stereo │
│                                                              │
│      spectrum / amber curve / 8 permanent numbered handles    │
│                     [3.24 kHz  +3.5 dB]                      │
│  10      100          1k                         22k          │
├──────────────────────────────────────────────────────────────┤
│ [1 HP] [2 shelf] [3 bell] [4 bell] [5 off] … [8 off]         │
├──────────────────────────────────────────────────────────────┤
│ Band 4 [On]   Frequency ◎  Gain ◎  Q ◎   │ Output ◉          │
│ [Bell ▾]      [3.24 kHz]   [+3.5] [1.4]  │ [0.0 dB]         │
│ [Slope ▾]      Stereo / Mid / Side       │ signal meter       │
└──────────────────────────────────────────────────────────────┘
```

```text
Pro Filter · 920 × 600
┌──────────────────────────────────────────────────────────────┐
│ Pro Filter               [Preset ▾] [A B] [↶ ↷]             │
├──────────────────────────────────────────────────────────────┤
│  Low-pass · Ladder         Set 1.42 kHz / Applied …           │
│        response + spectrum                                  │
│        cable range ┄┄┄┄  ○ set  ● applied                     │
│  20      100           1k                         20k          │
├──────────────────────────────────────────────────────────────┤
│ Cutoff ◎  Reso ◎ │ Character / Type │ Drive ◉ Style / Place  │
│ Spread ◉         │ Slope / Mode     │ Mix ◉   Level ◉         │
├──────────────────────────────────────────────────────────────┤
│ Vowels u → a [Morph ◉] │ Keep lows ◉ │ Note envelope         │
│                        │            │ A ◉ D ◉ S ◉ R ◉ Depth │
└──────────────────────────────────────────────────────────────┘
```

The Filter's two control rows are organised by signal job, not identical boxes. Vowels are always in the same place, disabled until Formant is selected. The note-envelope miniature gives shape to its five controls without inventing an LFO, a transport or a note-trigger button.

## Principles

Read the sound before reading the settings. Give the physical object enough depth to locate a hand, while keeping the display quiet enough for long sessions. Let one parameter have two visibly different truths: an amber set value that stays put and a blue-green applied value that moves. Put variety into the four faceplate materials and their signature plots, keeping every control familiar across the line. Boldness is spent on the permanent EQ index rail and the Filter's large, deliberately tactile cutoff control, not decorative machinery.

## Brief review and revisions before building

| First plan | Changed to | Because |
| --- | --- | --- |
| Eight little EQ control plates | Eight index keys and one selected-band deck | The curve needs width; permanent slot identity is real, eight repeated cards are clutter. |
| Bronze Filter face matching EQ | Petrol Filter, oxide Grind, indigo Squash | Four instruments must be recognisable before any thumbnail legend can be read. |
| A lit ring following modulation | Separate dashed range and applied index; fixed amber set index | A moving knob alone conceals the stored value; glow also repeats a Stitch tell. |
| Current Filter with an expandable future drawer | Two permanent rows for the target Filter | The brief asks for the future layout now; opening a drawer would hide the vowel pair and note envelope. |
| Tiny uppercase engineering captions | Sentence-case Barlow, minimum 11 px | The engraving is expressed by light and material, not monospace tracking or fake telemetry. |

Accessory removed: **the four ornamental corner screws**. An inset perimeter lip already explains assembly; screws consumed attention without explaining the sound. No screws remain on the faces or thumbnails.

## Parameter truth and assumptions

Read: `brief.md`, reference README and all seven PNGs, workspace spec §1, both real descriptors and both page models; P3.4/P3.4c were read to clarify the target state. Repository guidance was read for integration boundaries. The other designer's entry was not read.

- EQ keys use real names `b1_on` … `b8_on`; the selected deck exposes `bN_type`, `bN_freq`, `bN_gain`, `bN_q`, `bN_slope`, `bN_stereo`. Output and bypass use `output` and `bypass`. All 58 parameters are reachable by selection; every exposed parameter has a studio port. Selecting a band is editor state, not a DSP parameter. Off bands can be edited without enabling them. Double-clicking empty graph space adds the first off band; this prototype does not persist the real model's separate `used` flag.
- The exact example starts with bands 1/2/3/4/7 on: HP 32 Hz at 24 dB/oct; Mid low shelf 95 Hz +1.2 dB; Bell 340 Hz −1.8 dB Q2.1; selected Bell 3.24 kHz +3.5 dB Q1.4; Side high shelf 11.8 kHz +2 dB. Bands 5/6/8 are off, parked at illustrative 850 Hz / 1.62 kHz / 18.5 kHz. Unspecified Q values use 0.707107. EQ slope availability follows the descriptor: indices 0–5 for bands 1/8, 0–1 for 2–7. Gain is disabled for cuts/notch; slope is disabled for non-cuts, with settings preserved.
- Today's Filter names and limits are exactly `character`, `type`, `slope`, `cutoff`, `reso`, `drive`, `spread`, `mix`, `level`. Clean's five types and Ladder's LP/HP/BP restriction come from the real model. Planned Comb/Formant/Phaser require Clean in this proposal; their future Ladder compatibility is undecided.
- Future names are **proposed bridge identities**, not claims about existing descriptors: `mode`, `vowel_a`, `vowel_b`, `morph`, `drive_style`, `drive_place`, `keep_lows`, `env_attack`, `env_decay`, `env_sustain`, `env_release`, `env_depth`. Vowels index a/e/i/o/u; styles index Soft/Warm/Hard/Fold; place indexes Pre/Post. Types append Comb/Formant/Phaser as 5/6/7. Existing slope indices remain 0=12 and 1=24; proposed 2=6 avoids silently reinterpreting old presets.
- Assumed future ranges: Keep lows 20–500 Hz, attack 1–2000 ms, decay 1–3000 ms, sustain 0–100%, release 1–5000 ms, depth −4 to +4 octaves. No added on/off switch is invented for Keep lows or the envelope. Zero envelope depth is neutral. The host recipe can expose a note modulator through the same bridge rather than implying the ADSR is already in the Filter DSP.
- Default Filter scene: Ladder low-pass, 24 dB, 1.42 kHz, resonance 0.48, drive +6 dB, spread +0.12, 100% mix, level −1 dB; u→a at 48% is retained but disabled outside Formant. Planned Keep lows starts at 110 Hz; note envelope 12/240/35%/160 ms, +1.5 octaves.
- Modulation is an explicitly illustrative cable demo (EQ Band 4 gain; Filter cutoff), not an internal oscillator or a real cable connection. It is identified in the page toolbar. Moving the base value does not replace it with the simulated applied value. VST mode hides port anchors; the applied indication remains, because a host can automate parameters there too. Reduced motion freezes spectrum, meters and applied movement, retaining one readable demonstration value.
- Responses are illustrative magnitude curves, not the production equations or phase response. EQ channels are shown separately when Mid/Side bands are active, rather than pretending those boosts simply add in stereo. Planned filter responses are recognisable illustrations; Keep lows is shown as a protected low-frequency region. Filter Mix and Level update magnitude; Drive, Style and Place are editable state, without a claim to predict nonlinear gain or harmonics. Envelope controls change the shape preview; no simulated note source is invented. No CPU, latency, precision or audio-quality claim is printed. The spectrum and meters are simulated, not measured; the toolbar says so. These files make no sound.
- Preset examples are local demo states. A/B stores two independent snapshots; each drag is one undo step. Error preview leaves the last valid state intact and prints the brief's exact compatibility message. Empty EQ preview turns all bands off and permits graph addition.

## How it maps to code

One `.pf` root owns every family CSS variable; material is a root modifier. Extract `PluginChassis`, `PresetStrip`, `Rotary` (68/42), `Segmented`, `Latch`, `NumberEntry`, `SignalMeter`, `PortAnchor`, `ResponseDisplay`, and `BandIndexRail` into a small kit. Page toolbar, simulation and frozen kit state classes stay outside the production components. Do not import workspace styling into `.pf`.

Use one host-supplied `ParamBridge`:

```ts
interface ParamBridge {
  spec(param: string): ParamSpec;
  get(param: string): { base: number; applied: number; range?: [number, number] };
  set(param: string, value: number): void;
  begin(params: string[]): void;
  end(): void;
  subscribe(listener: () => void): () => void;
  analysis: AnalysisFeed; // spectrum + meters, shared feed, not another analyser
  presets: PresetBridge;  // load, A/B snapshots, undo/redo, compatibility error
  scale: 1 | 1.25 | 1.5 | 2;
}
```

The studio adapter reads song base values and engine-applied readback, wraps each gesture in one command envelope, and resolves `data-port` anchors into the connections table. A CLAP/VST3 adapter implements the same contract through parameter gestures and the host analysis feed. The editor owns selection and focus only: **no app stores, no DSP in components, no cable value written back as a base value**. Proposed envelope controls can point at an engine note-modulator adapter; ownership must be settled in implementation. Production plots must use the existing shared equation sources and an insert-scoped analysis feed when available.

## Validation and remaining work

Completed without opening a browser or installing packages:

- Both inline scripts parse with Node's `vm.Script`. Static HTML has no duplicate IDs or missing label targets. The optional Filter error-dismiss lookup is null-guarded on the EQ page.
- A disposable, in-memory DOM shim exercised initialisation, knob gestures, typed entry (valid, invalid and cancelled), undo/redo, A/B, port identities, scene switches and all four scale values. EQ graph addition, graph dragging and the band-dependent slope menu passed. The Filter preserves state on preset error, enables morph for Formant and restores a valid type for Ladder. This checks JavaScript contracts, **not browser layout or native event delivery**.
- An in-memory Filter model check exercised all eight curve types at cutoff/resonance extremes, graph dragging as one history step, and reduced-motion applied-value freezing. No path contained NaN or Infinity. One strict comparison of 0.7 failed because JavaScript produced 0.7000000000000001; the corrected arithmetic check uses a tolerance.
- All **58 EQ parameter names and studio ports**, and all **9 current + 12 proposed Filter parameter names and ports**, are covered. Current limits/defaults/steps match the descriptors; Filter type/slope maxima are deliberately extended for the documented target enums.
- WCAG contrast calculated from sRGB: across all four faceplates, the well, chassis and kit material, ink ≥ **7.62:1**, legends ≥ **5.02:1**, amber ≥ **5.29:1**, cable text ≥ **5.41:1**, fault text ≥ **4.96:1**. Active-key dark text on amber also passes. Disabled legends retain the same palette; the edge token is never used for text.
- Component CSS is scoped to `.pf`; only page scaffolding and the universal box-sizing / reduced-motion rules remain outside it. Only the four requested deliverables are written. No browser, package installation, app edits, audio render or commit.

Browser layout, real pointer behaviour, font loading and audio remain unverified. With more time: validate at both producer monitor sizes and all four scales, tune rotary drag feel with the producer, and replace illustrative plots with the shared engine equations and actual analysis feed.

Proposed commit (left uncommitted):

```text
design(plugins): propose Sol outboard family and interactive faces

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
