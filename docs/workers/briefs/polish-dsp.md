# Task: Polish, a "make the mix pop" master plugin in Faust, plus a shared true-peak limiter. Sol `high`, clone `../cs-polish-dsp`

The user, 2026-10-13: "Polish, tune by ear, add it to the next wave". The idea is the effect FL Studio's Soundgoodizer has on a master, built our own way. **No Image-Line names anywhere** (module, descriptor, UI, comments meant for users), and no preset values copied.

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-polish-dsp` (branch `codex/polish-dsp`). Codex cannot commit: leave the work uncommitted and list the
commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- CLAUDE.md, in particular "Faust first for all sound math", the Faust wasm gotcha (`sq()`; the JS-import allow-list), the module CPU rule (phone units against Pro EQ 0.1.0), and the licence rules.
- **The research `docs/synth/research/soundgoodizer-research-2026-10-13.md` (all of it).**
- `docs/synth/plans/oracle-2026-10-13.md`, the "Polish track" section.
- The Faust sources:
  - `packages/synth-dsp/dsp/promb.dsp`: the 3-band up/down structure, the all-pass dry, the OTT macros. Reuse its ideas; **never change promb**.
  - `limiter.dsp`: its look-ahead, input drive, and the note about inter-sample peaks.
  - `dyn.lib`, `xover.lib`, `drive.lib`, `driveos.lib`.
- The build: `packages/synth-dsp/scripts/{build,facts,licence,measure}.ts` and an existing FX-wave module's tests and audition script (e.g. `progate`, `promb`).
- LABS §97, §102, §105.

## The task
1. **`packages/synth-dsp/dsp/truepeak.lib`** (prefix `tp_`): a true-peak detector and a look-ahead true-peak limiter. Oversample the detection 4×, the BS.1770 approach, with your own polyphase FIR; document the filter. Expose a stereo-linked gain computer with release.
2. **The Limiter's true-peak mode:** a new parameter `true_peak` (0/1, default 0), appended so existing IDs don't change.
   - With it off, the output stays **bit-identical** to the current build. Test it against a golden captured before you edit.
   - With it on, the output true peak stays at or below the ceiling. Declare the latency the true-peak path adds, or document why it's constant.
3. **`packages/synth-dsp/dsp/polish.dsp`**, module `polish` (0.1.0, effect, master use). Signal flow:
   1. Input trim.
   2. Optional 20 Hz low cut.
   3. LR4 three-band split (`xover.lib`; defaults 120 Hz and 2.5 kHz).
   4. Per band: downward and upward gain computer with a soft knee (`dyn.lib`), makeup, and ADAA saturation (`drive.lib`).
   5. Sum.
   6. Stereo stage: mono below `low_mono_hz` (default 120); mid width (`mid_width`, 0..2, default 1).
   7. A gentle glue compressor (about 2:1, slow).
   8. The true-peak limiter (`truepeak.lib`), ceiling −1 dBTP.
   9. Out.

   The dry path goes through the **same all-pass network** as the wet (`promb`'s trick), blended by Amount.
   - **`amount` (0..1) is a macro, not a plain blend.** It scales the mix and the depth of every character setting together, so Amount 0 is a **bit-exact null** (test it).
   - **`character`** 0..3: Tight, Warm, Dense, Clean. These are our own starting settings (research §5). The user tunes them by ear later, so keep each character's constants in one table at the top of the file.
   - **`auto_gain`** (0/1, default 1): loudness compensation, so the processed output's short-term level matches the input's. The compensation is smoothed, with no pumping. Without it, "louder sounds better" decides every comparison.
   - **Advanced parameters:** crossovers, per-band threshold, ratio, up-ratio, attack, release, drive and drive type, `low_mono_hz`, `mid_width`, glue ratio, ceiling, `oversample` (Eco 1× / HQ 2×, via `driveos.lib`).
   - A hidden `reduction` meter, plus hidden per-band gain-reduction meters for the face.
   - Name every parameter as its plugin ID for good: append only.
4. **Registration** (follow the FX-wave modules):
   - the descriptor through the build, with `scripts/facts.ts` `PORTS`, `IMPORT_ALLOW` and `LATENCY_PROBE`;
   - the licence record;
   - CPU measured against Pro EQ 0.1.0 in phone units, with other descriptors restored;
   - 6–8 factory presets in `apps/web/public/presets/polish/` plus the index ("Master gentle", "Psy master", "Bright pop", "Warm glue", …);
   - the effect catalogue entry.

   **The face is the Sonnet lane's work:** add only an AutoFace manifest line and a placeholder layout that places every parameter, so the gates pass.
5. **Tests** (`packages/synth-dsp/test/polish.test.ts`, `limiter-truepeak.test.ts`):
   - Amount 0 is a null.
   - True peak stays below the ceiling on a +12 dB burst and on a clipped sine.
   - The mono sum below 120 Hz loses ≤ 1 dB.
   - No NaN or denormals over 60 s of silence and of full-scale noise.
   - auto_gain keeps the short-term level within ±1 dB of the input on pink noise.
   - Changing the character never clicks (the parameter glides).
   - The latency probe equals the descriptor.
   - The limiter with `true_peak` off is bit-identical.

   Never pin measured levels.
6. **Auditions** (`scripts/audition-polish.ts`): a psytrance master render through each character at Amount 0.5 and 1, **loudness-matched** to the dry render (state the LUFS), plus the dry render, in `auditions/polish/`.

## Rules
- **Files you own:**
  - `packages/synth-dsp/dsp/{truepeak.lib,polish.dsp,limiter.dsp}`;
  - the polish and limiter descriptors;
  - the `facts.ts` entries for polish and the limiter;
  - the licence record lines;
  - `apps/web/public/presets/polish/**`;
  - the catalogue line;
  - an AutoFace manifest line and a placeholder layout entry for `polish`;
  - tests and the audition script;
  - a new LABS section at the end;
  - `docs/workers/reports/polish-dsp.md`.
- **Never:** `promb.dsp`, the schema, `commands.ts`, `validate.ts`, other modules.
- **Licences:** no GPL Faust functions (the research lists them), and no LSP, Calf, Zam, x42 or Vital code. Airwindows (MIT) only with attribution in the file header.
- No browser, no network, no spend.

## Gates
- `npm run typecheck`.
- `npm run build -w packages/synth-dsp -- polish --no-measure`, then `-- limiter --no-measure`.
- Focused tests: `packages/synth-dsp/test/{polish,limiter*}.test.ts`, `packages/plugin-ui`, the preset tests, `test/boundaries.test.ts`.
- `npm run build` and the licence audit.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/polish-dsp.md`:
- Done or Blocked per part, the commits, gate numbers.
- CPU (Eco and HQ) and latency.
- The audition LUFS table.
- What needs the user's ear: the four characters, tuned by ear.
