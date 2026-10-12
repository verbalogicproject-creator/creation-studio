# Task: AL3, live ears: a tuner, live loudness, tempo follow and live identify, over the microphone and the engine's analysis feed. Sol `high`, clone `../cs-al3`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/how-it-works-2026-10-11.md` §7.13 (the AL track, its rules, the AL3 row), `packages/analysis/src/listen/` (AL1's pure TypeScript: onsets, timing, key), AL2's fingerprints (`packages/analysis/src/fingerprint/`, merging now: read its report in `docs/workers/reports/` if present, otherwise build against a small interface and say so), the analysis feed (`packages/synth/src/engine/spectrum.ts`, the T22 feed and how the desk's History and the kit's `useAnalysisFeed` read it) and the director (`apps/web/src/debug/director.ts`).
- **Where:** only `../cs-al3` (branch `codex/al3`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The rules (from §7.13)

Free and local; numbers come from DSP; shipped code stays permissive; no model calls. The microphone is opened only by the user's click, with a plain explanation of Chrome's prompt; nothing records or leaves the page.

## The task

1. **A live-ears AudioWorklet** (`packages/analysis/src/live/` for the pure DSP, the worklet glue in `apps/web/src/desk/ears/`): from either source, the microphone (getUserMedia, after a click) or the engine's master output tap, compute per block: pitch (YIN or MPM, with note name and cents, a confidence, silence gated), short-term loudness (EBU R128 momentary and short-term, K-weighting), onset strength, and a tempo estimate that follows (autocorrelation of onsets over a sliding 8 s window, reported with confidence and locked when stable). Pure functions tested on generated signals (a sine at known cents, a click track at known BPM and swing, a pink noise at a known level).
2. **Live identify:** buffer the last 8 s and, on request, fingerprint and query AL2's landmark index (`identify`) through a local route; show "this is take X at 1:23" or "no match".
3. **A desk window "Ears"** (registry, body, SAG ids, agent-safe since it opens no microphone on mount): source switch (Engine / Microphone, the microphone only after a click), a tuner (note, cents needle, confidence), a loudness strip (momentary, short-term, integrated since reset, with the −14 and −9 LUFS marks), tempo with a lock lamp and the song tempo beside it, and an Identify key. Desk tokens only, no native select, no middle dots, sentence case.
4. **`listen_live`** (MCP, read-only): the current readings as JSON (never audio).
5. **Journeys:** opening the microphone and an identify are `system` journeys with plain stages (permission, stream, worklet, result).
6. **Tests:** the pure DSP on generated signals (cents within ±3, BPM within ±0.5 on a steady click, momentary loudness within 0.5 LU of the reference); the window renders without a microphone; the MCP tool's schema.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**`, `packages/analysis/src/fingerprint/**` (AL2's), `apps/web/scripts/**`; no network, no spend, no microphone in tests. Regenerate `sag-surface.json` (`UPDATE_SAG_SURFACE=1`) and the surface graph once at the end.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/analysis apps/web/src/desk packages/mcp/test`; `npm run build`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–6: Done, Blocked or Cancelled; CPU of the worklet per block; Chrome checks for the coordinator (the microphone prompt, the tuner on a sung note); the commits; `path:line` cites.
