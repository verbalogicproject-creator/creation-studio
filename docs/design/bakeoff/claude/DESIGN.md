# Creation Studio desktop workspace: the patch bay (designer `claude`)

`index.html` in this folder is the mockup. Open it directly; it needs Google Fonts and, for the 3D view, three.js 0.186.1 from jsDelivr. Without the network it falls back to system fonts and the flat history view.

## The one bold idea

**The cables are real.** Every modulation cable in the song (`song.connections`) is drawn as a physical patch cable across the workspace, from the port it leaves to the port it enters, even when the two ports sit in different floating windows. Drag the channel rack and the "LFO 1 → Acid cutoff" cable follows it, sagging under its own weight, still plugged into the piano roll's cutoff jack. The patch bay is not a separate page any more: the whole workspace is the panel, and the windows are modules mounted on it.

Everything else stays quiet so the cables and the music can be read: neutral slate chrome, one light, colour only where it carries information.

## Token system

### Colour (7 named values plus the cap set)

| Token | Hex | Job |
|---|---|---|
| `--ws` workspace | `#222b32` | The panel the windows are mounted on. Carries only the 16 px dot grid (the keyboard nudge and Tile gutter step). |
| `--panel` window face | `#2e3a44` | Window bodies, strips, the transport and the browser. Brushed horizontally at 1.2 % so it reads as metal, not as a flat fill. |
| `--well` recess | `#1a2228` | Everything recessed into a face: timeline, roll, meters, readouts. The music always sits in a well, so it always sits on the darkest, calmest ground. |
| `--legend` panel legend | `#e4e9ec` (dim `#a3afb7`) | Text, like printed legends on a module. Dim is 5.8:1 on `--panel`. Also the **selection** colour (a 2 px legend outline), because selection is "you wrote on it". |
| `--amber` signal | `#f2b33d` | The playhead, the position readout, the loop region, the focused window's power LED, the snap guide, the meter zone from −6 dB to 0. Amber means "this is live now". |
| `--tally` tally red | `#e0452b` (text `#ff9d8a`) | Clip and over, panic, the missing-sample error. Never used for a track. |
| `--tape` masking tape | `#e6d6a2` on ink `#1f2a33` | One job only: the user's own channel names on the mixer's scribble strips, in Permanent Marker. |
| Caps (track identity) | Kick `#d9483b`, Psy Bass `#e8c547`, Acid `#5ba67a`, Drums `#4a7fc1`, Texture `#eef0f1`; free sources (LFO, Random, macros) aluminium `#aab4bb` | Clips, notes, fader-cap stripes and **cables**. A cable takes the colour of its source. |

### Type

- **Barlow Semi Condensed** (400, 500, 600) for everything: the DIN-derived grotesque of hardware panel legends, narrow enough that "Psy Bass", "Pro Filter" and "−12.5 dB" fit a 90 px mixer strip at 12 px. Every number uses `font-variant-numeric: tabular-nums`, so the position, BPM, dB and Hz never jitter. No monospace anywhere.
- **Permanent Marker**, demoted to one job: names the user wrote on the tape of the mixer's scribble strips.

Scale at 1080p (px): **11** bar numbers, meter scales, axis ticks; **12** body, list rows, control values (the floor for reading); **13** window titles, buttons; **15** section names inside a window; **20** the transport position and BPM. Weights: 400 body, 500 controls and values, 600 titles and the readouts. Sentence case everywhere, letter-spacing 0 (no tracked-out labels).

### Spacing and grid

- 4 px base unit; controls step 4/8/12/16.
- Rows: browser rows 26 px, playlist lanes 34 px (audio and shape lanes 44 px), channel-rack rows 26 px, window title bars 30 px, transport 48 px, status bar 26 px.
- Workspace grid: 16 px dots. Arrow keys on a focused title bar move the window 16 px; Shift-drag snaps to the grid; Tile leaves 8 px gutters.
- Edge snapping: a dragged window snaps within 10 px of the workspace edges and of every visible window's edges.

### Light and elevation

**One light, from the top left**, high (about 45° azimuth, 60° elevation). Every raised object has a lighter top-left edge (`inset 0 1px 0` highlight) and casts its shadow down and to the right (`x > 0, y > 0`). Every recessed object has a dark top inner edge. Cables follow the same rule: a 1 px sheen sits on their upper-left side. The 3D view's directional light sits in the same place.

