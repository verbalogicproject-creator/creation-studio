# Task: the Copilot's provider choice in the CLI and MCP, with the spend rule. Sonnet, clone `../cs-cprov`

You are an implementation worker on Creation Studio, a private psytrance DAW and media studio. The desk's Copilot window chooses local Qwen (free) or Claude Haiku 5.5 (paid, about $0.001 an ask: `packages/core/src/anthropic.ts` `cloudChat`, billed through `billedCall`, `CLOUD_COPILOT_MODEL`); the server route takes `provider` and gives the cloud model 32,000 tokens of prompt room (`apps/server/src/local.ts`). The CLI `studio song copilot` and MCP `copilot_propose` still use only the local model. Read `CLAUDE.md`'s rules ("Never spend without the user's click"; MCP `generate_music` needs `confirm`; `STUDIO_CONFIRM_USD`) and how `generate_music` asks for confirmation in `packages/mcp/src/`.
- **Where:** only `../cs-cprov` (branch `claude/cprov`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The items

1. **CLI:** `studio song copilot <song> "<request>" [--provider local|cloud] [--yes]`. With `cloud`, print the estimate (`cloudWorstUsd` on the real packed prompt) and ask before the call, unless `--yes`; refuse when the daily budget would be crossed (the ledger's own check). Print the outcome by kind (proposal with its cites, clarify with candidates, nothing to do, withheld with its reason, problem), the receipt's token parts, and the recorded cost after a cloud call.
2. **MCP:** `copilot_propose` gains `provider` (`local` default) and `confirm` (boolean); a `cloud` call without `confirm: true` returns the estimate and does not spend, exactly as `generate_music` does. Same outcome shapes as the server returns.
3. **Tests:** stubbed chats only (never a real call): the CLI asks before a cloud call and spends nothing on "no"; `--yes` skips the question; MCP without `confirm` returns the estimate and never calls; with `confirm` it calls the stubbed cloud chat once; local stays the default everywhere.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `packages/synth/src/node/copilot.ts` (call `propose` with its options; do not change it), `packages/core/src/anthropic.ts` beyond an export you need (say what); no network, no spend, no browser; never print or log the API key.

## Gates

`npm run typecheck`; `npx vitest run packages/cli/test packages/mcp/test packages/core/test/anthropic.test.ts`. Never the whole suite, never `flock`, nothing left running.

## Report

Items 1–3: Done, Blocked or Cancelled; the commits; `path:line` cites.
