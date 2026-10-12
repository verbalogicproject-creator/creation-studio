# Task: make Pro EQ's listen cost nothing when it is off (Pro EQ is the CPU yardstick). Sonnet, clone `../cs-eqcost`

You are a DSP worker on Creation Studio. Pro EQ 0.2.0 (just merged: the per-band `listen` parameter; read the merge's report in the commit message and `packages/synth-dsp/test/proeq-listen.test.ts`) costs about 5.3 % more than 0.1.0 because its listen filter pair always runs. **Pro EQ is the project's CPU yardstick:** every module's PC measurement is converted to phone units as `new_pc × 4.335 / proeq_pc` (CLAUDE.md), which assumes Pro EQ costs what it did. So the listen path must cost nothing measurable when `listen` is 0.
- **Where:** only `../cs-eqcost` (branch `claude/eqcost`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **Skip the listen path when off:** restructure the generated Faust (`tools/proeq/scripts/faust-source.mjs` → `packages/synth-dsp/dsp/proeq.dsp`) so the band-pass pair and its crossfade do no per-sample work while `listen` is 0 and the crossfade has settled (Faust computes both sides of `select2`; use a structure that really avoids the work, for example multiplying the filter's input by a gate that is exactly 0 and letting the filter state decay to zero cheaply, or Faust's `ondemand` if this Faust version supports it, measured, not assumed).
2. **Keep the guarantees:** listen 0 bit-identical to 0.1.0 (the existing test), listening still works (the existing tests), no clicks on entering or leaving listen.
3. **Measure:** 0.1.0 against 0.2.0 with listen off, back to back in `measure.ts`, alternating runs (report all runs); the target is within noise (under 1 %). Write Pro EQ's descriptor CPU back to 4.335 if it is within noise of 0.1.0, with the method stated; otherwise report the real figure and stop.
4. After `npm run build -w packages/synth-dsp`, restore every other module's descriptor (`git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`).

## Rules

Never any other module's DSP; never `packages/synth/src/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/plugin-ui packages/synth/test/proeq.test.ts`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–4: Done, Blocked or Cancelled; the runs; the commits; `path:line` cites.