| Level | Used for | Shadow |
|---|---|---|
| e0 | Workspace | none |
| e-1 | Wells (timeline, meters, readouts) | `inset 0 1px 2px rgb(10 14 18 / .6)`, `inset 0 -1px 0 rgb(255 255 255 / .04)` |
| e1 | Keys, knobs, step buttons, fader caps | `inset 0 1px 0 rgb(255 255 255 / .14)`, `1px 2px 2px rgb(10 14 18 / .45)` |
| e2 | Unfocused windows | `2px 4px 10px rgb(10 14 18 / .45)`, `1px 1px 2px rgb(10 14 18 / .4)` |
| e3 | Focused window | `8px 18px 40px rgb(10 14 18 / .6)`, `2px 5px 10px rgb(10 14 18 / .4)` |
| e4 | Menus | `10px 22px 44px rgb(10 14 18 / .65)` |
| cables | Above all windows | own sheath and sheen; dimmed when they do not touch the focused window |

Radii follow hierarchy, not one value: windows 7 px, wells 3 px, keys 3 px, clips and step buttons 2 px, knobs and jacks round.

### Ports: honest about what they carry

A port is a jack. Its **nut shape** says what it carries, so shape works without colour:

- **round nut**: audio;
- **hex nut**: modulation (LFO, envelopes, macros, shape lanes, duck);
- **square nut**: notes.

An **output** sits on a small inverted dark plate (as on a Eurorack module); an **input** sits directly on the face. A patched port shows the plug in the cable's colour; an empty one shows the dark hole. Hovering a port puts its range in the status bar ("Acid cutoff, input, modulation. Range 40 Hz to 18 kHz; cables add to the knob.").

## Layout concept

Pinned transport on top, pinned browser on the left, status bar at the bottom; everything else floats on the workspace. The "Arrange" layout at 1920×1080:

