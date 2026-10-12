# Task: SG1, curate LABS findings as candidate graph facts. Sonnet, clone `../cs-findings`

Work only in `../cs-findings` (branch `claude/findings`); commit after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

Read `docs/workers/briefs/sg-plan.md` (SG1 row and the node/edge tables) and the user's findings format in `kg-rag-cookbook` (`gh api -H "Accept: application/vnd.github.raw" repos/verbalogicproject-creator/kg-rag-cookbook/contents/curated/findings.yaml`, header and two entries): status ESTABLISHED / DIRECTIONAL / NOT_ESTABLISHED / REFUTED / CONVENTION; `verified_here`; a mandatory `evidence.source`; "no source, no node".

Write `packages/synth/src/node/surface/findings.json` (create the folder): an array of `{id, section, claim, status, verified_here, evidence: {source: "LABS.md#71", lines: [start, end], quote}, about: ["module::comp", "op::set_key", ...], admission: "candidate"}`.
- About 20 findings from the LABS sections that matter to routing, cables, sidechain, keys, modules and the Copilot (§71 sidechain direction first; then the patch bay, cables and converter, graph engine and keys, utility modules, live monitoring, presets). `quote` is a short exact excerpt; `lines` are real.
- `status`: ESTABLISHED only for something measured or tested in the section; DIRECTIONAL for observed but not gated; CONVENTION for project rules.
- The `COPILOT_SYSTEM` rules in `packages/synth/src/node/copilot.ts` become CONVENTION findings (Acid is never the bass; no structural targets; keys need a key-in port; sends need an existing bus; and so on), sourced to `copilot.ts` lines.
- `about` ids use the plan's `type::qualname` form for modules (`module::<id>`), ops (`op::<op>`), params (`param::<module>#<name>`) and ports (`port::<module>/<name>`); use only ids that exist in the descriptors (`apps/web/public/wam/<id>/descriptor.json`) and `commandCatalog` ops.
- A test `packages/synth/test/findings.test.ts`: every entry parses, every `evidence.lines` range exists in LABS.md and contains its `quote`, every `about` id names a real module, op, param or port, all `admission` are `candidate`.

Gates: `npx vitest run packages/synth/test/findings.test.ts`, `npm run typecheck`. No browser, no whole suite. Report: the table of findings (id, section, status, about) and the commits.
