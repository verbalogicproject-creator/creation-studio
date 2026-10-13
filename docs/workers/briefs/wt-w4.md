# Task W4: the Wavetable upgrade, phase 4: oscillator depth (more warps, phase controls, LFO bar anchoring). Sol `high`, clone `../cs-wt-w4`

W1 to W3 are merged: envelopes 3/4, filter 2, LFOs 1–4 with drawn shapes, the 16-slot matrix and drag-to-knob.

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-wt-w4` (branch `codex/wt-w4`). Codex cannot commit: leave the work uncommitted and list the commits you
would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- The research `docs/synth/research/serum-vital-wavetable-research-2026-10-12.md`: §2, §6, and **§8 W4 (scope and acceptance)**.
- LABS §72, §108, §109 and §110 (W3).
- CLAUDE.md: the "Faust first" rule. The Wavetable voice is still TypeScript. W4 extends it in place; moving the voice to Faust is a separate, later decision, and not this lane's. Note in your report what of W4 would port cleanly.
- `packages/synth/src/engine/{wavetable,wt,wtmod}.ts`, the face `packages/plugin-ui/src/instruments/wavetable/`.
- **Licences:** Vital is GPL-3.0, so do not read or port its source. Serum is closed: copy features only.

## The task (research §8 W4)
1. **More warps,** appended after the current seven in `WT_WARPS` and never reordered:
   - asymmetric;
   - flip;
   - remap/fold-style waveshape;
   - AM;
   - ring mod;
   - phase distortion;
   - a small spectral set (harmonic stretch, harmonic shift, spectral low-pass/high-pass), done on the mip data we already compute with FFT. Implement from the published idea of operating on harmonic amplitudes, and document that no GPL source was read.
2. **Phase controls:** `osc1_phase`, `osc2_phase` and `osc1_rand_phase`/`osc2_rand_phase`, appended.
3. **LFO bar anchoring:** the Wavetable's LFOs get bar divisions (1, 2, 4, 8 bars) and an anchor-to-bar option, matching the LFO module (the parallel lane `lfo-bar-sync`). Use the song's meter through the host `beat` write.
   - If `wavetable` must join `BEAT_SYNCED` in `events.ts`, that file is the coordinator's: write in your report exactly what to add, and test with a local stand-in.
4. **A third oscillator slot** (`osc3_*`) **only if the CPU allows.** Measure first. If it doesn't fit, report the numbers and skip it.
5. **Acceptance:**
   - An alias test in the style of `wavetable.test.ts`: energy above the audible band at high notes stays under a stored threshold. No pinned dB.
   - Each new warp is finite for every input in range, and continuous at amount 0 (equal to none).
   - Defaults are bit-identical to W3 (fixtures captured before your edit).
   - Offline equals live; 60 s at the extremes stays finite.
   - Short-run CPU, old vs new, in the same session (the coordinator runs the full bench).
6. **Auditions:** an FM bell, a sync-sweep lead and a remapped growl, each with and without the warp. Three new Sounds.

## Rules
- **Files you own:**
  - `packages/synth/src/engine/{wavetable,wt,wtmod}.ts`;
  - the wavetable descriptor and its tests;
  - `apps/web/src/pages/Synth/wavetable.ts`;
  - the wavetable face folder (the oscillator and LFO tabs) and its layout entry;
  - new Sounds;
  - the audition script;
  - a new LABS section at the end;
  - `docs/workers/reports/wt-w4.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `events.ts`, `modulators.ts` (the parallel LFO lane's), or other modules.
- No browser, no network, no spend.

## Gates
- `npm run typecheck`.
- Focused tests: `packages/synth/test/wavetable*`, `packages/plugin-ui`, the wavetable face, Sounds and table tests, `apps/web/src/desk/wording.test.ts`.
- `npm run bundle -w @creation-studio/synth`, `npm run build`, the licence audit.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`.

## Report
`docs/workers/reports/wt-w4.md`:
- Done or Blocked per part.
- Bit-identity, the alias results, the short CPU.
- What would port to Faust.
- What needs Chrome or the user's ear.
