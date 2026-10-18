# Task: DAW Wave 3, lane O (the compact Oracle face). Sol `high`, clone `../cs-oracle-face`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-oracle-face` (branch `codex/wave3-oracle-face`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
The user said Oracle's face "could be better, more compact, better design" and picked Claude's compact design in a two-designer round: `docs/design/oracle-compact/claude/index.html` and `DESIGN.md` (read both; the brief is `docs/design/oracle-compact/brief.md`). Today's face (`packages/plugin-ui/src/instruments/oracle/`) is about 1040 × 980 px; the target is **420 × ~355 px**, and at 960 px the eye returns beside a 16-column grid.

## The task
1. **The face** as designed: the head (wordmark with the iris dot lit while the GPU generates, a Launch-quantise chip with a menu, Record, Warm up); the scene row; one 26 px row per part (role tick, name, the compact level slider, a stop square); cells that speak by fill and edge (ready, playing with a loop-progress bar along the bottom, queued with a blinking corner dot, generating stripes, waiting dashed, failed red with "!"); the one-line selected-cell strip (name, measured BPM and key or the failure reason, the stem segment, Keys, Re-roll); the six sound knobs in one small row; the key strip only in keys mode; at 960 px 16 columns and the eye beside. Full words stay in the labels and tooltips (`cellLabel`).
2. **The compact slider**, a new kit control `packages/plugin-ui/src/kit/CompactSlider.tsx` per `DESIGN.md` (38–120 px wide, 14 px hit, drag with Shift fine, wheel, double-click resets to the default, the parameter menu on right-click for exact values (R9), keyboard and ARIA slider, a readout chip while hovered or dragged, the modulated patina). Register it in the kit and its gates.
3. **The face contract additions** (`instruments/oracle/model.ts`): `OracleCellView.bpm?` and `key?` (the cell's measured tempo and key, from its gate data) and an action `oracle-reroll {cell}`; the host side that fills them and handles the action (`apps/web/src/pages/Synth/oracle*.ts` and Oracle's part of the web session, reading only; the re-roll asks the server to generate that cell again with the **local** models (ACE, free), never a cloud call).

## Read first
CLAUDE.md, `docs/workers/briefs/wave3-common.md`, design rules R2, R3, R9, `docs/design/plugin-spec.md` (the family look), the design files above.

## Tests
- `packages/plugin-ui/test/oracle-compact.test.tsx`: the face renders at 420 px with each cell state, the strip shows BPM/key or the reason, re-roll fires `oracle-reroll`; the compact slider's gestures each make one begin/set/commit and its keyboard steps; the kit gates pass.

## Files you own
`packages/plugin-ui/src/instruments/oracle/**`, `packages/plugin-ui/src/kit/CompactSlider.tsx` (+ its CSS in the kit and the gate/manifest entries it needs), `apps/web/src/pages/Synth/oracle*.ts`, the Oracle reroll route if one is needed (`apps/server/src/oracle.ts`, that route only, POST only), their tests, `docs/workers/reports/wave3-oracle-face.md`.
**Never:** the playlist, the mixer, Ears, `session.ts` beyond Oracle's own block, the coordinator files.

## Report
`docs/workers/reports/wave3-oracle-face.md`: Done or Blocked per task, the commits you would make, gate numbers, screenshots it needs (the coordinator takes them), any insight.
