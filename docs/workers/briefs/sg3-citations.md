# Task: SG3, the citation gate and the answer envelope: a proposal that names something not in the graph, or not packed, is withheld. Sol `high`, clone `../cs-sg3`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sg-plan.md` (SG3 row), `docs/workers/reports/sg2.md`, LABS §77–§79, `packages/glassbox/INVARIANTS.md`, and `docs/design/glassbox/copilot.html` (the four outcomes and the receipt the UI will draw from your result; read the file, no browser).
- **Where:** only `../cs-sg3` (branch `codex/sg3`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists (master)

- `packages/synth/src/node/copilot.ts`: `propose(song, request, chat, { context, contextTokens })` returns `{ commands, explanation, receipt }`, `{ problem }`, or `{ problem, kind: "clarify", candidates }`; `buildCopilotContext`, `validateProposal`, `sidechainProblem`; the receipt is `{ hits, parts, packedIds, dropped }`. Two providers share it: local Qwen (8k) and Claude Haiku 5.5 (`packages/core/src/anthropic.ts`, forced tool, 32k).
- `packages/synth/src/node/surface/{retrieve,gate,pack,overlay,findings,context}.ts`; `@creation-studio/glassbox` `citationGate({ cites, knownIds, packedIds, evidenceAccepted }) → { status: "ok" | "unresolved_citations" | "insufficient_evidence", cites, unresolved, unpacked }`.

## The task

1. **Cites derived, never written by the model** (new `surface/cite.ts`): from each validated command's id-bearing fields (module ids, parameter names with their module, port names with role, op, owner track and node addresses through the overlay, bus ids, connection source and target), derive graph ids (`module::comp`, `param::comp#ratio`, `port::comp/key`, `op::set_key`, `track::channel:bass`, ...). Deterministic order.
2. **The gate after validation** in `propose`: `citationGate` over the derived cites against the overlay graph and the receipt's `packedIds`. `unresolved_citations` (a name not in the graph, such as an invented parameter) → one repair round with the unresolved ids named in plain words, then withheld. `unpacked` (it exists but was not in the prompt) → allowed only when it is a structural id derived from the song itself (tracks, nodes); otherwise withheld with the reason. A withheld result is `{ problem, kind: "withheld", proposal: { commands, explanation }, unresolved, cites }` so the UI can strike it through.
3. **The envelope**: the model may answer `{ noop: { code, reason } }` with codes `already_done`, `unsupported`, `out_of_scope`, `insufficient_evidence` (add to the Copilot JSON schema and its system rules; keep the schema's top level as it is: the cloud provider wraps it). Map it to `{ problem: reason, kind: "noop", code }`.
4. **Refusals cite findings**: when `sidechainProblem` (or another rule with a finding) refuses, the result names the finding id (`finding::sidechain-backwards-passes-validator`) so the UI can show "LABS §71". Map each rule in `COPILOT_SYSTEM` that has an admitted CONVENTION finding to that id (read `findings.json`).
5. **Every success carries its cites**: `{ commands, explanation, receipt, cites: { [commandIndex]: string[] } }`.
6. **Findings that quote code stay current** (found by the coordinator today): editing `copilot.ts` shifted 11 findings' lines and the graph refused to load until they were relocated by quote. Add `studio surface relocate` (in `packages/cli/src/surface-tools.ts`): for each finding whose quote is not on its lines, find the quote's unique line in its source and update `lines`; a quote found zero or several times is reported, never guessed. Test it on a fixture.
7. **Tests**: an invented parameter is withheld after one repair (a chat stub); an invented module is withheld; cites for the sidechain recipe include `port::comp/key` and `op::set_key`; noop maps with its code; the backwards sidechain names its finding; deterministic cites; `copilot.test.ts`, `copilot-grounding.test.ts` and the server's `local.test.ts` stay green.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `surface/pack.ts`, `surface/findings.ts`, `surface/extract.ts`, `packages/glassbox/src/graph.ts`, `apps/web/src/desk/sag/**` (another lane is fixing them); never import `apps/web` from `packages/*`; no network, no model, no spend. If you move lines in `copilot.ts`, run your `relocate` and regenerate the graph with `UPDATE_SURFACE_GRAPH=1` once at the end.

## Gates

`npm run typecheck`; `npx vitest run packages/glassbox packages/synth/test/surface-*.test.ts packages/synth/test/findings.test.ts packages/synth/test/copilot*.test.ts apps/server/test/local.test.ts apps/server/test/copilot-context.test.ts packages/cli/test packages/core/test/anthropic.test.ts`; `node --import tsx packages/cli/src/index.ts surface check`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–7: Done, Blocked or Cancelled; the result shapes (one example each: success with cites, withheld, noop, clarify) as JSON; the commits; `path:line` cites.
