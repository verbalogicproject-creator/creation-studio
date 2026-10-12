# Task: FX3, the Psy FX face from the approved compact design, with the sequencer tab. Sol `high`, clone `../cs-fx3` (starts after WT3's kit Tabs and FX2's sequencer are merged)

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19; the plugin family in `packages/plugin-ui`). **The design is approved by the user (2026-10-12, compact with tabs):** `docs/design/instruments/claude/psyfx.html` with `family.css` and `family.js`. Read `docs/design/plugin-spec.md`, `docs/design/instrument-spec.md`, the Wavetable face (`packages/plugin-ui/src/instruments/wavetable/`, built by WT3: reuse its patterns) and the kit's `Tabs` and `Rail` (`packages/plugin-ui/src/kit/Tabs.tsx`).
- **Where:** only `../cs-fx3` (branch `codex/fx3`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists

- `psyfx` (descriptor `apps/web/public/wam/psyfx/descriptor.json`; LABS §73): per-note curves (pitch, cutoff, amp, pan, fx_depth: start, end, bend), modes (Riser, Downlifter, Zap, Impact, Texture) with `length` and `zap_ms`, sources (noise, tone, ring, sub), filter, the five-stage effects chain, two LFOs, four mod slots.
- FX2 (merged before this lane): the step sequencer in `state.data.seq`, params `seq_on`, `seq_steps`, `seq_rate`, `seq_swing`, the bridge action `seq` (one undo step per edit) and `bridge.context` for the pattern; the mod source "Step sequencer". Read FX2's report in `docs/workers/reports/` and its tests for the exact shapes.

## The task

1. **The face** `packages/plugin-ui/src/instruments/psyfx/` (`PsyFxFace.tsx`, `psyfx-face.css`, `index.ts`), registered in `apps/web/src/desk/windows/plugins.tsx`, faithful to the mockup:
   - the glass: one note's sweeps over time (pitch, filter, level, pan, FX depth), each curve picked by a click or its key, dragged at its start, end and bend handles (each drag one gesture, one undo step); the mode and the length keys; the readout;
   - the deck in `Tabs` (every tab one height): Sources (noise, tone, ring, sub), Filter, Effects (the five stages in signal order, each a two-column grid; the last stage's title is its Comb or Vox switch), Sequencer, Modulation (LFOs and the four routes); the `Rail` with Time and output (Zap length, Release, Width, Level);
   - the Sequencer tab: On, Steps (16, 32, 64), Step length, Swing, the lane switch (Pitch, Filter, Gate, FX depth, Chance), the step grid drawn by dragging (one drag is one `seq` action), rests dim, the playhead from the note's start while a key is held;
   - the key strip under the deck (audition through the bridge).
   Every control is a real parameter or the `seq` action; the layout map and the no-loose-ends gates pass. Plugin tokens only, no native select, no middle dots.
2. **Tests:** the face renders on `mockBridge` with every tab; each curve handle drag is one gesture; a step-grid drag is exactly one `seq` action; the sequencer lane switch; state-matrix and no-loose-ends gates; the wording gate.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `kit/Tabs.tsx` beyond a bug fix you report; never `apps/web/src/desk/{glassbox,copilot,findings}/**`, `packages/synth/src/node/**`; never import `apps/web` from `packages/plugin-ui`; no network, no spend. Regenerate `sag-surface.json` and the surface graph once at the end.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/plugin-ui apps/web/src/desk apps/web/src/pages/Synth/pluginbridge.test.ts packages/synth/test/surface-graph.test.ts`; `npm run build`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–2: Done, Blocked or Cancelled; departures from the mockup and why; Chrome checks for the coordinator; the commits; `path:line` cites.
