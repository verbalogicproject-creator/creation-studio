# Task: fix the Terra review's findings (2026-10-12). Sol `medium`, clone `../cs-tfix`

You are an implementation worker on Creation Studio, a private psytrance DAW. The review is `docs/reviews/terra-review-2026-10-12.md`; each finding below is verified by the coordinator.
- **Where:** only `../cs-tfix` (branch `codex/tfix`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## Fix

1. **Agent-opened windows never reach the network** (`apps/web/src/desk/sag/live.ts` `open`, near line 101). Opening `w:designer` mounts the Prompt Designer, whose `store.init()` fetches `/api/models`, which lists Google's models (`packages/core/src/discover.ts:14`). Audit every built window in `apps/web/src/desk/registry.ts` for a network call on mount (grep the bodies for `realApi`, `/api/models`, `/api/labs`, `generate`, `freesound`, `count`), declare an explicit agent-safe set in `apps/web/src/desk/sag/` (a window is agent-openable only if listed), and make `open` refuse the rest with a plain reason. A test lists every built window and asserts each is either allowed or refused on purpose (so a new window must choose).
2. **Equal top matches are an ambiguity, never an id-order pick** (`apps/web/src/desk/sag/find.ts:18,22,39`). "bass level" scores the Psy Bass `level` and the Bass fader (`s:channel:bass/volDb`) equally. Return `ambiguous: true` with the tied candidates when the top scores are equal, and give channel-level words (level, volume, fader, pan, mute, solo) a deliberate precedence for the mixer strip when the words name a track. `desk_act` and `ui.act` by words refuse an ambiguous match and return the candidates. Add this exact fixture and two more ties.
3. **Strict `declare()` checks runtime shapes** (`packages/glassbox/src/graph.ts:13`). Every node and edge field is validated before use: strings, string arrays (`tags`), finite numbers (confidence), plain-object `extra`, the admission enum. `tags: "cpu"` must throw, not canonicalise to `["c","p","u"]`. Tests with malformed parsed input; update `INVARIANTS.md`.
4. **The artifact keeps LABS by hash and lines, not prose** (`packages/synth/src/node/surface/extract.ts:32`; today the artifact carries 146 KB of LABS text). Keep `section`, `title`, `hash`, `lines`; where packing or a finding needs an excerpt (`packages/synth/src/node/surface/pack.ts`, `findings.ts`), read the lines from `LABS.md` at use time and verify the hash first (a mismatch is `stale_evidence`, never silently packed). Regenerate with `UPDATE_SURFACE_GRAPH=1` once at the end.
5. **Nit:** `packages/director/src/index.ts:56,76`: `maxJourneys` must be a positive safe integer, and no timer is created for a journey that is not retained.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `packages/synth/src/node/copilot.ts`, `surface/retrieve.ts`, `surface/gate.ts` (the coordinator is editing them); never import `apps/web` from `packages/*`; no network, no spend.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/glassbox packages/director packages/synth/test/surface-*.test.ts packages/synth/test/findings.test.ts packages/synth/test/copilot*.test.ts apps/web/src/desk/sag apps/server/test/bridge.test.ts packages/mcp/test packages/cli/test`; `node --import tsx packages/cli/src/index.ts surface check`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Fixes 1–5: Done, Blocked or Cancelled; the window audit as a table (window, network on mount?, agent-openable?); the commits; `path:line` cites.
