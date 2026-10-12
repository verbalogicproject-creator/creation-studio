# Task: INV-016, modulators everywhere: in insert, bus and master patches, and their parameters as cable targets. Sol `high`, clone `../cs-modall`

You are an engine worker on Creation Studio, a private psytrance DAW where "the song is the bus; the connections table is the patch bay". Read `docs/reviews/docs-inventory.md` INV-016, LABS §33 (modulators: deterministic functions of the song frame; listed as unsupported in insert, bus or master patches and as cable targets), `packages/synth/src/engine/modulators.ts`, the bay runtime (`packages/synth/src/engine/bay.ts`, `convert.ts`), the graph compiler (`compile.ts` `graph()`), and the validation rules in `CLAUDE.md` (no structural targets, no self-target, no cycles; `validate.ts` enforces them).
- **Where:** only `../cs-modall` (branch `codex/modall`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Modulators in any patch:** an `lfo`, `random` or `envfollow` node inside a channel's inserts, a bus's inserts or the master patch runs like one in an instrument patch (deterministic from the song frame at any chunk size; LABS §33's contract), and is a cable source from there.
2. **Modulator parameters as cable targets:** a cable may move an LFO's rate or depth (a modulator modulating a modulator), through the shared converter; **cycles stay refused** (a modulator cannot reach itself through any chain). Validation of these rules lives in `validate.ts`, which is the coordinator's: **do not edit it**. Write the exact rule changes needed (the predicate, its message, the tests) in your report; implement the engine side and tests against fixtures, and mark the validation tests as pending with the coordinator's name in a comment.
3. **The page and the desk:** adding a modulator from the browser to an insert, bus or master chain is allowed where it was refused; the Modulators window lists them with their location.
4. **Tests:** determinism (fresh at beat 8 equals played to beat 8, any chunk size) for each location; a modulator-to-modulator cable moves the target's rate; a two-modulator ring is refused (pending validation test); the existing modulator tests still pass.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (requests in the report); never `packages/synth-dsp/**`, `packages/plugin-ui/**`, `packages/synth/src/host/browser/**` beyond reading; no network, no spend, no browser. Rebuild the runtime bundles if the engine changes.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test apps/web/src/pages/Synth apps/web/src/desk` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; the validation request, exactly; the commits; `path:line` cites.
