---
name: Tactile Console Modular Studio
colors:
  surface: '#07151e'
  surface-dim: '#07151e'
  surface-bright: '#2e3b45'
  surface-container-lowest: '#031018'
  surface-container-low: '#101d26'
  surface-container: '#14212a'
  surface-container-high: '#1f2b35'
  surface-container-highest: '#293640'
  on-surface: '#d6e4f1'
  on-surface-variant: '#d4c4af'
  inverse-surface: '#d6e4f1'
  inverse-on-surface: '#25323c'
  outline: '#9d8f7b'
  outline-variant: '#504535'
  surface-tint: '#fbbb45'
  primary: '#ffd38d'
  on-primary: '#422c00'
  primary-container: '#f2b33d'
  on-primary-container: '#674700'
  inverse-primary: '#7e5700'
  secondary: '#ffb4a6'
  on-secondary: '#650900'
  secondary-container: '#a01501'
  on-secondary-container: '#ffae9f'
  tertiary: '#c5dbff'
  on-tertiary: '#00315d'
  tertiary-container: '#94c0ff'
  on-tertiary-container: '#034e8d'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#ffdeac'
  primary-fixed-dim: '#fbbb45'
  on-primary-fixed: '#281900'
  on-primary-fixed-variant: '#5f4100'
  secondary-fixed: '#ffdad3'
  secondary-fixed-dim: '#ffb4a6'
  on-secondary-fixed: '#3f0300'
  on-secondary-fixed-variant: '#8f1100'
  tertiary-fixed: '#d4e3ff'
  tertiary-fixed-dim: '#a4c9ff'
  on-tertiary-fixed: '#001c39'
  on-tertiary-fixed-variant: '#004883'
  background: '#07151e'
  on-background: '#d6e4f1'
  surface-variant: '#293640'
typography:
  headline-lg:
    fontFamily: Archivo Narrow
    fontSize: 30px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Archivo Narrow
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Archivo Narrow
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: 0em
  body-lg:
    fontFamily: Archivo Narrow
    fontSize: 15px
    fontWeight: '500'
    lineHeight: 20px
    letterSpacing: 0em
  body-md:
    fontFamily: Archivo Narrow
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0.01em
  body-sm:
    fontFamily: Archivo Narrow
    fontSize: 11px
    fontWeight: '400'
    lineHeight: 15px
    letterSpacing: 0.02em
  label-lg:
    fontFamily: Space Mono
    fontSize: 12px
    fontWeight: '700'
    lineHeight: 16px
    letterSpacing: 0.04em
  label-md:
    fontFamily: Space Mono
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.06em
  label-sm:
    fontFamily: Space Mono
    fontSize: 9px
    fontWeight: '700'
    lineHeight: 12px
    letterSpacing: 0.08em
  scribble-tape:
    fontFamily: Permanent Marker, cursive
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0.02em
spacing:
  gutter: 0.5rem
  gutter-tablet: 0.75rem
  gutter-desktop: 1rem
  margin: 0.75rem
  margin-tablet: 1rem
  margin-desktop: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.375rem
  space-md: 0.5rem
  space-lg: 0.75rem
  space-xl: 1rem
---

## Brand & Style

This design system models high-end industrial recording consoles, analog modular synthesizers, and studio rack gear. The interface prioritizes tactile feedback, rapid muscle memory, and high-density legibility under studio lighting conditions. The aesthetic rejects decorative glassmorphism, flat minimalism, and neon glow in favor of physical chassis construction: milled aluminum panels, beveled faceplates, recessed channel wells, mechanical toggle switches, and masking-tape scribble strips.

The user experience evokes the focus, directness, and mechanical authority of iconic pro-audio workstations (Neve, SSL, Eurorack). Every control responds with distinct optical depth—rotary pots, stepped attenuators, and backlit momentary switches behave like hardware surfaces under directional overhead studio illumination.

## Colors

The palette is derived from precision-machined studio consoles, anodized components, and physical studio adhesives.

### Chassis & Mechanical Foundations
- **Console Panel (Neutral Base):** `#33404a` — Standard rack chassis and panel body.
- **Recesses & Wells:** `#2a353d` — Deep-routed bays, slot inserts, and cable jack sockets.
- **Faceplates (Elevated Modules):** `#3d4b56` — Raised modular faceplates and channel strips.
- **Structural Seams:** `#232c33` — 1px inset panel divisions, module separations, and milled grooves.
- **Brushed Aluminum:** `#c5cbcf` — Potentiometer caps, fader thumbs, and metal hardware.
- **Aluminum Dim:** `#8e979d` — Inactive metal hardware, chassis screws, and passive indicators.

