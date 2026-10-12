# Task: SG5, the Copilot evaluation harness (retrieval-only in tests, live A/B on the user's word). Sol `medium`, clone `../cs-sg5`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sg-plan.md` (the SG5 row), `docs/reviews/kg-rag-cookbook-2026-10-12.md` (the user's evaluation doctrine: NOT_ESTABLISHED unless there are 20 or more independent user-written queries and no degraded component), LABS §77–§82 and `packages/synth/src/node/copilot.ts` (`propose`, its result shapes).
- **Where:** only `../cs-sg5` (branch `codex/sg5`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **The query file** `packages/synth/test/surface-eval/queries.json` and its zod schema: `{ id, request, fixture: "psy" | "<fixture name>", author: "user" | "coordinator", independent: boolean, context?: { focusedWindow?, openWindows? }, expect: { outcome: "call" | "clarify" | "noop" | "withheld" | "problem", must_retrieve?: string[], forbidden?: string[], must_cite?: string[] } }`. Seed it with **at most 8 coordinator-written examples** (marked `author: "coordinator"`, `independent: false`) covering each outcome; the user writes the real ones later.
2. **Retrieval-only mode, in tests:** for each query, run retrieval, the evidence gate and packing (no model) and check `must_retrieve` are retrieved and packed, `forbidden` never appear, and a `clarify` expectation clarifies. The test asserts the checks, never a score or count.
3. **The verdict, by the doctrine:** `evaluate(results, { components })` returns `ESTABLISHED` only when there are 20 or more `author: "user"`, `independent: true` queries and no component is degraded (the model off or failing counts as degraded); otherwise `NOT_ESTABLISHED` with the reason in words. Unit-tested on fixtures.
4. **The live CLI, never run by you:** `studio copilot eval [--provider local|cloud] [--naive]` in `packages/cli/src/` runs each query through `propose` on a throwaway copy of the fixture song, records outcome, cites, withheld reasons, tokens and time, compares to `expect`, prints a table and the verdict, and writes a JSON report under `STUDIO_DATA/evals/`. `--naive` sends the old whole-catalogue prompt for the A/B. **`--provider cloud` spends**: it prints the estimated cost from the prices table and asks for confirmation (the CLI's existing confirm pattern, `--yes` to skip) before any call; it refuses when the daily budget would be crossed.
5. **Tests:** the schema; retrieval-only checks on the seed queries; the verdict rule (19 user queries → NOT_ESTABLISHED; 20 with a degraded component → NOT_ESTABLISHED; 20 clean → ESTABLISHED); the CLI's argument parsing and its cost confirmation with a stubbed chat (no network).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `apps/web/**` (other lanes); no network, no spend, no model calls (stub every chat). Do not change `copilot.ts` beyond exporting what the harness needs (say what and why).

## Gates

`npm run typecheck`; `npx vitest run packages/synth/test/surface-*.test.ts packages/synth/test/copilot*.test.ts packages/cli/test packages/core/test/anthropic.test.ts`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; how the user adds queries (one paragraph for README); the commits; `path:line` cites.
