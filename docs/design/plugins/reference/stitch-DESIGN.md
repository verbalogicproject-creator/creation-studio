---
name: Brushed Bronze Heritage
colors:
  surface: '#121316'
  surface-dim: '#121316'
  surface-bright: '#38393c'
  surface-container-lowest: '#0d0e11'
  surface-container-low: '#1b1b1f'
  surface-container: '#1f1f23'
  surface-container-high: '#292a2d'
  surface-container-highest: '#343538'
  on-surface: '#e3e2e6'
  on-surface-variant: '#d2c4b5'
  inverse-surface: '#e3e2e6'
  inverse-on-surface: '#2f3034'
  outline: '#9b8f81'
  outline-variant: '#4e453a'
  surface-tint: '#eac084'
  primary: '#eac084'
  on-primary: '#442b00'
  primary-container: '#c29b63'
  on-primary-container: '#4d3304'
  inverse-primary: '#785927'
  secondary: '#ffb870'
  on-secondary: '#4a2800'
  secondary-container: '#d07d11'
  on-secondary-container: '#402200'
  tertiary: '#e4c197'
  on-tertiary: '#422c0e'
  tertiary-container: '#bd9c75'
  on-tertiary-container: '#4a3415'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#ffddb1'
  primary-fixed-dim: '#eac084'
  on-primary-fixed: '#291800'
  on-primary-fixed-variant: '#5e4112'
  secondary-fixed: '#ffdcbe'
  secondary-fixed-dim: '#ffb870'
  on-secondary-fixed: '#2d1600'
  on-secondary-fixed-variant: '#693c00'
  tertiary-fixed: '#ffddb6'
  tertiary-fixed-dim: '#e4c197'
  on-tertiary-fixed: '#2a1800'
  on-tertiary-fixed-variant: '#5b4222'
  background: '#121316'
  on-background: '#e3e2e6'
  surface-variant: '#343538'
typography:
  headline-xl:
    fontFamily: Archivo Narrow
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: 0.08em
  headline-lg:
    fontFamily: Archivo Narrow
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: 0.06em
  headline-md:
    fontFamily: Archivo Narrow
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: 0.05em
  headline-sm:
    fontFamily: Archivo Narrow
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: 0.05em
  body-lg:
    fontFamily: Chivo
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-md:
    fontFamily: Chivo
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  body-sm:
    fontFamily: Chivo
    fontSize: 11px
    fontWeight: '400'
    lineHeight: 14px
  label-lg:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: -0.02em
  label-md:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: JetBrains Mono
    fontSize: 9px
    fontWeight: '400'
    lineHeight: 12px
    letterSpacing: 0.04em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 0.75rem
  gutter-sm: 0.5rem
  margin: 1rem
  margin-sm: 0.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1.25rem
  space-xl: 2rem
---

## Brand & Style

This design system translates the physical authority of bespoke hand-wired master-bus hardware into a high-performance audio software interface. It bridges the tactile heritage of boutique consoles—defined by heavy anodized faceplates, precision-knurled dials, and calibrated mechanical action—with the sub-millisecond accuracy required by elite mastering engineers and audio purists.

The visual aesthetic is anchored in **Tactile Precision Realism**:
- Textures evoke physical weight: hairline-brushed antique bronze sub-panels set inside milled graphite chassis.
- Light interacts mechanically: directional top-down rack illumination creates crisp metallic specular reflections, recessed chassis bevels, and micro-shadowing around stepped hardware controls.
- Information layout prioritizes absolute surgical utility, eliminating digital gimmickry or hyper-saturated flat trends in favor of debossed physical dial legends, warm incandescent backlighting, and calibrated technical scales.

## Colors

The palette reproduces the materials and illumination of analog studio electronics:

- **Chassis & Enclosure (Neutrals)**: Built from deep gunmetal graphite (`#121316` chassis base, `#18191E` surface bay, and `#22242B` panel borders). These dark surfaces absorb visual noise, providing contrast for interactive controls.
- **Metalwork (Primary & Tertiary Bronze)**: Milled bronze and brass tones scale from deep oxidized recesses (`#3D3226`), to structural anodized fascia plates (`#5A4733`), mid-tone brushed faceplates (`#8C6F4B`), and highlighted knurled edges (`#C29B63`).
- **Scale Legends & Dial Accents**: Warm champagne gold and aged parchment (`#E8D5B5`, `#F4E8D1`) form silkscreened dial markings, dB numerical values, and hardware labels. These avoid pure sterile white in favor of vintage instrumentation clarity.
- **Signal Lighting & Metering (Secondary Amber)**: Calibrated phosphor backlights and signal status indicators utilize a warm optical spectrum: idling phosphor (`#D97724`), active signal amber (`#E58E26`), and peak saturation glow (`#FFB049`). Soft copper warnings (`#A85832`) indicate overload, avoiding contemporary neon red/magenta values.

## Typography

The typographic hierarchy separates hardware enclosure labeling from live parametric readouts:

- **Rack Brand & Model Header (`Archivo Narrow`)**: High-density condensed grotesque lettering set in upper-case for unit designations, channel headers, and engraved metal panel demarcations. Kerning is open to replicate physical stamped chassis tags.
- **Operational Copy & Parameter Descriptions (`Chivo`)**: Neutral, sharp geometry used for contextual tooltips, preset management, system settings, and menu routing.
- **Surgical Telemetry & Numeric Legends (`JetBrains Mono`)**: Strict monospaced tabular numerals for audio telemetry—frequencies (`Hz`, `kHz`), dynamic ranges (`dBFS`, `dBu`), bandwidth parameters (`Q`), and attack/release timings (`ms`). Prevents layout jitter during high-speed parameter sweeps.
- **Debossed Legend Effect**: Hardware silkscreens employ a soft CSS `text-shadow: 0 1px 0 rgba(255, 255, 255, 0.08), 0 -1px 0 rgba(0, 0, 0, 0.7)` to achieve physical stamping depth against metal plates.

## Layout & Spacing

This design system uses a strict rack-unit (1U/2U/3U) inspired modular grid system calibrated for VST, AU, and AAX interface standards:

- **Rack Bay Architecture**: The workspace is segmented into vertical module bays (e.g., Input/Drive, Filter Strip, EQ Nodes, Output Bus) anchored by a 12-column sub-grid with tight 12px (`0.75rem`) gutters.
- **Chassis Margins**: Outer enclosures maintain a constant 16px (`1rem`) edge padding, reserving corners for decorative structural hex-screw head accents.
- **Control Cluster Density**: Spacing around rotary potentiometers, toggles, and switches preserves finger/cursor turning radius while maintaining compact rack density. Component hit-boxes extend beyond their visual geometry by at least 6px to prevent click slips during live parameter automation.
- **Reflow & Window Scaling**: In compact or single-column channel strip views, primary signal modules stack vertically with `gutter-sm` spacing; high-resolution frequency displays maintain a fixed 16:9 aspect ratio at the top bay.

## Elevation & Depth

Visual hierarchy is constructed through machined physical layers rather than ambient software shadows:

- **Level -1 (Recessed Well & Meter Cavities)**: Inset display cutouts, VU needle housing, and slider tracks sit below the chassis faceplate. Rendered with dark inner drop shadows: `inset 0 3px 6px rgba(0, 0, 0, 0.8), inset 0 1px 2px rgba(0, 0, 0, 0.95)` with a 1px top shadow highlight representing the cut metal edge.
- **Level 0 (Main Faceplate)**: Directional hairline metal surfaces (`#18191E` to `#3D3226`) with a subtle 90-degree gradient mimicking overhead strip lighting.
- **Level 1 (Sub-Panel Inserts & Push Switches)**: Raised bronze module plates and flush-mount switches featuring a crisp 1px upper rim highlight (`rgba(255, 255, 255, 0.12)`) and a tight bottom drop shadow (`0 2px 4px rgba(0, 0, 0, 0.6)`).
- **Level 2 (Machined Rotary Knobs & Cast Levers)**: Cylindrical aluminum-bronze dials elevated using dual-angle concentric drop shadows (`0 4px 8px rgba(0, 0, 0, 0.7), 0 1px 2px rgba(0, 0, 0, 0.5)`), topped with radial brushed specular maps and diamond-textured knurling tracks.
- **Level 3 (Floating HUD Displays & Flyout Menus)**: Precision contextual overlays and preset drawers, rendered with high-density graphite surfaces edged in 1px antique bronze wireframes (`#5A4733`) and deep room occlusion (`0 12px 24px rgba(0, 0, 0, 0.85)`).

## Shapes

The interface balances sharp industrial sheet metal with micro-machined radiuses:

- **Enclosures & Sub-Racks**: Base panels, meter cutouts, and interactive panels utilize `0.25rem` (4px) corner radiuses, reflecting the tolerances of CNC-milled aluminum and steel chassis plates.
- **Toggles & Switches**: Rectangular button caps and rocker switches carry a tight `0.125rem` (2px) micro-chamfer to maintain structural tactility.
- **Pure Radial Profiles**: Knobs, dial caps, chassis mounting screws, and jewel indicator lamps are strictly 1:1 circular elements.
- **Panel Bezels**: Perimeter borders employ a dual-stroke technique: a 1px exterior shadow stroke paired with an internal 1px highlight stroke to simulate machined beveled metal.

## Components

### Machined Rotary Knobs
- **Construction**: Concentric metal discs featuring a dark bronze base, brushed radial face, and cross-hatched knurled perimeter grip.
- **Indicator**: Crisp, high-contrast champagne pointer line etched into the metal surface, extending to an outer radial arc of debossed tick marks.
- **States**: Hover subtly enhances the dial's specular lighting edge; drag engagement activates an amber phosphor halo (`#E58E26`) around the active tick range; numerical readouts overlay dynamically in JetBrains Mono.

### Analog / Hybrid VU Meters
- **Display Frame**: Beveled, recessed meter chassis with a warm incandescent amber backlight gradient (`#3D2612` to `#1A1208`).
- **Needle Movement**: Ultra-responsive ballistic physics simulating a true dBu/VU needle, finished in matte black with a burnt-copper counterweight.
- **Hybrid Overlay**: A precision digital peak-hold LED bar sits unobtrusively along the bottom track of the meter face for inter-sample peak monitoring.

### Stepped Switches & Toggle Levers
- **Levers**: Vertical metal bat handles with simulated physical throw. Up/down action renders with physical travel shadows and an audible metallic mechanical click.
- **Stepped Selectors**: Heavy rotary switches with discrete detention positions, accompanied by stamped numerical increments around the perimeter.

### Hardware Bypass & Push Buttons
- **Momentary & Latching Buttons**: Recessed square push switches. When engaged, buttons sink 1.5px into the panel faceplate, revealing a backlit warm amber filament border or integrated jewel lamp.

### Preset Browser Strip
- **Integration**: Milled into the top 1U header plate. Features a flush inset graphite surface housing the current preset title in `Chivo`, with left/right stepped bronze arrow selectors and an A/B state compare toggle.
- **Drawer**: Flyout library panel with categorised filtering (Mastering, Bus, Drums, Vocal) styled like archival brass-tabbed technical index cards.

### Interactive Response Display (EQ/Dynamics)
- **Grid Realism**: CRT/phosphor-inspired dark glass display embedded into a bronze bezel frame. Frequency response curves are traced in an illuminated amber stroke (`#FFB049`) with variable glow intensity relative to signal gain.
- **Node Handles**: Circular bronze target rings with center pinpoint indicators; dragging adjusts gain and frequency smoothly, with mouse-wheel adjustments governing the Q bandwidth with zero visual lag.