### Signals, Telemetry & Status
- **Amber Signal / Playhead / Primary VU:** `#f2b33d` — Active audio routing, timeline playheads, and signal level monitoring.
- **Tally Red (Secondary Alert):** `#e0452b` — Armed tracks, recording state, clipping, and compute budget indicators.
- **Modulation Green:** `#5ba67a` — LFO/envelope modulation signals, gate pulses, and secondary telemetry.
- **Notes / Events Blue (Tertiary):** `#4a7fc1` — MIDI triggers, sequence data, and clock pulses.

### Scribble Strip Subsystem
- **Masking Tape Ground:** `#e6d6a2` — Matte paper base for editable channel and module labels.
- **Tape Inset / Crease Shadow:** `#b9a978` — Perimeter tape bevel, ragged cut edge, and surface contact shadow.
- **Marker Ink:** `#1f2a33` — Industrial felt-tip permanent marker pigment.

### Channel Identification Caps
- **Cap Red:** `#d9483b`
- **Cap Yellow:** `#e8c547`
- **Cap Blue:** `#4a7fc1`
- **Cap White:** `#eef0f1`
- **Cap Green:** `#5ba67a`

### Typography & Readout
- **High-Readout Text:** `#e9ecee` — Parameters, units, frequency scales, and active values.
- **Dim Legend Text:** `#a9b4bc` — Panel silk-screen prints, static chassis demarcations, and port designations.

## Typography

Typography functions as industrial silkscreen print and physical laboratory marking.

- **Primary Matrix (`Archivo Narrow`):** Condensed structural proportion allows maximum horizontal data packing across 16-step sequencers, rotary scales, decibel gradients, and rack module widths. Titles and numerical readouts use bold weights to counter dark surface contrast.
- **Machine & Port Labels (`Space Mono`):** Used for fixed I/O designations (CV, GATE, V/OCT, L-OUT, SYNC), parameter values (dB, ms, Hz, semitones), and hardware serial IDs. Rendered in all-caps with generous letter spacing to resemble stamped or pad-printed metal plates.
- **Scribble Strips (`Permanent Marker`):** Dedicated exclusively to masking-tape user annotations, channel track names, and patch recall reminders. Never used for system UI, controls, or numerical readings.

## Layout & Spacing

The layout is built on Eurorack/19-inch rack standards transposed to touchscreens: modular vertical channel strips grouped inside a rigid chassis grid.

- **Mobile Viewport:** Horizontal ribbon rack scrolling across HP (Horizontal Pitch) blocks. Channels default to 72px width strips. Vertical fader runs occupy central vertical bands, with rotary pots and patch points pinned to upper and lower banks.
- **Tablet / Desktop:** Multi-tier Eurorack cases with top patch bay, middle control strip, and lower sequence engine.
- **Touch Ergonomics:** Regardless of visual density, every interactive control point (knob, toggle switch, 3.5mm jack tap target, fader knob) maintains an invisible hit target of at least 44x44px. Mechanical layout lines maintain 1px to 2px structural clearance (`#232c33`), mimicking bolted faceplates.

## Elevation & Depth

Visual hierarchy uses mechanical physical beveling, milled cuts, and directional lighting rather than drop shadows. Studio light arrives from standard top-dead-center (90° / 270° offset).

- **Level -2 (Sub-Chassis Jack Wells):** Inset 3.5mm patch points and recessed ports. Inner shadow `inset 0 2px 4px rgba(0, 0, 0, 0.7)`, background `#2a353d`, bottom edge highlight `1px solid rgba(255, 255, 255, 0.08)`.
- **Level -1 (Recessed Fader Slots & Grooves):** Linear tracks for slider stems. `inset 0 1px 3px rgba(0,0,0,0.85)`, bordered by `#232c33`.
- **Level 0 (Main Console Chassis):** `#33404a` flat panel plane with subtle horizontal brushed-aluminum micro-grain texture.
- **Level 1 (Raised Modular Faceplates):** `#3d4b56`. Top border highlight `1px solid rgba(255, 255, 255, 0.15)`, bottom border shadow `1px solid #1a2126`, external directional cast shadow `0 3px 6px rgba(0, 0, 0, 0.45)`.
- **Level 2 (Hardware Controls - Knobs, Fader Caps, Switches):** Anodized aluminum controls (`#c5cbcf` to `#8e979d`). Hard outer bevel with top edge reflection `rgba(255,255,255,0.4)` and bottom grounding shadow `0 4px 6px rgba(0,0,0,0.6)`.
- **Level 3 (Virtual Patch Cables):** Hanging Bezier curves elevated over controls, casting a long, soft drop shadow (`rgba(0, 0, 0, 0.65)`, blur 8px, y-offset 10px) to indicate physical suspension above the console plane.

