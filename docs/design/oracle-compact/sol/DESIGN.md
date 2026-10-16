# Oracle, kept close

GPT-6.1 Sol, 2026-10-16. One design for the compact-face round.

Open `index.html` directly. It contains three separate 420 px faces, a 960 px version of the same layout, and the compact slider's state matrix. All CSS and markup are inline; nothing loads from the network. The clone has no installed Barlow files, so this review uses the permitted system-font fallback. Production uses the family's Barlow Semi Condensed and Barlow Condensed. These are static state fixtures, not a connected instrument or audio demonstration.

## Layout and reason

**Keep the patch of loops visible.** Six rows and all eight default columns fit at 420 px without scaling the face down. The left strip holds each row's name, Stop key, slider and editable dB value. The remaining width is the launcher. The left strip is 102 px; each default cell is approximately 33 px wide and 36 px high, with a 4 px gutter. Rows occupy 42 px. No row knob, piano or second monitor competes with the cells.

The wordmark, explicit Warm up key and Arm take latch share the name strip. Launch timing is a single Segments control with all five existing choices. Scene keys sit immediately above their columns; their numbers are addresses, not computer-key shortcuts. Named scenes retain their full names in accessible labels and tooltips. At 420 px their visible names shorten to fit. At 960 px they display in full. The compact face is approximately 565 px tall, or 595 px with this fixture's failure explanation; these are CSS layout estimates, not browser measurements.

The grid is the one recessed Glass, with a 4 px smoked bezel. Raised keys have a top-left highlight and lower-right shadow. Champagne is the normal legend; amber is reserved for selection and sounding/pending playback. Patina is reserved for parameter modulation. There are no green ready lamps or GPU percentages.

The selected-cell inspector is always underneath the compact grid. It identifies the row and column, states its status in words, shows its existing recipe note, and retains Stem and Keys. The recipe note describes the recipe; it is never presented as a measurement. The failed-cell reason replaces the normal note and wraps in place. Selecting an error does not make the face wider.

At 960 px the same inspector moves to a 230 px side plate. The cells grow horizontally; type and controls stay the same size. The enlarged window is still a launcher, with no enlarged Eye or empty display. The brief's 420 px layout takes precedence over plugin-spec's older fixed 960×600 base: this is responsive reflow, not whole-face shrinkage.

The footer has the existing arrow/Enter guidance and a native disclosure for Settings. That disclosure reveals a faithful arrangement of existing kit parts: PresetStrip (previous, name, next, Save, A/B, Copy A to B, Undo/Redo), and the six existing Knobs (Gain, Energy, Darkness, Density, Crossfade, Refill chance). They are out of the launch path, not removed from the instrument. The static mockup demonstrates the disclosure; its settings are illustrative current parameter values.

### State language

| State | Cell treatment | Source |
|---|---|---|
| Empty | Quiet dashed well, no glyph | No cell at that position |
| Ready | Champagne launch triangle on a raised key | `cell.status === "ready"` |
| Playing | Amber fill, filled triangle, thin loop-position line below | `play.playing` and its actual `progress` |
| Next launch | Dashed amber border and outlined triangle with a small top-right flag | `play.pending`, independently of generation status |
| Generating | Neutral hatch and an ellipsis; inspector says Generating | `cell.status === "generating"` |
| Waiting for GPU | The word Wait, neutral dashed border | `cell.status === "queued"`; never styled as a next launch |
| Failed | Fault-colour border and exclamation mark | `cell.status === "failed"`; reason from `cell.error` |
| Selected | Inset champagne corner marks | Local face selection, independent of playback |

The small legend spells out Playing, Next launch and Generating. Full labels on every cell include the row, column, status and available note. Ready/playing cells keep the existing one-click behavior: launch a ready cell, stop the row when pressing its playing cell. A separate row Stop key remains available. A pending launch is an overlay, not a countdown. No automatic retries, percentage-complete indicators, waveform inventions or time estimates.

