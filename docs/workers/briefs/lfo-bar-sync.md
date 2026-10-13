# Task: LFO sync to the bar (bar-length divisions anchored to bar lines). Sol `medium`, clone `../cs-lfo-bars`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-lfo-bars` (branch `codex/lfo-bars`). Codex cannot commit: leave the work uncommitted and list the commits
you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- CLAUDE.md and HANDOFF.md.
- `packages/synth/src/engine/modulators.ts`: `SYNC_BEATS`, the phase anchor, `clock`, the "a rate edit never jumps" rule at the top.
- `packages/synth/src/time.ts`: meter, `songPosition`, bar lines.
- `apps/web/public/wam/lfo/descriptor.json` and the LFO layout entry in `packages/plugin-ui/src/layouts/`.
- LABS on the modulators (search for "modulator").

## The task
1. **Bar divisions:** append to the LFO's `sync` choices 1 bar, 2 bars, 4 bars and 8 bars, after the existing ten. Never renumber them: saved songs keep their values.
   - A bar's length follows the song's meter at that point (7/8 is 3.5 beats).
   - The phase is **anchored to bar lines**: at phase 0 the LFO starts on a bar line, and after a seek or loop it resumes exactly where a continuous play would be. Use the time helpers, not a hand-made beat count.
2. **Anchoring for the existing synced divisions:** an option `anchor` (appended; 0 = as today, 1 = bar), so a 1/4 LFO can also restart on each bar line.
   - The default stays 0, so existing songs render **bit-identically**. Test this against a fixture rendered before your edit.
3. **The face and layout entries** for the new choices and the option, with labels like "1 bar" and "2 bars", and the descriptor updated by the build or by hand as the modulators are (`packages/synth-dsp/scripts/native.ts`).

## Tests
In `packages/synth/test/`:
- At 145 BPM in 4/4, a 1-bar LFO's phase-0 frames sit exactly on bar lines.
- 7/8 and a tempo change mid-song.
- A seek or loop lands on the same phase as continuous play.
- `anchor` 0 is bit-identical.
- A rate edit never jumps (the existing rule).

## Rules
- **Files you own:** `packages/synth/src/engine/modulators.ts`, the LFO descriptor, its layout entry, `packages/synth-dsp/scripts/native.ts` (the LFO part only), tests, a new LABS section, `docs/workers/reports/lfo-bar-sync.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `events.ts`, the Wavetable (its own LFOs get bar anchoring in W4).
- No browser, no network, no spend.

## Gates
- `npm run typecheck`.
- `npx vitest run packages/synth/test/modulators* packages/synth/test/bay* packages/plugin-ui test/boundaries.test.ts`.
- `npm run bundle -w @creation-studio/synth`.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`.

## Report
`docs/workers/reports/lfo-bar-sync.md`: Done or Blocked per part, the commits, gate numbers.
