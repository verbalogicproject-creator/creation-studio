# Task: INV-015, latency compensation through return and group buses (sends, bus inserts, sidechain keys). Sol `high`, clone `../cs-latency`

You are an engine worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-015 (inferred: channels are padded to the slowest path, returns may not be), `packages/synth/src/engine/compile.ts` (the `latency` field, master latency, the graph's latency compensation in `graph()`), `engine/graph.ts` and `deps.ts` (routing order), and LABS on the graph engine (§67). Two lanes now add latency: a pro compressor with lookahead (0 to 5 ms) and the Drive insert's oversampling; a send to a return carrying one of them must line up with the dry path at the master.
- **Where:** only `../cs-latency` (branch `codex/latency`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Verify first:** build fixtures with a fake latent insert (a module reporting `latencySamples`, for example a pure delay used as a stand-in) on (a) a channel insert, (b) a return bus insert reached by a pre- and a post-fader send, (c) a group bus, (d) the master, (e) a sidechain key source whose channel is latent. Render an impulse through each and measure where it lands at the master against the dry path. Report the table before any fix.
2. **Fix what is off:** every path to the master arrives aligned (the dry channel, its sends through each return, groups of groups, return-to-return sends from format 2); a key reads its source aligned with the keyed signal where the graph can (or the report says why not, with the error in samples); the total latency reported to the transport and to stems stays correct; zero-latency songs compile to identical programs (LABS §67's identity check on the real songs).
3. **Tests:** each fixture above lands within one sample of the dry path; the identity check for zero-latency songs; a send loop (return to return) still refused.
4. LABS: the table before and after.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/**`, `packages/plugin-ui/**`; keep host changes to the latency figure only; no network, no spend, no browser. Rebuild the bundles.

## Gates

`npm run typecheck`; `npx vitest run packages/synth/test` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; the before and after table; the commits; `path:line` cites.
