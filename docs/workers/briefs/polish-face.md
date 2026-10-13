# Task: the Polish face and the Chain Canvas "Polish" prototype chain (Sonnet)

You are an implementation worker (Sonnet, an Agent) on Creation Studio. Work only in `../cs-polish-face` (branch
`sonnet/polish-face`) and commit after every finished step, each subject ending with
"Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push. Today is 2026-10-13.

## Read first
- CLAUDE.md and HANDOFF.md.
- `docs/synth/research/soundgoodizer-research-2026-10-13.md` §5, and the "Polish track" in `docs/synth/plans/oracle-2026-10-13.md`.
- `docs/workers/briefs/polish-dsp.md`: the DSP lane runs in parallel, and its parameter names are listed there.
- The plugin family: the kit (`packages/plugin-ui/src/kit/`), a hand-made effect face such as `packages/plugin-ui/src/promb/` or `procomp/`, `manifest.ts`, the layouts, `kit/sag.ts`.
- The Chain Canvas factory chains in `apps/web/public/presets/chaincanvas/` and the canvas schema `packages/synth/src/schema/chaincanvas.ts`.

## The task
1. **A hand-made face for `polish`** (`packages/plugin-ui/src/polish/`):
   - **One big Amount knob,** the hero control.
   - **Four character keys:** Tight, Warm, Dense, Clean.
   - **An output section:** auto gain (on by default, labelled so it's clear the comparison is loudness-matched), ceiling, a true-peak lamp, and the `reduction` meter.
   - **A compact band view:** three columns with live gain reduction from the hidden per-band meters.
   - **An "Advanced" tab** with every advanced parameter.
   - Real controls only (never draw a feature the DSP lacks), the kit components, SAG ids on every control, and the existing state-matrix and wording gates.
   - **Parameter names:** the DSP lane (`polish-dsp.md`) defines them and is building in parallel. Use the names listed in that brief. Your tests use a mock bridge built from a fixture descriptor in your test folder, so you don't depend on the DSP lane's build. Note in your report every name you assumed.
2. **Registration:** turn the DSP lane's AutoFace line into `custom("polish", …)` with a tint, plus the layout and `registerFace`. If the DSP lane's lines aren't in your clone, write yours, and the coordinator merges both.
3. **The prototype chain:** a Chain Canvas factory chain "Polish (prototype)" in `apps/web/public/presets/chaincanvas/`, built from existing modules only:
   - input trim (`utility`) → `promb` (OTT-style settings) → `drive` (Eco, gentle) → a stereo stage (`utility` width, or a crossover with a mono low band, whichever existing modules allow) → `limiter`;
   - named macros: "Amount" (blending through the canvas `mix`, plus promb depth and drive) and "Character"-like macros where they make sense.

   It lets the user hear the idea before the Faust module lands. Use only modules, ports and parameters that exist, checked against their descriptors.

## Rules
- **Files you own:**
  - `packages/plugin-ui/src/polish/**`;
  - the `polish` manifest, layout and registration lines;
  - the new chain JSON and its index row;
  - tests;
  - `docs/workers/reports/polish-face.md`.
- **Not yours:** the DSP, descriptors, schema or commands.
- No browser, no network, no spend.

## Gates
- `npm run typecheck`.
- Focused vitest suites: `packages/plugin-ui`, `apps/web/src/desk/plugin`, `apps/web/src/desk/sag`, `apps/web/src/desk/wording.test.ts`, the preset tests, `test/boundaries.test.ts`.
- `npm run build`.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/polish-face.md`: Done or Blocked per part, the commits, gate numbers, every parameter name you assumed, and the Chrome checks for the coordinator.