### Interaction budget

| Job | Gesture |
|---|---|
| Launch / stop a sounding cell | One click on the cell |
| Stop a row | One click on its Stop key |
| Set row level | One drag, or edit the adjacent number |
| Arm a take | One click on Arm take |
| Choose a stem | Focus/select cell, then one segment |
| Read a failure | Focus/select the failed cell; reason is persistent below |

Arrow keys move cell focus using the existing neighbor model; Enter or Space invokes the existing cell action. Focus also selects. For pointer inspection without launching, secondary click selects the cell and opens its details without calling a launch action; no extra context menu or gesture widget is needed. This is a face interaction change, not a new engine capability. Touch users can long-press for the same inspection; if that is not implemented, keyboard focus remains the inspection route. Do not make double-click a competing launch or generation gesture.

The controller currently routes note keys to the chosen Oracle phrase (`oracle-keys`), not a matrix of computer-key launch shortcuts. Therefore there are no invented Q/W/E or 1–8 launch badges. Keys retains its actual phrase-player meaning. When it is on, existing desk Keys mode still owns the keyboard; Escape and Z/X keep their controller meanings. No shortcut is added by this design.

For 9–16 columns, retain 33 px minimum cells and horizontally scroll the column area while pinning the row controls. The pinned row heading also shows the actual playing and pending column numbers, for example `2 → 12`, derived from the same play data; this prevents off-screen playback from vanishing. This summary is needed only when columns overflow. Arrow navigation scrolls the focused cell into view. Eight rows add two 42 px rows; no vertical scrolling is introduced at the default six. Long row/scene names ellipsize with full accessible names and tooltips. The wide fixture demonstrates the default eight-column layout, not the 16-column edge case.

## The brief's two contract gaps

The required re-roll and measured tempo/key cannot be honestly made live from today's `packages/plugin-ui/src/instruments/oracle/model.ts`:

* `OracleCellView` exposes status, stem view, stems availability, recipe `note`, `error`, and `bars`. It has **no measured tempo or key**. The mockup explicitly reads `Measured tempo —` and `Measured key —`, with one shared explanation below the entries. It does not invent DSP results, parse a recipe as measurement, or substitute the song's tempo/key.
* `ORACLE_ACTIONS` contains no generate/re-roll action. The mockup reserves a **disabled Re-roll key** in the inspector, identified as a contract gap in the review text. Re-roll stays in its intended one-click location for a selected ready or failed cell, but this entry does not claim a working action or invent a payload. It is disabled during waiting/generation too. No automatic work happens on selection, focus, hover or load.

These are unmet integration requirements, not features being cut. Before building Wave 3, the coordinator must resolve the brief/model conflict and supply the measured fields and an explicitly authorized generation seam. This design proposes no schema, endpoint or engine edits. Do not enable Re-roll merely because this mockup has a place for it.

Recording has a related naming limit: `play.armed` and `oracle-arm` support **Arm take**. An armed latch reads **Take armed**. The face does not receive recorder-running state or duration, so it must not read Recording, flash a recording tally, or show elapsed time. With transport running, launches feed the existing recorder; disarming commits through the existing host path. If transport is stopped, the producer still uses the desk's Play control. The face adds no transport controls.

## New kit part: CompactSlider

Only one new reusable kit control is proposed. The static range inputs show its material, not its eventual bridge implementation.

