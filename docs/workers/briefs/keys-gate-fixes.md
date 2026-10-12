# Task: what the keys gate's first run found (2026-10-12). Sonnet, clone `../cs-keysfix`

You are an implementation worker on Creation Studio, a private psytrance DAW. The coordinator ran `npx tsx apps/web/scripts/keys-gate.ts` on a throwaway server; the report is copied to `docs/reviews/keys-gate-run1.json` (read it: per instrument, the failures and the director's collaborative report). Read `apps/web/scripts/keys-gate.ts`, `apps/web/src/desk/sag/keys-gate.ts` and LABS §87 first.
- **Where:** only `../cs-keysfix` (branch `claude/keysfix`). **Commit** after each fix ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push. No browser (the coordinator reruns the gate).

## Findings to fix

1. **Face key-strip notes leave no note journey.** Presses of `c:face.note:<address>#<n>` resolve and act, but no `note` journey follows; computer-key notes do (input, router, track, engine, transport, worklet, output). Find the face audition path (the kit's key strip → `ParamBridge.audition.noteOn` → the studio adapter in `apps/web/src/pages/Synth/pluginbridge.ts` → `pressNote` in `apps/web/src/pages/Synth/audio.ts`) and make it report the same note journey as the controller (`apps/web/src/debug/reporters.ts`; input "face key strip"), so every way of playing a note is judged the same way. If the audition path bypasses arming or the router, say so and route it through the same `pressNote` checks. Test with the director and a mocked transport: a face note produces a complete journey; a silent worklet breaks at `worklet`.
2. **The gate's budget.** 86 keys in two modes ran past the 75 s per-instrument timeout on every instrument. Keep every key in light mode (stopped); in shared mode (playing) press one octave plus the extremes (lowest and highest key); scale the per-instrument timeout from the key count; keep the total under ten minutes.
3. **Underruns while playing** in headless Chrome are journeys that break at `Underrun`. Record them in the report as the environment's (count per instrument) and do not fail a key on them; fail only when a note's own journey breaks.
4. **Faces without a key strip:** Sample Synth's interim panel and (until FX3 lands) Psy FX: play their keys through computer keys instead, and mark the face as "no key strip" in the report (informational), not as a failure.
5. **Wavetable failed before any key:** `getByRole('button', { name: 'Armed track', exact: true })` timed out (8 s). Find why from the code (the new Wavetable face from WT3, `packages/plugin-ui/src/instruments/wavetable/`, or where the gate expects that button: the MIDI window or the performance controls) and make the gate arm through SAG or the same control the other instruments used.
6. Tests for the pure parts you change (budget, underrun classification, the no-key-strip path).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/src/instruments/psyfx/**` (FX3 is building it); no network, no spend.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/debug apps/web/src/desk apps/web/src/pages/Synth/pluginbridge.test.ts apps/web/src/pages/Synth/audio.test.ts`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Fixes 1–6: Done, Blocked or Cancelled; the cause of finding 1 and of finding 5; the commits; `path:line` cites.
