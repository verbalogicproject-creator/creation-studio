# Design prompt: Creation Studio "Synth" tab (design system + key screens)

For Google Stitch or Claude (design artifacts). Paste **Part A** first as the master brief, then ask for the screens in **Part B** one or two at a time (the tools do better with focused requests). **Part C** is what to hand back so the design can be built in code.

---

## Part A: master brief (paste this first)

Design a **mobile-first music production workspace** called the **Synth tab**, inside an existing app called **Creation Studio**. It is a modular synthesizer plus a DAW (digital audio workstation) for making electronic music, especially **psytrance** (rolling basslines, punchy kicks) and cinematic textures. AI music generation (Google Lyria and later other engines) sits beside local synthesis. The user is a musician who knows FL Studio well. The workflow should feel familiar to FL users (channel rack, playlist of reusable pattern blocks, piano roll, mixer, automation clips), but the **visual identity must be our own. It must not be a copy of FL Studio, Ableton or any other product.**

**Platforms, in order of priority:**
1. **Android phone in Chrome**, 412 px wide portrait, plus **landscape** for the playlist, piano roll and mixer.
2. **Desktop** 1440 px (the same app on a PC).
3. Later, a plugin window (VST, about 900×600).

Design phone-first, and show how each screen expands on desktop.

**The existing visual language (keep it): "the console and the scribble strip".** Panels are a mixing console's slate-grey steel. Labels are masking tape written on in marker pen. Amber means signal, level and playhead. **Tally red means recording or spending money.** Fader caps carry channel colour. Use these tokens as the base; you may extend them, but don't replace them.

| Token | Value | Use |
|---|---|---|
| slate | #33404a | console panel (page background) |
| slate-deep | #2a353d | recesses, wells, channel gutters |
| slate-lift | #3d4b56 | raised faceplates |
| seam | #232c33 | panel seams, dividers |
| alu | #c5cbcf | brushed aluminium: knobs, buttons |
| alu-dim | #8e979d | secondary controls |
| tape | #e6d6a2 | masking tape: scribble-strip labels only |
| tape-shadow | #b9a978 | tape edge |
| ink | #1f2a33 | marker on tape |
| amber | #f2b33d | signal, meters, playhead, focus ring |
| tally | #e0452b | recording, costs money, destructive |
| text / text-dim | #e9ecee / #a9b4bc | body text |
| cap colours | red #d9483b, yellow #e8c547, blue #4a7fc1, white #eef0f1, green #5ba67a | channel identity (fader caps, pattern blocks, cables) |

- **Fonts:** Archivo Variable (UI; condensed widths for dense labels, tabular numbers) and Permanent Marker (only on tape labels).
- **Texture:** a very subtle horizontal brushed grain on panels.
- **Dark only.**
- **Hard rules:** touch targets of at least 44×44 px; no information by colour alone (add an icon or text); body text at least 4.5:1 contrast; respect reduced motion; the page must never need horizontal scrolling except inside the timeline and piano-roll canvases, which pan.

**Structure of the Synth tab:**
- A **transport bar** is always visible: play/stop, record, loop toggle, position (bars:beats), tempo (BPM), a small **CPU meter**, an **"audio lost" indicator** (amber, it appears only when playback dropped out), and a **Panic** button (stops all sound).
- **Views:** Rack | Playlist | Mixer | Piano Roll | Patch | Mod, plus a **Sing** button that opens "Sing an idea".
- **Modules** are self-contained, like VST instruments and effects. Every module has a faceplate with its name on a tape label, its knobs, and its inputs and outputs. Cable types have fixed colours everywhere:
  - **audio:** amber;
  - **notes/events:** blue;
  - **modulation:** green.

**Controls to design as a component library** (each with default, hover/focus, pressed, disabled, modulated and automated states):
1. **Knob**: vertical drag; a second finger switches to fine mode. Shows the value on a tape label. Has a **modulation ring** (the green arc shows the modulation range) and an **automation dot** when automated. Tapping opens a number-entry field with −/+ steppers, because every drag must have a tap alternative.
2. **Fader** with a coloured cap and a **stereo meter** beside it (amber, peak hold, clip in tally red).
3. **Toggle and segmented buttons**, like aluminium console switches.
4. **Envelope curve editor** (AHDSR): draggable handles with a curve shape per stage.
5. **EQ curve** (4–6 bands): draggable band dots and a spectrum behind the curve.
6. **XY pad**.
7. **Step-grid cell** (16 steps; accent and velocity).
8. **Pattern block** for the playlist, in three kinds:
   - **MIDI**: shows a mini note preview;
   - **audio**: shows a waveform;
   - **automation**: shows the drawn curve.

   Each has a channel-colour stripe, a name and resize handles.
