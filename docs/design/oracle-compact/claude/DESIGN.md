# Oracle, compact: Claude's entry (2026-10-16)

Open `index.html` (static, no network): three 420 px states and the 960 px layout.

## The layout and why

Today's face is about 1040 × 980 px; most of it is per-row furniture (a knob, a dB box and a Stop button per row, ~87 px a row), a separate eye monitor, a toolbar line, a row of six knobs and an always-on key strip. The job (see what plays and what is queued, launch, stop, set levels, read a cell's state) fits in **420 × about 330 px**:

| Part | Height | What it holds |
|---|---|---|
| Head | 28 | the wordmark with the **iris dot** (lit and breathing while the GPU generates: the eye's one signal that a 420 px face still needs), Launch quantise as one chip with a menu (`Launch Bar ▾`), Record, Warm up |
| Scene row | 16 | scene names (Intro, Build, Drop), else the column number; a click launches the column |
| Rows | 26 each | a colour tick (the role), the name, the **compact level slider**, a **stop square** (filled when the row plays; click stops); 8 cells |
| Selected-cell strip | 26 | "Bass · Intro", then its facts (measured BPM and key, the recipe) or, for a failed cell, the reason in words; the stem view as a six-way segment; Keys |
| Sound knobs | ~56 | Gain, Energy, Darkness, Density, Crossfade, Refill as one row of small knobs |
| Key strip | 26 | only in keys mode |

**A cell says its state by fill and edge**, so no text is needed at 39 px:
- ready: a teal top edge;
- playing: amber fill and top edge, with **the loop progress as a bar along the bottom** (it replaces the eye's ring at this size);
- queued for the next boundary: a blinking amber dot in the corner;
- generating: moving diagonal stripes;
- waiting for the GPU: a dashed edge and "…";
- failed: a red edge and "!"; the reason goes in the strip;
- keys cell: a small key mark; a stem view other than Full: its short name at the bottom.
Hover and the screen-reader label keep today's full words (`cellLabel`).

**At 960 px** the grid shows 16 columns and the eye returns beside it (rings per row with progress, the iris), so the large view loses nothing.

## The compact slider (the new kit control)

For row levels here, and any face that needs many levels in little room (a mixer strip, sends).
- **Size:** width 38–120 px (38 at 420 px, 62 at 960 px); hit height 14 px; track 4 px; thumb a 3 × 12 px champagne bar.
- **Fill** in bronze from the left; a 1 px detent mark at the parameter's default (0 dB at 75 %); amber fill while dragged.
- **Interaction:** drag (Shift for fine), wheel, double-click resets to the default, the parameter menu on right-click (the kit's `ParamMenu`: type a value, link, automate). One gesture = one `begin`/`set`/`commit`.
- **Readout:** a small chip above the thumb while hovered or dragged ("+1.8 dB"); no permanent number.
- **Keyboard:** focusable; arrows ±1 step, Shift+arrows fine, PageUp/PageDown ±10 %, Home/End min/max; ARIA slider with the value text.
- **States:** idle, hover, active (dragging), modulated (the kit's applied-value patina on the fill), disabled (dimmed, no thumb).

## What changes from today

- Per-row knob + dB box + Stop → slider + stop square (87 → 26 px a row).
- The eye monitor → the iris dot in the head and a progress bar per playing cell (the eye stays at 960 px).
- The View segment (Grid/Eye) → gone at 420 px; width decides.
- Launch quantise segment (5 buttons) → one chip with a menu.
- The stem segment and Keys move into the selected-cell strip (they act on the selected cell).
- The key strip shows only in keys mode.
- The preset strip moves to the window's title menu (Oracle's presets are rare; not in this mockup).

## Not in the model today (flagged, not drawn)

- **Re-roll a cell** (generate again) is not an Oracle action yet (`ORACLE_ACTIONS` has launch, stop, scene, view, quantize, warm-up, arm, keys). The strip has room for it once it exists.
- The measured BPM and key shown in the strip come from the cell's gate data, which the face view (`OracleCellView`) does not carry yet (only `note`); the host would need to add them.