| Property | Specification |
|---|---|
| Size S | 102×22 px total: 60 px track target, 4 px gap, 38 px editable number well. Optional label is outside that box. |
| Size M | 150×24 px total: 100 px track target, 6 px gap, 44 px number well. Same interaction and skin. |
| Rail / cap | 3 px recessed rail centred vertically; 8×14 px cap; 2 px control radii; top-left highlight. Value portion amber, remainder near-black. Not a signal meter. |
| Range | Read min/max/default/curve/unit from `ParamSpec`; for Oracle row levels, −60…+6 dB, default 0 dB, continuous (`step: 0`), linear. Never invent an infinity mute stop. |
| Value | 12 px tabular numeric entry. The row group provides the visible/shared dB unit and accessible label, for example Drums level, −6 dB. Display one decimal when needed; preserve full precision internally. |
| Pointer | Drag cap or rail; pointer capture. Relative horizontal drag, full track travel maps to full range. A click without a drag sets the absolute position. Shift divides drag sensitivity by ten. No initial jump on pointer-down before drag intent is known. |
| Reset / wheel | Double-click resets to the descriptor default. Wheel changes only while focused, preventing accidental edits during grid scrolling; one wheel gesture is one undo transaction, grouped until a 180 ms quiet interval. |
| Keyboard | Arrow Right/Up +1 dB; Left/Down −1 dB. Shift arrows 0.1 dB. Page Up/Down ±6 dB; Home/End descriptor minimum/maximum. For other units, use spec step, or 1% of the normalized range with Shift at 0.1%; Page keys move 10%. Clamp through the spec. |
| Number entry | Click/type a value including its unit; Enter commits, Escape restores. Reject invalid input in the well with fault colour and a plain error; clamp valid out-of-range numbers on commit. Typing must not reach the launch/phrase-key controller. |
| Gesture contract | One pointer gesture calls `begin(param)` → `set(param,value)` → `end(param)` once. A held keyboard adjustment groups until keyup; an entry commit/reset is one gesture. On cancellation/unmount, cancel the scoped gesture. Route through ParamBridge, never direct song writes. |
| Accessibility | Named slider, actual min/max/value and human-readable `aria-valuetext`; independently labelled number input. Disabled uses actual disabled semantics. On touch, expand the invisible rail target vertically to 28 px without overlapping the neighboring row. |
| Modulation | Amber cap stays at set value; patina dot shows applied value and a patina range line uses existing modulation metadata. Reuse Port and ParamMenu; never manufacture a modulation range when metadata is absent. Port is hidden in VST as usual. Applied value is described on focus/hover and in the accessibility value. |

The matrix in `index.html` shows **rest, hover, focus, active, modulated and disabled**. Hover brightens only the cap/entry border. Focus uses the family 2 px amber outline with 2 px offset. Active sinks the cap and keeps the numeric value amber. Modulated uses the family's patina marker. Disabled dims the control to 48%, retaining its external label. Invalid entry uses fault colour, independently of these six states. Reduced motion removes animation; values and state changes remain visible. Static fixture progress bars never animate by themselves.

## What changes, what was cut

The current CSS sets a 1040 px face, 200 px row headers, row Knobs, and a separate 210 px Eye in grid view. This proposal replaces that with a 420 px responsive face, compact row strips, local playback position and one inspector. It keeps the smoked instrument bezel, glass, family keys, Segments, Latch, PresetStrip, Knobs in the disclosed settings, and the Port/ParamMenu conventions.

Cut from this compact face: the separate Eye view and its view switch, concentric row monitor, always-open parameter deck, always-open preset/A/B/history strip, and piano KeyStrip. Keys phrase mode stays. Scene launching, all quantize options, row stops, row levels, stem choice and warm-up stay. No scene editor, solo/mute buttons, GPU diagnostics, model picker, transport, waveform, prompt editor, randomization policy or new musical parameter was added.

Only files in `docs/design/oracle-compact/sol/` were written. No live app code, shared docs, songs, services or generation jobs were changed. The files are intentionally uncommitted.

## Verification

Static checks cover balanced HTML, unique IDs, the four six-by-eight grids, expected playing/pending/generating/failure states, slider bounds, disabled Re-roll keys, blank measured values, and no script or external asset dependency. No browser was launched: the repository's worker rules reserve Chrome checks for the coordinator. Pixel rendering, font metrics, 200% zoom and hands-on interaction remain unverified. Open `index.html` safely as a standalone design review; it cannot reach the studio or generate audio. This is not a declaration that a new live face is safe to test.