9. **Automation lane/clip**: points, lines, curve-tension handles, and a pencil mode.
10. **Patch-canvas node** with ports, and **cables** with the three colours. Tap port A, then port B, to connect (dragging is optional).
11. **Macro knob**: one knob driving several parameters. Show its targets as small chips with a min–max range.
12. **Take card** (for Sing an idea and AI generations): play Voice / play Instrument, confidence notes, "Use this take".
13. **Cost/consent chip:** any action that costs money shows its price in a tally-red outlined chip and needs a clear tap ("Generate · $0.08"). Any action that would send the user's own voice or family audio to the cloud shows a consent sheet first.
14. **Toasts and states:** empty states, loading (rendering…), error with a plain-language fix, "unsaved / saved r12" revision badge.

**Tone:** a professional instrument, calm and tactile, not a toy. It should be dense but readable on a phone. Don't use glassmorphism, neon or gradients-as-decoration: the character comes from the console metaphor, real controls and honest meters.

---

## Part B: screens (ask for these one or two at a time)

1. **Design system sheet:** all tokens (colour, type scale, spacing 4/8/12/16/24/32, radii, elevation as physical panel depth), and the component library from Part A with every state.
2. **Rack (portrait):**
   - channels as rows, each with a coloured cap, name tape, mute/solo, volume mini-fader, instrument name, and a 16-step preview;
   - an "add module" sheet listing Instruments (Kick, Psy Bass, Poly Synth, Sampler, Audio Player), Effects (Reverb, Delay, Drive, EQ, Compressor, Limiter, Ducker) and Note tools (Arpeggiator, Step Sequencer, Psy Bass Pattern).
3. **Instrument panel: Psy Bass** (portrait): oscillator wave morph, filter (cutoff, resonance, envelope amount; a filter-type selector "Moog / TPT"), the AHDSR envelope editor, glide, drive, output. Also show **Kick** (tune, pitch amount, pitch decay, decay, click, drive) with a small waveform preview.
4. **Playlist (landscape):**
   - lanes of pattern blocks (MIDI, audio, automation) on a bar grid;
   - section markers across the top (Intro, Build, Drop, Break) that can be locked;
   - the playhead in amber and a loop region;
   - pattern picker drawer; "make unique" on a block;
   - pinch to zoom; a minimap strip.
5. **Piano roll (landscape):**
   - notes on a grid with a velocity lane;
   - tool row: draw, select, slice, glue, quantise with a **strength** slider, scale-snap toggle, "−12 / +12";
   - ghost notes from other channels;
   - uncertain notes (from singing) marked with an icon and a dashed outline.
6. **Mixer (landscape, and a portrait "one strip at a time" mode):**
   - strips with inserts (up to 8 slots), sends (knobs to return buses), pan, fader and meter, plus group buses and master;
   - a sidechain/duck indicator ("ducked by Kick −3 dB").
7. **Automation clip editor:** the clip open over the playlist. Show:
   - "Create automation clip" from a knob's menu;
   - point editing, curve tension, freehand pencil;
   - the target parameter name on a tape label.
8. **Sing an idea (portrait flow, 4 frames):**
   1. Ready: headphones hint, click on/off, "Fit to song / Sing freely", big Record.
   2. Recording: count-in pulse, input level, a live melody trace forming note blocks.
   3. Review: take cards, the transcribed notes on a mini piano roll with uncertain notes flagged, Timing "Natural ↔ Tight" slider.
   4. "Use as": Lead / Bass (−12, −24) / Chords underneath / Arp source, then "Add to song".

   Show that the voice stays on the device ("Your voice stays on this phone").
9. **Patch view:** the node canvas with modules, the three cable colours and a macro node driving three targets; a "tap two ports to connect" hint; a pinch-zoom guard.
10. **Export sheet:**
    - WAV (16/24/32-bit float, 44.1/48 kHz), MP3 (CBR 128–320 / VBR quality), MIDI, Project (.zip);
    - a loudness target option ("Unnormalised master" as the default);
    - a **release report** card (LUFS, true peak, clipping, low-end mono check) with pass/warn chips.
11. **Desktop 1440 px:** Playlist + Mixer + a docked Instrument panel on one screen, to show how the phone views combine.
12. **Plugin window (about 900×600):** the Psy Bass as a standalone VST-style instrument using the same components.

---

## Part C: what to hand back (so it can be built)

- **Tokens** as a table or JSON (colours, type scale, spacing, radii, shadows).
- **Component specs**: sizes, paddings, states, and the touch/keyboard alternatives.
- **Screens as images**, plus exported HTML/CSS if the tool offers it. We rebuild everything in React with our own CSS variables, so structure matters more than code.
- **Notes on anything new** you added to the token set, and why.

Save everything in one folder (for example `Download/creation-studio-design/`) and tell Claude where it is. The implementation happens in milestone **M4 (Synth tab)**, with a design pass first.
