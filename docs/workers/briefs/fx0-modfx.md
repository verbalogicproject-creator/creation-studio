# Task: FX0, the psychedelic effects library and four new plugin effects (Phaser, Flanger, Chorus, Shifter), Terra `xhigh`, clone `../cs-fx0`

You are a DSP implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-fx0` (branch `codex/fx0`).
- **Commits:** Codex can't commit: leave the work uncommitted and list the commits you would make ("Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

The user wants "crazy filter, phaser, flanger, choros, vox, FX and macro modulation. all high quality", for a new Psy FX engine. You build the effects as a shared Faust library, plus four standalone plugin effects any track can use.

## Read only this

- `docs/synth/plans/wavetable-psyfx-2026-10-12.md`: the decisions table and the FX0 row.
- How a Faust module is built and checked:
  - `packages/synth-dsp/dsp/vowel.dsp` (an effect with formants) and `dsp/profilter.dsp` (a filter);
  - `dsp/fm.lib` (a shared `.lib`: this Faust has no cross-file import, so the build inlines a `.lib` where a `.dsp` imports it, `CLAUDE.md`);
  - `scripts/build.ts` and `scripts/facts.ts` (`PORTS`, `IMPORT_ALLOW`, the latency probe), and `scripts/licence.ts`.
- **The Faust gotchas (`CLAUDE.md`):**
  - any repeated multiplication (`x*x`) compiles to a JS `powf` call per sample: use the `sq()` helper;
  - the build fails on JS math imports not on its allow-list;
  - every continuous control glides about 10 ms, so nothing clicks (LABS §22).
- `packages/synth-dsp/test/utility-modules.test.ts`: how the DK2 utility modules were tested (golden renders, exactness at the ends).
- **The loose-ends gates a new module must pass:**
  - its parameters placed in a layout (`packages/plugin-ui/src/layouts/effects.ts` or `instruments.ts`, and the `LAYOUTS` map);
  - a `FACES` entry (`packages/plugin-ui/src/manifest.ts`, `auto(...)`);
  - `PRESETS_NOT_YET` in `packages/plugin-ui/src/gates.ts` (add your modules: presets come later).
- **Licences:** use a Faust standard library function only if its library file's header licence is permissive (MIT, STK-4.3, or LGPL with the Faust exception), and check by reading the header in the Faust libraries the build uses (under `node_modules/@grame/faustwasm`). Never use a GPL one (`compressors.lib` is GPL). Prefer writing our own.

## The task

**1. `dsp/modfx.lib`:**
- **Phaser:** 4 to 12 allpass stages, feedback (−0.95..0.95), LFO (rate, tempo sync, shape), stereo phase offset, center and range in Hz.
- **Flanger:** a modulated short delay, through-zero mode, feedback (positive or negative), stereo.
- **Chorus:** 2 to 4 voices with spread and a Juno-style "dimension" mode.
- **Comb:** feedforward and feedback, tuned by note or Hz.
- **Ring modulator:** a sine carrier, with a frequency or note and a mix.
- **Frequency shifter:** Hilbert allpass pairs, ± Hz, and feedback for barber-pole sweeps.
- **Vox:** reuse the Vowel's formant code (`vowel.dsp`) as a function; move it into a `.lib` if that is cleaner, without changing `vowel`'s sound (its golden must stay identical).
- **`dsp/mfilter.lib`**, the multimode "crazy" filter:
  - a zero-delay-feedback SVF (LP, HP, BP, notch, peak) with resonance and self-oscillation kept stable;
  - a 4-pole ladder;
  - comb, formant (vox) and phaser-as-filter modes;
  - drive before or after;
  - an FM input;
  - smooth mode switching with no click.

**2. Four plugin effects:** `phaser.dsp`, `flanger.dsp`, `chorus.dsp`, `shifter.dsp` (version 0.1.0), each with:
- tempo sync (the host-written `bpm`);
- mix;
- output level;
- sensible parameter names (never renamed after shipping);
- clean defaults that sound good on a psy lead.
- Build them (`npm run build -w packages/synth-dsp`) so `apps/web/public/wam/<id>/` gets descriptors and WASM.
- CPU: measured with `bench-modules.ts`, in phone units, logged in `LABS.md` as a new section.

**3. Tests** (`packages/synth-dsp/test/modfx.test.ts`, through the offline engine like `utility-modules.test.ts`):
- mix 0 is the dry signal;
- the feedback extremes stay bounded (no NaN or blow-up over 10 s);
- the frequency shifter at 0 Hz equals the input within a tolerance;
- a phaser of N stages shows N/2 notches (or the right count) in a white-noise render's spectrum;
- tempo sync follows `bpm`;
- the multimode filter switches mode without a click (bounded sample delta).
- Never pin measured numbers.

## Files you own

- `packages/synth-dsp/dsp/{modfx.lib, mfilter.lib, phaser.dsp, flanger.dsp, chorus.dsp, shifter.dsp}`, plus `vowel.dsp` (only to share its formant code, sound unchanged);
- `packages/synth-dsp/scripts/facts.ts` (entries for the new modules);
- their built files under `apps/web/public/wam/`;
- the layout, manifest and gates entries in `packages/plugin-ui/src/` for the four modules;
- `LABS.md` (one new section);
- the tests.

## Gates

- `npm run typecheck`, `npm run build -w packages/synth-dsp`, and `npx vitest run packages/synth-dsp packages/plugin-ui`.
- `npm run build` once at the end, and the licence audit (`npm run studio -- licence-audit --profile sellable`).
- Never the whole suite, never `flock`, no browser. Follow `docs/workers/rules.txt`.

## Report

- Parts 1–3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- Each new module's parameters and CPU (phone units).
- Which Faust library functions you used, and their licences.
- Cite `path:line`.
