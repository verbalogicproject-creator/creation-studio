# Task: close SG3's coverage gaps (mixer strips, saved presets) and make clarify candidates relevant. Sonnet, clone `../cs-sggaps`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/reports/sg3.md` (its "Coverage gaps" paragraph and the clarify example), LABS §77–§81 and `packages/glassbox/INVARIANTS.md`.
- **Where:** only `../cs-sggaps` (branch `claude/sggaps`). **Commit** after each finished step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The gaps (verified by the coordinator from SG3's report)

1. **Mixer strip parameters are not in the graph,** so a Copilot proposal that cables or sets a strip's level, pan or send level is withheld as ungrounded. Add strip parameter nodes (`param::strip#volDb`, `#pan`, `#sendLevel`, with their real specs from the mixer: `VOLUME_DB`, `PAN`, `SEND` in the desk mixer code or their shared source in `packages/synth`; read them, do not import `apps/web` from `packages/*`) and the overlay's per-track instances, so `deriveCites` (`packages/synth/src/node/surface/cite.ts`) resolves them. A cite for a strip cable resolves and is packed when the request names the track.
2. **Saved presets are not packed,** so `apply_preset` with a real saved preset is withheld. Pack preset identities (id and name only, never their data) when the request names a preset or its module is retrieved and the op is `apply_preset`; keep the budget order in `pack.ts`.
3. **Clarify candidates are poor:** "make the wobble faster" offered "Delay Delay fb_highpass" because the fallback sorts by id. Rank the fallback by (a) the workspace context seeds when present, then (b) parameters of the song's modulators and LFO-like modules (`lfo`, `random`, `envfollow`, rate and depth parameters), then (c) word stems shared with the request; never offer host-owned, read-only or non-editable parameters; names in plain words ("LFO 1 rate on Bass"), not doubled ("Delay Delay").
4. **Tests:** a strip-level cable proposal is grounded (cites resolve and are packed); a saved preset applies grounded; the wobble request's top candidate is a modulator rate parameter; candidate names never repeat a word twice in a row; determinism; `copilot*.test.ts`, `surface-*.test.ts` and `findings.test.ts` stay green.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `apps/web/**` (other lanes are there); no network, no spend, no model. Run `node --import tsx packages/cli/src/index.ts surface relocate` if you move lines that findings quote, and regenerate the graph with `UPDATE_SURFACE_GRAPH=1` once at the end.

## Gates

`npm run typecheck`; `npx vitest run packages/glassbox packages/synth/test/surface-*.test.ts packages/synth/test/findings.test.ts packages/synth/test/copilot*.test.ts apps/server/test/local.test.ts packages/cli/test`; `node --import tsx packages/cli/src/index.ts surface check`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Gaps 1–4: Done, Blocked or Cancelled; the commits; `path:line` cites.