## Shapes

The design system uses industrial zero-radius geometric styling for all structural faceplates, sub-panels, strip demarcations, and fader channels (`roundedness: 0`). Sharp corners emphasize sheet metal fabrication, rack ears, and CNC-machined aluminum cuts.

Specific exceptions:
- **Rotary Potentiometers & 3.5mm Jacks:** True circular components (`rounded-full` / 50%) centered in square structural hit boxes.
- **Masking Tape Ends:** Irregular ripped micro-cuts (1px stepped zigzag) on left and right edges, with perfectly flat top and bottom straight cuts.
- **Toggle Switches & LED Lenses:** 2px rounded corners on mechanical lever tips; circular or 1x4px rectangular indicators for LED signal lights.

## Components

### Potentiometers (Rotary Knobs)
- **Geometry:** 40px outer visual circle with minimum 44px active touch boundary.
- **Body:** Concentric radial gradient running from `#c5cbcf` to `#8e979d` simulating horizontal lathe-turned brushed aluminum.
- **Indicator:** Inset marker notch filled with high-contrast indicator color (Amber `#f2b33d` for audio volume/gain, Blue `#4a7fc1` for pitch/frequency, Green `#5ba67a` for resonance/modulation).
- **Pointer Collar:** Circular scale ring with 11 tick marks silk-screened in `#a9b4bc`.

### Scribble Strip
- **Substrate:** Masking tape pale ochre `#e6d6a2`, bounded by a soft `#b9a978` top and bottom edge shadow to indicate tape thickness.
- **Typography:** Rendered strictly with `Permanent Marker` in ink `#1f2a33`.
- **Interaction:** Single tap opens an inline hardware-style alphanumeric label input. When empty, faint marker-style default text displays the channel index (e.g., `CH 01`, `OSC A`).

### Patch Bay & Jack Sockets
- **Socket Frame:** Recessed hexagonal or circular threaded nut in `#8e979d`, with deep hole well `#2a353d`.
- **Color Coding:** Outer silkscreen ring marks the signal type:
  - Amber `#f2b33d`: Audio In / Out
  - Blue `#4a7fc1`: 1V/Oct CV, Gate, Trigger
  - Green `#5ba67a`: LFO, Envelope, Modulation inputs
- **Cable Plug:** Knurled barrel inserted into the jack with colored strain relief matching the cable core. Patch cable draws as an anti-aliased 3px Bezier spline casting a realistic offset shadow down and right.

### Faders (Linear Potentiometers)
- **Slot:** 6px wide vertical groove cut into `#2a353d` with dark inner inset shadow.
- **Cap:** 28px wide by 18px tall rectangular aluminum thumb block (`#c5cbcf`) with an inset colored center stripe matching the channel assignment cap (Red, Yellow, Blue, White, or Green). Three horizontal milled traction ridges across the face.
- **dB Scale:** Silkscreened numerical markings to the right (`+6`, `0`, `-6`, `-12`, `-24`, `-oo`) in `Space Mono` 9px `#a9b4bc`.

### Push Buttons & Rocker Switches
- **Momentary Mute / Solo / Arm:** Square 32px buttons with 44px hit bounds.
  - Inactive: `#2a353d` surface with raised 1px rim.
  - Active (Solo): Amber `#f2b33d` backlight glow from beneath the cap; text flips to `#1f2a33`.
  - Active (Arm / Rec): Tally Red `#e0452b` with high-luminance backlit interior.
  - Inactive (Mute): `#3d4b56` chassis with Dim `#a9b4bc` label; active shows illuminated indicator dot.

### VU & Peak Level Meters
- **Array:** Segmented vertical ladder of discrete 2px x 6px bars separated by 1px `#232c33` gaps.
- **Color Tiers:** -oo to -6 dB in Green `#5ba67a`; -6 to -1 dB in Amber `#f2b33d`; 0 dB and Clip in Tally Red `#e0452b`. Unlit segments remain visible as dark, unpowered phosphor cells (`rgba(255,255,255,0.04)`).