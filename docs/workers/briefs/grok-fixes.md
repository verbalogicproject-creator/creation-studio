# Task: the rest of Grok's SG-wave review (2026-10-12): two-round pricing, the Psy FX sequencer tick, findings and eval. Sonnet (was Sol), clone `../cs-gfix`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/grok-wave-oct12.md` whole. The coordinator already fixed its Major 1 (cloud packing now uses the provider's budget; the receipt carries `budget`) and Major 3 (a billed but unusable reply settles to its usage; missing usage keeps the reservation; provider errors are redacted). Fix the rest; verify each claim against the code first and say if one does not hold.
- **Where:** only `../cs-gfix` (branch `claude/gfix`). **Commit** after each fix ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## Fix

1. **Major 2, two-round pricing:** the estimate covers only the first model call, but `propose` makes a second (the repair) after an invalid proposal. Price both rounds as `packages/cli/src/copilot-eval.ts` does; the CLI and MCP confirm that total; `runCloud` refuses a second call that would pass the confirmed total. The desk's cloud ask shows its estimate before the call (the Copilot window's Ask key says the price, for example "Ask, about $0.002") and the server checks the same total; "Ask again" and a clarify re-ask show theirs too. Tests with stubbed chats: a repair round stays within the confirmed total or is refused.
2. **Major 4, the Psy FX sequencer tick:** in `packages/synth-dsp/dsp/psyfx.lib` (`pfx_seqGate`), a voice that slept through a step change starts its gate follower at the old value, so a note started on a rest after sleep ticks (about −12 dBFS for a few ms). On the note's rising edge, set the follower's memory to the current lane value. A test that starts a note on a rest after the voice slept stays silent (below −90 dBFS); the held-note slew test still passes; rebuild the DSP; CPU unchanged within noise (phone units beside Pro EQ); goldens unchanged except where the fix must change them (say which and why).
3. **Minor, findings:** the POST refuses (422) to admit a finding whose excerpt is stale; the write takes a simple lock (one writer at a time) and `fsync`s the temp file before the rename.
4. **Minor, eval:** `retrievalOnly` passes the same saved presets `propose` uses; `writeEvalReport` runs after the table is printed and a failed write never loses a run's results (print them, then report the write error).
5. **Improvements noted in the review** (only if small): FX3's playhead from `seqAt`/`seqFrame` at the audible song frame with swing and loop; leave WT3's post-FM preview for a later lane and note it.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/dsp/profilter*` or `drive*` (other lanes), `packages/synth/src/host/**` beyond what a test needs to read; no network, no spend, no real model call.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/synth/test/psyfxseq.test.ts packages/synth/test/copilot*.test.ts packages/synth/test/surface-eval.test.ts packages/cli/test packages/mcp/test packages/core/test apps/server/test apps/web/src/desk/copilot apps/web/src/desk/findings packages/plugin-ui`; `npm run build`; the licence audit. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Each fix: Done, Blocked or Cancelled, and whether the claim held; the commits; `path:line` cites.
