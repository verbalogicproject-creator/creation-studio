# Design round: the compact Oracle face (2026-10-16)

Two designers, GPT-6.1 Sol and Claude Opus 5.5 (the coordinator), each design **one compact Oracle face** from this brief. The user picks one or asks for a hybrid; the build is Wave 3. Work alone; do not look at the other entry.

## Subject and job
**Oracle** is the studio's AI loop grid: rows (Drums, Bass, …) of cells, each cell a generated audio loop (ACE / MiniMax on the local GPU), launched quantised to the bar like a clip launcher; a recorder turns launches into audio clips on the playlist. Today's face (`packages/plugin-ui/src/instruments/oracle/OracleFace.tsx`, `oracle-face.css`, `model.ts`; screenshots `oracle-view-grid.png` and `oracle-view-eye.png` in this folder) works, but the user said: **"Oracle's design could be better, more compact, better design."**
The face must let the producer, at a glance and with few clicks: see which cell plays in each row and which is queued; launch, stop and re-roll (generate again) a cell; set a row's level; see a cell's state (generating, ready, failed, playing) and its measured tempo/key; start recording a take.

## Constraints
- **About 420 px wide** (a desk window beside the playlist), height as small as the job allows; it must also work at 960 px wide if opened large.
- **The plugin family's look** (`docs/design/plugin-spec.md`: glass and bezel, one light from the top left, bronze/champagne legends, amber for signal, Barlow fonts, the kit in `packages/plugin-ui/src/kit/`). Reuse kit parts; **one new kit control is allowed: a compact slider** (for row levels), specified so other faces can use it.
- Only what the model has (`model.ts`); no invented features, no fake telemetry. Plain-word labels.
- Keyboard: the launch keys from the controller exist (`desk/performance/controller.ts` Oracle keys); show them if useful.

## Deliverables (in `docs/design/oracle-compact/<designer>/`)
1. `index.html`: a self-contained static mockup (inline CSS, no network) showing the face at 420 px in three states: idle with a few ready cells; playing with one queued launch and one cell generating; a failed cell. Optionally the 960 px layout.
2. `DESIGN.md`: the layout and why; the compact slider's spec (sizes, states, interaction, keyboard); what changes from today's face; what was cut.

## Rules
Write only in your own folder. No network, no fonts from the web (system fonts or the repo's `@fontsource` files). No code changes outside that folder.

## The pick (2026-10-16)
**The user picked Claude's entry** (`claude/`: 420 × ~355 px; cells speak by fill and edge, loop progress as a bar, the one-line selected-cell strip, the slim compact slider with a hover readout, the eye only at 960 px). The build is Wave 3. Both entries found the same contract gaps, which the build adds: a re-roll action, and the measured tempo and key in `OracleCellView`.
