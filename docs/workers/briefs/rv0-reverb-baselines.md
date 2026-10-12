# Task: RV0, the reverb baselines for Space 3D (measure and render; nothing ships). Terra `xhigh`, clone `../cs-rv0`

You are a DSP research worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-rv0` (branch `codex/rv0`).
- **Commits:** Codex can't commit: leave the work uncommitted and list the commits you would make ("Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

## Why

The user asked for "a pro 3D reverb, high quality, open source". The research (`docs/synth/research/space3d-reverb-2026-10-12.md`) recommends our own FDN with image-source early reflections (RV1–RV4). Before we write it, RV0 measures what permissive reverbs already give through **our** pipeline: their CPU in phone units, and how they sound on a psy loop. RV1 then has a bar to beat, and the user has a reference for their ear.

## Read only this

- `docs/synth/research/space3d-reverb-2026-10-12.md`: the licence table and the staged build.
- The plan's RV track: `docs/synth/plans/wavetable-psyfx-2026-10-12.md`, Track RV.
- **What we already ship:**
  - `packages/synth-dsp/dsp/space.dsp` (built on Faust `re.jpverb`, MIT);
  - `dsp/zita.dsp` (Faust `zita_rev1`; read its header and LABS §25 on its licence);
  - `dsp/room.dsp`.
  - These three are baselines too: measure them, don't change them.
- **Build, facts, licence and CPU:** `packages/synth-dsp/scripts/build.ts`, `scripts/facts.ts`, `scripts/licence.ts` (it reads every Faust library function's licence), `scripts/measure.ts` and `scripts/bench-modules.ts`.
- **CPU in phone units** (`CLAUDE.md`): measure the module and `proeq` on this PC, then write `new_pc × 4.335 / proeq_pc`. Log the PC numbers too.
- **Auditions:** see an existing `packages/synth-dsp/scripts/audition-*.ts` (for example `audition-a3b.ts`, which auditioned Space against Zita).

## The task

1. **Candidates**, as spike modules: `dsp/rv-greyhole.dsp`, `dsp/rv-supermassive.dsp`, and one more permissive one you judge worth it (`dattorro_rev` or `fdnrev0`, STK-4.3).
   - First confirm each function exists in the Faust libraries the build uses (inside `node_modules/@grame/faustwasm`), and that `licence.ts` ranks it permissive.
   - **Never `vital_rev` or `kb_rom_rev1`** (GPL-3.0).
   - Each module gets the same front parameters as Space where they mean the same (`predelay`, `decay`, `size`, `damp`, `wet`, `level`, `low_cut`), and is stereo in and out.
   - Build them so the measuring scripts can load them, but **don't register them anywhere a user sees:** no `addtrack`, no layouts, no manifest, no Sounds. Mark each descriptor or file as a spike in its header comment.
2. **Measure all six:** space, zita, room, plus your three.
   - CPU in phone units at 48 kHz;
   - the worst case at the largest size and decay;
   - latency;
   - denormals or NaN after 60 s of silence following a loud input (a tail decaying into silence must not spike the CPU).
3. **Renders for the user's ear**, soloed, into `../cs-rv0/auditions/` (not committed):
   - **Sources:** a 4-bar psy loop at 145 BPM: kick, bass and an FM or acid lead from the starter song, plus one dry lead stab with a 2-bar tail.
   - **Settings:** each reverb at two settings, "short room" (about 1.2 s) and "big psy space" (about 8 s). Use 100 % wet on a send, mixed back at −12 dB, so the comparison is fair.
   - **A bypassed reference** of each source.
   - Match the wet loudness across reverbs (±1 LU) so the user compares character, not level.
   - Report a table: file, integrated LUFS, RT60 estimate, the stereo correlation of the tail.
4. **`LABS.md`:** one new section.
   - The CPU table.
   - What each reverb does well or badly. **Listen with the numbers**: tail density (echo build-up), metallic ringing (spectral peaks in the tail), modulation chorusing, low-end mud.
   - The bar RV1 must beat.
   - Which code (if any) RV1 could start from, with its licence.

## Files you own

`packages/synth-dsp/dsp/rv-*.dsp`, their built outputs (spike only), `packages/synth-dsp/scripts/audition-rv0.ts` and a `scripts/bench-rv0.ts` if useful, and one `LABS.md` section.

## Gates

- `npm run typecheck` and `npm run build -w packages/synth-dsp`.
- `npx vitest run packages/synth-dsp`: existing tests stay green. Add a small test that each spike renders bounded with no NaN.
- The licence audit (`npm run studio -- licence-audit --profile sellable`) must still pass.
- Never the whole suite, never `flock`, no browser, no process left running.

## Report

- Parts 1–4: Done, Blocked or Cancelled.
- The commits.
- The CPU table and the audition table.
- Your recommendation for RV1 in three sentences.
- Cite `path:line`.
