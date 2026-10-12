# Task: the Psy FX Sounds' level pass, and their audition loop back in the shared script. Sonnet, clone `../cs-fxlevels`

You are a sound and implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sounds-psy-pack.md` (the audition and measurement rules), `docs/workers/briefs/fx4-sounds.md`, FX4's report (`../cs-fx4/sound-auditions/fx4-report.md` if present, or the FX4 merge commit message) and WT4's (`docs/workers/briefs/wt4-sounds.md`).
- **Where:** only `../cs-fxlevels` (branch `claude/fxlevels`). **Commit** after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Why

1. **The 40 Psy FX Sounds are quiet** next to every other pack: their solo peaks are −16 to −12 dBFS and RMS −30 to −24 dBFS, against the Wavetable pack's RMS of about −16. A riser or impact previewed beside a lead should not be 10 dB down. Fix the levels so a Psy FX Sound's audition peaks between −6 and −3 dBFS (one-shots are judged by peak, textures by RMS between −20 and −14 dBFS), using the Sound's `level` (at most +6 dB) and, beyond that, a Utility gain in the Sound's inserts, exactly as FX4's `measuredLevels` does in `apps/web/scripts/make-sounds.mjs`. No clipping: the master limiter sits near −1 dBFS.
2. **The audition loop for Psy FX was dropped** when FX4 and WT4 merged: the phrase functions now live in `apps/web/scripts/audition-psyfx-phrases.ts` (`psyfxPhrase`, `psyfxAudition`, `measurePsyfxWav`, `psyfxDifferences`), and `apps/web/scripts/audition-sounds.ts` (WT4's version) renders Psy FX with the generic phrase. Add a Psy FX branch to its render loop that uses `psyfxAudition` (the riser and impact phrases with the quiet kick marker, the init reference beside each), keeping WT4's branches and its `AUDITION_STILL` mode intact.

## The task

1. The audition branch (part 2), then render all 40 Psy FX Sounds and their init references into `../cs-fxlevels/sound-auditions/` (not committed).
2. Measure, set the levels (part 1), re-render, re-measure; report the before and after table (peak, RMS, LUFS per Sound). Re-check that no two Sounds in a group became nearly identical (the levels change nothing else).
3. Copy the final WAVs and the init references to `~/Downloads/fx4-psyfx-sounds/` for the user's ear.
4. Tests: the existing Sound tests and `packages/synth/test/sound-psyfx.test.ts` pass; levels and gains within their ranges.

## Rules and gates

Never `packages/**` except running tests; never the Wavetable section of `make-sounds.mjs`; never `packages/synth-dsp/**` (another lane is optimising Psy FX's DSP: if your renders differ from FX4's report for reasons other than level, say so). No network, no spend. `npm run typecheck`; `npx vitest run packages/synth/test/sound*.test.ts apps/web/src/pages/Synth/sounds.test.tsx packages/plugin-ui/test/gates.test.ts`; `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` once at the end. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; the before and after table; the commits.
