# FX wave (2026-10-12): what every lane shares. Read this, then your own brief.

Four lanes build four effects at once, each end to end: **A** `delay3d` (Sol), **B** `progate` (Terra), **C** `promb`
(Sonnet), **D** `autopan` (Terra). The research is `docs/synth/research/fx-four-research-2026-10-12.md` (§2 shared
foundations; your plugin's own section); `CLAUDE.md` and `docs/workers/rules.txt` bind you.

**Already landed by the coordinator (the foundation commit; build on it, do not rewrite it):**
- `packages/synth-dsp/dsp/dyn.lib` (`dyn_` prefix): `dyn_sq`, `dyn_glide`, `dyn_zero`, `dyn_follow`, `dyn_ln`, `dyn_expm`,
  `dyn_db`, `dyn_gain`, `dyn_curve` (soft knee), `dyn_attackRelease` (dB-domain 63.2 % poles), `dyn_detect` (peak to RMS),
  `dyn_peakMeter`, `dyn_tpt_lp`/`dyn_tpt_hp`. Lifted from `procomp.dsp`: audio-rate ln/exp never call JS.
- `packages/synth-dsp/dsp/xover.lib` (`xo_` prefix): LR4 `xo_lr4lp/hp`, `xo_ap`, `xo_split3(f1,f2,x)`, `xo_split4(...)`, all-pass
  compensated so bands sum flat. Use with `import("dyn.lib");` / `import("xover.lib");` (the build inlines them).
- **Your stub**: `packages/synth-dsp/dsp/<id>.dsp` (compiles; keep its parameter ids and its `declare` lines; delete its
  `stub` meter once your parameters are used), `packages/plugin-ui/src/layouts/<id>.ts` (replace it), a `facts.ts` entry in
  `PORTS` (delay3d and progate have a stereo `key` input, role key) and in `IMPORT_ALLOW` (extend your own entry, one reason per
  import, like procomp's), the layout map line in `layouts/instruments.ts` and a manifest line `auto("<id>", …)` in
  `packages/plugin-ui/src/manifest.ts` with its tint (turn **your own line** into `custom(...)` when your face lands).
- **Host:** `TEMPO_SYNCED` and `BEAT_SYNCED` (`packages/synth/src/engine/events.ts`) already include delay3d and autopan: the
  host writes hidden `bpm` and `beat` (beats since the song's start, at each window start, seek and tempo point; integrate
  bpm/60/SR per sample from the last write). `COMP_TYPES` (`engine/compile.ts`) includes progate and promb: your hidden
  `reduction` bargraph (1 − gain, zero on silent main audio) is a patch-bay meter source.

**Files you own (and nothing else):** your `.dsp` (lane A also `dsp/binaural.lib`, `src/hrir-*.mjs`, its bake script); your
tests (`packages/synth-dsp/test/<id>*.test.ts`, `packages/plugin-ui/test/<id>*.test.tsx`); `packages/plugin-ui/src/<id>/`
(your face); `layouts/<id>.ts`; your own lines in `manifest.ts`, `layouts/instruments.ts`, `facts.ts` (`IMPORT_ALLOW`,
`LATENCY_PROBE`, `scripts/licence.ts` `LICENCE_EXTRAS`) and **one** registration line in `packages/plugin-ui/src/faces.tsx`;
`apps/web/public/presets/<id>/*.json`; `packages/synth-dsp/scripts/audition-<id>.ts` (renders to `auditions/<id>/`, git-ignored);
your reserved LABS section (fill it in place: §103 delay3d, §104 progate, §105 promb, §106 autopan); a report
`docs/workers/reports/fx-<id>.md`. **Never:** `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `engine/**`,
`host/**`, another lane's files, `procomp.dsp`, `crossover.dsp`, `delay.dsp`, `modfx.lib` (copy what you need into your own
file with your own prefix), `apps/web/public/presets/index.json` (the coordinator regenerates it at merge).

**Every lane delivers:** the DSP and descriptor (version 0.1.0); the full layout (every parameter placed or hidden); a custom
face (draw only real controls, never a mock-up's extras, insight T23; every control through the kit so it carries its SAG id
from `kit/sag.ts`; gestures begin/set/commit = one undo step); 6–9 presets; the tests of your quality bar; auditions soloed and
measured against bypass (loudness and difference, never "by ear"); the CPU measured in phone-core units beside the Pro EQ
0.1.0 reference build in the same session (`scripts/measure.ts`, `new_pc × 4.335 / proeq_pc`), then **restore every other
descriptor** (`git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`); the licence record; your LABS section.

**Quality rules:** exact dry at `mix = 0`; no NaN or subnormals over 60 s at extremes (flush recursive states, as Space 3D and
Drive); click-free parameter and mode changes (bounded adjacent-sample delta); the latency probe equals the descriptor; no
audio-rate JS math (the import allow-list fails the build); `x*x` → `dyn_sq`; tests assert structure and contracts, never pinned
measured numbers; goldens only on purpose. Parameter names are permanent plugin IDs: numbered families (`tap1_*`, `b1_*`) so
more can be appended later.

**Gates (in your clone only):** `npm run typecheck`; `npm -w packages/synth-dsp run build -- <id>` (then restore other
descriptors); `npx vitest run packages/synth-dsp/test/<id>* packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`;
`npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`; at the very end once:
`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` then `UPDATE_SURFACE_GRAPH=1 npx vitest run
packages/synth/test/surface-graph.test.ts`. Never the whole suite, never `flock`, no browser, no network, no spend, nothing left
running.

**Commits:** after each finished step (Codex: list them in the report, the coordinator commits). **Report** (`-o` file and
`docs/workers/reports/fx-<id>.md`): each part Done, Blocked (reason and one question) or Cancelled; measurements (CPU per mode,
quality-bar numbers, preset loudness); audition paths; what needs a browser (the coordinator checks faces in Chrome);
`path:line` cites.
