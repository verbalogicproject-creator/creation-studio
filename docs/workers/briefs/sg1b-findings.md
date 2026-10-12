# Task: SG1b, candidate findings from LABS §72 to §96 (today's sections) for the glassbox graph. Sonnet, clone `../cs-sg1b`

You are a worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sg1-findings.md` (the first findings lane: its rules, the shape in `packages/synth/src/node/surface/findings.schema.json`, its test `packages/synth/test/findings.test.ts`) and `packages/synth/src/node/surface/findings.json` (39 findings: see how they are written, cited and linked with `about`).
- **Where:** only `../cs-sg1b` (branch `claude/sg1b`). **Commit** after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **Draft about 30 new findings** from LABS §72 to §96 (Wavetable, Psy FX, reverbs, SAG, the glassbox sections, FX2, WT3, FX3, keys gate, AL2, AL3, the output guard, P3.6, Pro Filter B+, freeze, INV-016; read each section whole): one claim per finding, each with `status` (ESTABLISHED only when the section reports a test or measurement behind it; DIRECTIONAL when it states a behaviour without one; CONVENTION for a rule we chose; NOT_ESTABLISHED for an open question), `verified_here` true only if you read the enforcing test or code, `evidence` (source `LABS.md#<n>`, the single line, an exact quote from that line), `about` ids that resolve (modules, params, ports, ops; use `moduleInfo`, `listModules`, `commandCatalog` as the test does), and `admission: "candidate"`. Prefer findings a routing Copilot can use: what modules do, their limits, their costs, what is refused and why.
2. **Never admit:** all new findings are candidates; the coordinator admits them after checking each against its section, and the user reviews the admitted list in the Findings window.
3. **Tests:** the existing findings test passes with the new entries (quotes inside their lines, LABS lines under their own heading, `about` ids resolve); regenerate the graph once (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`).

## Rules

Edit only `packages/synth/src/node/surface/findings.json` and the generated graph; never LABS.md; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx vitest run packages/synth/test/findings.test.ts packages/synth/test/surface-*.test.ts`. Never the whole suite, never `flock`, nothing left running.

## Report

A table: id, section, status, about; the commits.
