---
name: Precision Instrument Studio
colors:
  surface: '#f5faff'
  surface-dim: '#d5dbe1'
  surface-bright: '#f5faff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eef4fa'
  surface-container: '#e9eff5'
  surface-container-high: '#e3e9ef'
  surface-container-highest: '#dde3e9'
  on-surface: '#161c21'
  on-surface-variant: '#5c4038'
  inverse-surface: '#2b3136'
  inverse-on-surface: '#ebf1f7'
  outline: '#907066'
  outline-variant: '#e5beb3'
  surface-tint: '#ae3100'
  primary: '#aa3000'
  on-primary: '#ffffff'
  primary-container: '#d53e00'
  on-primary-container: '#fffbff'
  inverse-primary: '#ffb59f'
  secondary: '#00677d'
  on-secondary: '#ffffff'
  secondary-container: '#08d5ff'
  on-secondary-container: '#00586b'
  tertiary: '#5e5c52'
  on-tertiary: '#ffffff'
  tertiary-container: '#77756a'
  on-tertiary-container: '#fffbff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#ffdbd0'
  primary-fixed-dim: '#ffb59f'
  on-primary-fixed: '#3a0a00'
  on-primary-fixed-variant: '#852400'
  secondary-fixed: '#b3ebff'
  secondary-fixed-dim: '#35d7ff'
  on-secondary-fixed: '#001f27'
  on-secondary-fixed-variant: '#004e5f'
  tertiary-fixed: '#e6e2d5'
  tertiary-fixed-dim: '#cac7b9'
  on-tertiary-fixed: '#1c1c14'
  on-tertiary-fixed-variant: '#48473d'
  background: '#f5faff'
  on-background: '#161c21'
  surface-variant: '#dde3e9'
typography:
  headline-xl:
    fontFamily: Space Grotesk
    fontSize: 40px
    fontWeight: '600'
    lineHeight: 48px
    letterSpacing: -0.03em
  headline-xl-mobile:
    fontFamily: Space Grotesk
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Space Grotesk
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Space Grotesk
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Space Grotesk
    fontSize: 20px
    fontWeight: '500'
    lineHeight: 26px
    letterSpacing: -0.01em
  title-sm:
    fontFamily: Hanken Grotesk
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.01em
  body-lg:
    fontFamily: Hanken Grotesk
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: 0.00em
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0.005em
  label-lg:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.06em
  label-md:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.08em
  label-sm:
    fontFamily: JetBrains Mono
    fontSize: 9px
    fontWeight: '500'
    lineHeight: 12px
    letterSpacing: 0.1em
  tape-marker:
    fontFamily: Space Grotesk
    fontSize: 12px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.02em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-desktop: 1.5rem
  margin: 1rem
  margin-desktop: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1.25rem
  space-xl: 2rem
---

## Brand & Style

This design system draws direct inspiration from high-end audio mastering consoles, mid-century functionalist industrial design (Dieter Rams, Braun), and Swedish synthesized instrumentation (Teenage Engineering, Solid State Logic). The aesthetic treats the interface as a physical, precision-milled aluminum chassis hosting modular instrument strips. 

The personality is exact, tactile, uncompromisingly utilitarian, and focused. The target audience comprises sound engineers, producers, technical power-users, and creative professionals who demand high information density, low latency, and deterministic controls. 

Visual pillars:
- **Materiality:** Satin bead-blasted and brushed silver aluminum panels, cold-rolled steel faceplates, machined hairline seams, and deep recessed sub-assemblies.
- **Physical Affordances:** Machined knurling, mechanical toggle switches, recessed OLED display cutouts with subtle inner bevels, and warm parchment scribble strips.
- **Instrument Display:** High-contrast pitch-black sub-panels punctuated by ultra-vivid signal LEDs in electric cyan and burnt studio orange.

## Colors

The palette establishes a balance between light-toned metallic surfaces and dark, light-emitting instrumentation cavities:

- **Chassis Metals (Light Neutral Core):**
  - Chassis Base: `#e8ecef` (Bead-blasted satin silver)
  - Module Panel Faceplate: `#d5dbe1` (Natural anodized aluminum)
  - Inset Groove & Recessed Track: `#bcc5ce` (Shadowed hairline structural borders)
  - Edge Highlight: `#ffffff` (Specular top-lit hairline bevels)
- **Engineered Insets (Dark High-Contrast):**
  - Display Well / Sub-panel: `#12171c` (Optical black acrylic)
  - Control Bay / Inset Module: `#1a232c` (Deep graphite anodized alloy)
  - Meter Graticule / Hairline Grid: `#2b3642`
- **Signal & Indicator Accents:**
  - Primary (`#ff5416`): Burnt studio orange for master bus limits, armed tracks, mute warnings, and rotary notch indicators.
  - Secondary (`#00d5ff`): Electric instrument cyan for phase metrics, digital locks, fine data readouts, and active signal pulses.
- **Scribble Strips & Notation:**
  - Scribble Strip (`#faf6e8`): Warm parchment masking tape applied directly to brushed plates.
  - Permanent Marker (`#0f1114`): Deep solvent black for user notations, channel IDs, and track labels.

## Typography

The typographic hierarchy reinforces hardware silk-screening and numerical readout conventions:

- **Hardware Architecture & Panel Titles:** `Space Grotesk` delivers geometric precision with mechanical character. Used for master strip titling, chassis sections, and key modular headers.
- **Operational Data & Reading Content:** `Hanken Grotesk` is selected for maximum legibility in continuous documentation, track parameters, parameter names, and configuration modals.
- **Telemetry, Metrics & Screen Silk-Screen:** `JetBrains Mono` handles all numerical feedback, decibel readouts, frequency counters, and hardware calibration specs. Set consistently in uppercase with open letter spacing (`0.06em` to `0.1em`).
- **Scribble Strips:** `tape-marker` utilizes high-contrast bold weights to reproduce dark industrial permanent marker hand-drawn atop masking tape fields.

## Layout & Spacing

Layout structures adhere strictly to audio console strip logic:

- **Desktop (1200px+):** Modular channel rack configuration. 12-column or 16-channel fluid strip alignment. Sections behave as physical rack-mount modules (1U, 2U, 4U vertical increments) separated by etched chassis seams.
- **Tablet (768px - 1199px):** 8-column layout. Channel strips group into dual-channel banks with horizontal swiping for supplementary module panels.
- **Mobile (< 768px):** Reflows into a single vertically scrolled mastering desk. Control knobs switch from 4-across matrices to paired dual-axis arrays.
- **Rhythm:** Spacing tokens reflect physical hardware clearances. Knobs and toggle arrays strictly honor `space-md` (12px) separation to simulate physical finger clearance, while module boundaries use `space-xl` (32px) and etched 1px dual-tone divider seams.

## Elevation & Depth

Depth is not achieved through floating drop shadows, but through physical micro-machining, CNC milling depths, and mechanical layers:

- **Level 0 (Main Chassis Base):** `#e8ecef` with fine horizontal linear brushed gradient (`linear-gradient(90deg, #e8ecef 0%, #edf1f4 50%, #e2e7ec 100%)`).
- **Level 1 (Extruded Module Faceplates):** Machined aluminum plates resting on the chassis. Defined by an outer 1px top highlight of `#ffffff` and a bottom 1px milled cast line of `#bcc5ce`.
- **Level -1 (Recessed Cavities & Insets):** Cutouts for dark OLED screens and mixer controls (`#1a232c` and `#12171c`). Rendered using an inner border shadow: `inset 0 1px 3px rgba(0, 0, 0, 0.45), inset 0 0 0 1px #0a0d11`.
- **Level -2 (Etched Hairlines & Seams):** Separator lines built using a dual 1px technique: a 1px border of `#bcc5ce` immediately paired with an adjacent 1px line of `#ffffff` to render an engraved metal v-groove.
- **Tactile Fasteners:** Structural layout corners feature 6-sided hex screw head graphics (4px radius with a crisp 1px recessed slot) to anchor the industrial console illusion.

## Shapes

The form language is disciplined, engineered, and low-radius:

- **Standard Elements (Corners):** 0.25rem (4px) roundedness (`roundedness: 1`). Sub-panels, button chips, and inset wells maintain crisp, machined corners that mirror CNC router tolerances.
- **Rotary Dials & Port Jacks:** Exact circular geometry (`50%` / full round) featuring outer concentric knurling micro-borders.
- **Scribble Strips:** Rectangular with raw, slightly asymmetric vertical ends (`1px` radius) representing cut masking tape edges.
- **Hairline Division Lines:** Straight, squared termination lines without rounded caps.

## Components

### Buttons & Switches
- **Machined Aluminum Push-Buttons:** Square or soft-radius rectangular buttons styled in `#d5dbe1` with a hairline bevel (`1px solid #ffffff` top, `1px solid #9aa5b1` bottom). Depressed/Active state snaps into a recessed inset well with an inner shadow and triggers an integrated 2px dot LED in `#ff5416` or `#00d5ff`.
- **Rocker/Toggle Switches:** Heavy two-state mechanical switches sitting in dark recessed ovals with tactile center divider lines.

### Knobs & Encoders
- **Knurled Rotary Dials:** Silver-faced concentric dials textured with a fine radial gradient and an outer micro-ridged perimeter. A precision radial tick indicator marks the position in `#ff5416` (Burnt Orange).
- **Infinite Digital Encoders:** Dark graphite bodies with a ring of 16 miniature discrete segment LEDs in `#00d5ff` (Electric Cyan) indicating values around the circumference.

### Chips & Badges
- **Status Indicators:** Micro-footprint pills set in `label-sm` monospace. Backgrounds mimic dark anodized slots (`#12171c`) containing glowing text and a miniature 3px illuminated LED beacon.

### Inset Displays & Value Readouts (OLED Cutouts)
- Framed inside a 2px recessed dark acrylic bezel (`#12171c`). Text appears in `JetBrains Mono` glowing in `#00d5ff` or pure `#ffffff` against the pitch-black backdrop, complete with subtle sub-pixel grid lines.

### Lists & Modular Channel Strips
- Configured as vertical tracks separated by engraved dual-tone hairline grooves. Alternate rows or channels carry subtle textural shifts (matte vs. brushed surface treatments) rather than alternating striped colors.

### Scribble Strip Notations
- Positioned directly above or below channel faders. Styled in parchment ivory (`#faf6e8`) with subtle paper fiber texture, housing irregular high-contrast uppercase lettering (`tape-marker`) simulating a marker pen.

### Checkboxes & Radios
- **Checkboxes:** Square industrial status lights. Unchecked is an unlit bezel cutout (`#1a232c`); checked illuminates an intense square cyan/orange LED emitter with a tight soft halo.
- **Radio Buttons:** Recessed circular detents with a central metallic core that illuminates upon selection.

### Sliders & Faders
- Brushed metallic rectangular fader caps with deeply grooved finger indentations riding on a 2px recessed vertical travel slot (`#0d1115`). Calibration graticules are silk-screened alongside the slot in 10dB increments.