```
┌ transport 48 ──────────────────────────────────────────────────────────────────────────┐
│ ▶ ■ ● ⟲ ♩  017:3:01  145.0  4/4  F♯ minor  load ▮▯▯ budget  ↶ ↷  Saved r294  Layouts Tile  Cables  Export  Panic │
├ browser 264 ─┬ workspace (dots every 16 px) ───────────────────────────────────────────┤
│ search       │ ┌ Playlist (focused, e3) ────────────────────┐ ┌ Channel rack ────────┐ │
│ Samples and  │ │ Intro   Build    Drop             Break    │ │ Kick  ■□□□■□□□■□□□■□ ⬡│ │
│  packs       │ │ 1 2 3 … [loop 17-24]  ▼ playhead            │ │ Hat   …               │ │
│ Sounds       │ │ Kick    ▬▬▬▬ ▬▬▬▬ ▬▬▬▬▬▬                   │ │ LFO 1          out ⬡──┼─┐
│ Instruments  │ │ Psy Bass     ▬▬▬▬ ▬▬▬▬▬▬                   │ └──────┌ Pro EQ: Acid ─┐ │ │
│  and effects │ │ Acid               [▬▬]▬▬ ▬▬               │        │ curve, 8 bands│ │ │
│  (find: no   │ │ Drums ...  Texture ~~~~  ⚠ missing         │        └───────────────┘ │ │
│  results)    │ │ Squelch  ╱‾‾╲╱‾‾╲                           │                          │ │
│ Generated    │ └─ ⚠ vox_breath_F#m.wav is missing. Locate… ─┘                          │ │
│  takes       │ ┌ Piano roll: Acid 1 ──────┐  ┌ Mixer ─────────────────────────────────┐│ │
│              │ │ ⬡ Cutoff ←───────────────┼──┼────────────── cable sags ──────────────┼┼─┘
│              │ │ notes, slides, accents   │  │ Kick PsyBass Acid Drums Tex Room Delay │ │
│              │ │ velocity lane            │  │ Master   ┃ Master history (3D / flat)  │ │
│              │ └──────────────────────────┘  └────────────────────────────────────────┘ │
├ status 26 ───┴─────────────────────────────────────────────────────────────────────────┤
│ hint for the control under the mouse                  48 kHz   Latency 72 ms   Underruns 0 │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

The "Mix" and "Sound design" layouts move the same windows (and minimise the ones that layout does not need):

```
Mix                                         Sound design
┌ Mixer (full width, tall) ─────────────┐   ┌ Piano roll ──────┐┌ Pro EQ ───────────┐
│ 8 strips          │ master history    │   │                   ││                   │
└───────────────────────────────────────┘   └───────────────────┘└───────────────────┘
┌ Playlist ─────────────────┐┌ Pro EQ ─┐    ┌ Channel rack ─┐┌ Mixer ──────────────┐
└───────────────────────────┘└─────────┘    └───────────────┘└─────────────────────┘
[Channel rack ─] [Piano roll ─]             [Playlist ─]
```

Alignment: everything inside a window is left-aligned to a 4 px grid; numbers are right-aligned in their columns (browser BPM and length, mixer dB) so the decimal points line up. Window chrome: title bar = power LED, title, window-specific tools, then detach, minimise, maximise, close, always in that order. A resize grip sits in the lower-right corner.

## Principles

This is a patch bay before it is a dashboard: the workspace is the panel, windows are modules screwed to it, and the cables of `song.connections` are physical objects that cross between them, so the signal flow of a psytrance patch (the kick ducking the rolling bass, the LFO opening the acid) is visible without opening a page. Ports tell the truth with their nut shape, and a cable takes the colour of the track it leaves, so colour keeps its one job of track identity. The music sits in the darkest wells with the most colour and detail, while the chrome is a narrow range of lit slate. The boldness is spent on the cables; the 3D master history is deliberately monochrome and still, lit by the same top-left light as the knobs.

## First plan → changed to → because

1. **Cable colour.** First plan: colour cables by signal type (amber for modulation, white for audio, blue for notes). → Changed to: a cable takes its source's track colour; the signal type is told by the jack's nut shape (round audio, hex modulation, square notes). → Because colour already has the job of track identity on clips, fader caps and notes; a second colour vocabulary would compete with the clips, and shape survives colour blindness and the dimmed state.
2. **The workspace as a Eurorack case.** First plan: rails top and bottom, HP holes, screws in every window corner. → Changed to: a plain slate workspace with a 16 px dot grid, and no screws. → Because rails and screws are costume that would be the same in any "synth" mockup; the dots are the one thing on the workspace that does a job (the nudge and Tile step), and the cables already say "patch bay".
3. **Cables always on top at full strength.** First plan: every cable drawn above every window, fully opaque. → Changed to: cables that touch the focused window are full strength, the rest are drawn at 30 % (with a Cables control: All, Focused, Off; key C cycles). → Because a cable crossing the playlist at full strength sits on the clips, and the brief says the eye meets the music first.
4. **The 3D view as the showpiece.** First plan: a slowly rotating spectrum terrain with a heat ramp (amber to red). → Changed to: a monochrome aluminium surface, still unless you drag it, lit from the top left, with amber only on the newest slice. → Because a heat ramp on a dark ground is exactly the neon look the brief rules out, it would split the boldness with the cables, and a surface that rotates on its own is motion that answers nothing.
5. **Typeface.** First plan: IBM Plex Sans Condensed with Plex Mono for readouts. → Changed to: Barlow Semi Condensed alone with tabular figures, Permanent Marker for scribble strips only. → Because a monospace for numbers is a listed tell, Plex reads as "developer tool", and DIN-like legends are what hardware panels actually carry; one family keeps the panel quiet.
6. **Section titles in windows.** First plan: small uppercase tracked labels ("INSERTS", "SENDS") like today's UI. → Changed to: 11–12 px sentence-case row labels only where a row would otherwise be ambiguous, and none above self-explaining things (the fader, the meter). → Because those eyebrows are today's biggest tell and most of them repeat what the control already shows.
7. **The empty state.** First plan: an empty Generated takes list ("No takes yet"). → Changed to: the Find field in Instruments and effects returning nothing for "granular", and pointing to Sample Synth. → Because a real producer will search for a plugin type we do not have; the useful answer names the instrument that does the job.

## Self-critique

What I was tempted by, and what I did:

- **A tinted near-black workspace** for contrast. I kept the workspace at `#222b32`, a lit slate one step below the window face, so windows read by their shadow and bevel rather than by a black void around them.
- **Glow on the playhead and meters.** The playhead is a 1 px amber line with a 7 px head; meters are flat fills with a 1 px peak line. Nothing glows.
- **Hover transitions everywhere.** Only two transitions exist: windows sliding when you pick a layout or Tile (160 ms, off under reduced motion), and the dimming of cables when focus changes. Hover changes state instantly.
- **Eyebrow labels.** I removed the uppercase section labels I had first drafted in the mixer (see revision 6). The mixer still has one 11 px label column at its left edge ("Inserts", "Sends", "Pan") because without it a 90 px strip's knobs are ambiguous.
- **Removed accessory: the tilted tape.** The first build rotated every scribble strip by −0.4° so the masking tape looked hand-applied. It was charm for its own sake, it made eight strips look untidy side by side, and it blurred the marker at 13 px. The tape now sits square; the handwriting alone says "the user wrote this". (The panel screws went earlier, at the plan stage: revision 2.)

