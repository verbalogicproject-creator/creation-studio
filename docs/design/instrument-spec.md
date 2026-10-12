# Instrument faces: design spec (IF, chosen 2026-10-12)

**The decision.**
- **The design:** the coordinator designed the faces (the frontend-design skill), at the user's word instead of a bake-off. The user approved all three: "both bass and acid look awsome", "FM awsome as well".
- **The mockups are the reference:** `docs/design/instruments/claude/` (`psybass.html`, `acid.html`, `fm.html`, plus their shared `family.css` and `family.js`).
- **The family stays `plugin-spec.md`'s:** glass and bezel, the smoked instrument tint `#4E4A5E`, Barlow, amber for set values, patina for modulation only.
- **Where this spec and the mockups differ, the spec wins.**

## The principle

Spend the boldness in one place: **each instrument's glass shows what makes its sound, in time, and you edit it right there.** The deck stays quiet: plates with seams, no section titles, the family kit. Every face has a key strip at its foot for auditioning (`bridge.audition`).

## The faces

| Face | The glass | The deck | Height |
|---|---|---|---|
| **Psy Bass, "the beat"** | **One beat of four sixteenths:** the kick's ghost in the first (labelled "Kick (ducks the bass)"); the amp envelope in amber in the second, with handles for attack, hold, decay and sustain, and release; dimmer echoes in the third and fourth; the filter envelope as a dashed line on a log 40 Hz to 8 kHz axis. A key for the lines (Amp, Filter), top left. The readout: "Decay 50 %, release 25 %" when locked, else the times | Oscillator (a drawn wave that morphs saw to pulse; Saw to pulse, Pulse width, Sub, Slide); Filter (Cutoff and Resonance large, Drive); Filter envelope (Amount, "Follows amp" latch, Attack, Hold, Decay: dimmed while it follows); Amp (Sustain, Level). "Lock to beat" latch in the head with "One sixteenth at 145 BPM is 103 ms" | about 680 px |
| **Acid, "the line"** | **The filter ride across one bar** over **the step lane** (16 cells: the note name or "Rest", an accent dot, a slide tie). A note that does not slide in restarts the envelope; accents spike and build. Columns align with the lane. The readout: "640 Hz to 2.75 kHz". The lane edits the song: a click toggles a note, Alt-click an accent, Shift-click a slide, the wheel changes the pitch (`bridge.context` + note actions, one undo each). "Play the line" in the head when the transport is stopped | The big four in one row: Cutoff, Resonance, Env mod, Decay large, plus "Decay sync" (Free or sixteenths; dims Decay). Accent large, Slide. Second row: Wave (drawn saw/square), Tune; Distortion (Off, Overdrive, Distortion, Fuzz; Drive, Tone); Level. "Envelope shapes" folds the six amp and filter envelope knobs | about 650 px |
| **FM, "the map"** | **The operator map:** M2, M1 and C as round operators showing their ratio and wave, with links M2 to M1, M1 to C, M2 to C (an arc) and M2's feedback (a loop). The line width and the label follow the depth. **Drag a line up or down to set its depth**; the wheel and the arrows also work; a double-click resets. Click an operator to select it. On the right, **the selected operator's envelope**, draggable (C: the note's volume; M1 and M2: their depth over the note), on a square-root time axis | Three operator cards in signal order (M2, M1, C, with "Modulates M1 and C", "Modulates C", "The carrier: what you hear"): a ratio drum, Fine, and Wave as drawn glyphs. The selected card has an amber top edge. Then a row with Voice (Mono, Unison, Detune, Width, Glide), Pitch (Pitch env, Pitch decay) and Tone, Velocity to depth, Key scale, Level. Then a slim LFO row (Shape glyphs, Moves: Pitch, M1 depth or Tone, Rate, Amount) | about 785 px |

**The rest follows the same pattern** (each face builder writes a one-line idea in its report before building):
- **Kick:** the pitch sweep and the amp curve on one glass, both draggable.
- **Lite Synth:** two oscillator waves and the filter curve, with the envelope.
- **Drum Kit:** eight pads with waveforms on the glass; a click selects a pad, and the deck shows that pad's controls.

## The new kit pieces (`packages/plugin-ui/src/kit/`; every one in the 6-state matrix)

| Piece | What it is |
|---|---|
| `EnvelopeGraph` | Attack, hold, decay and sustain, and release on a glass, with draggable handles. Takes the parameter names, a time axis (linear in one window, a sixteenth when locked, or square root) and an optional `echo` count, and optional `ghosts` (other envelopes as faint dashed, non-focusable traces on the same scale; a click calls `onSelect`; unchanged where not passed). One gesture per drag, through `bridge.begin` and `commit` |
| `WaveGlyph` / `Segments` glyphs | Waveforms drawn as shapes (sine, half, abs, pulse, saw, square, triangle, and a saw-to-pulse morph). `Segments` gains `glyphs` and `compact` (glyph only, with the name as the accessible label) |
| `KeyStrip` | A two-octave audition keyboard on `bridge.audition`. It is disabled with a hint when the bridge has no audition |
| `RatioDrum` | A drum of values read through a window (FM ratios, with ½ for 0); drag, wheel and arrows; one undo per gesture |
| `StepLane` | 16 cells on `bridge.context`; click, Alt-click, Shift-click and wheel as above, each through a note action |
| `LinkMap` | (FM only, so it lives in the FM face) the operator map's draggable links |

## Acceptance

- Every control is a real parameter, or a bridge action.
- No native select, no middle dots, no all-caps.
- One undo per gesture.
- Reduced motion freezes the animation.
- 100 % and 200 % are sharp.
- The face renders on `mockBridge`.
- In Chrome while playing: the glass is live, a key sounds, and an Acid step edit is one undo.