Weaknesses that remain: the cables are drawn above every window, so a long cable can still cross a note in the piano roll when both ends are in focus; a later version should route cables behind windows that are not their ends (an SVG layer per z-index band). The channel rack is shorter on Drum Kit detail than FL users expect (two drum rows, not the full kit). Minimised windows stay where they were placed instead of docking.

## How it maps to React components and CSS variables

Tokens become CSS custom properties on `:root` in `apps/web/src/pages/Synth/workspace.css` (`--ws`, `--panel`, `--well`, `--legend`, `--legend-dim`, `--amber`, `--tally`, `--tally-text`, `--tape`, `--ink`, `--cap-kick` … `--cap-free`, `--t11` … `--t20`, `--e-well`, `--e-key`, `--e-win`, `--e-win-focus`, `--e-menu`, `--r-win`, `--r-well`, `--r-key`, `--r-clip`). A track's colour reaches its clips, strips and cables through one inline `--c` set on the track's elements.

| Component | Does | Notes |
|---|---|---|
| `<Workspace>` | The positioned container, the dot grid, snap guides, and the `<CableLayer>` | Owns a zustand slice `windows: Record<id, {x,y,w,h,state,z}>`, `focusedId`, `layouts`. Selectors return primitives per window. |
| `<FloatingWindow id title tools>` | Title bar (LED, title, tools, detach, minimise, maximise, close), body, resize grip | Drag with pointer capture; snap computed from the slice; Arrow keys nudge 16 px. Detach calls `window.open` with the same route and a `?window=<id>` query. |
| `<LayoutsMenu>` / `tile()` | Saved layouts as fractions of the workspace | Layouts are stored in the song's UI prefs (not the song), so they survive reloads without dirtying the song. |
| `<CableLayer>` | One SVG over the workspace | Reads `song.connections`; finds each end through a `PortRegistry` (a `Map<portId, HTMLElement>` filled by `<Port>` refs); redraws in one rAF when a window moves or resizes. Dims cables not touching `focusedId`. |
| `<Port id kind dir>` | The jack | `kind: 'audio' | 'mod' | 'note'` sets the nut shape; `dir` sets the plate; registers itself; dragging from it makes a new connection through a command envelope (`connect`). |
| `<Knob>`, `<Fader>`, `<StepButton>`, `<Meter>` | e1 controls | Meter reads the engine's meter ring and writes CSS variables (`--l`, `--p`) directly, outside React renders. |
| `<Playlist>`, `<PianoRoll>`, `<ChannelRack>`, `<Mixer>`, `<ProEq>` | Window bodies | Each reads the song and emits commands; none talks to another. |
| `<MasterHistory>` | The 3D view | `React.lazy` over a react-three-fiber canvas (one mesh of 64 × 48 vertices, normals recomputed at 10 Hz, `frameloop="demand"`); the flat `<canvas>` ridgeline is the fallback and the default under reduced motion or without WebGL. |
| `<Browser>`, `<Transport>`, `<StatusBar>` | Pinned frame | `StatusBar` shows the `data-hint` of whatever is under the pointer or focused, through one delegated listener. |
