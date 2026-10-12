# Continue FX1 after an interruption

Your previous run on this brief stopped early (the model service was at capacity). It left `packages/synth-dsp/dsp/psyfx.dsp` and `psyfx.lib` uncommitted in this clone. Do **not** start over: read them, keep what is sound, finish every part of the brief below, run its gates, and write its report.

# Task: FX1, the Psy FX instrument (`psyfx`): risers, downlifters, zaps, impacts and textures. Sol `high`, clone `../cs-fx1`

You are a DSP implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-fx1` (branch `codex/fx1`).
- **Commits:** Codex can't commit: leave the work uncommitted and list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap. Note it in the report and go on (`docs/workers/rules.txt` rule 12).

## What the user asked for

"Psy FX: … it will need crazy filter, phaser, flanger, chorus, vox, FX and macro modulation. All high quality." An instrument that makes the FX layer of a psytrance track:
- risers and downlifters over 1 to 16 bars;
- zaps and lasers;
- impacts with a sub drop;
- moving textures (gurgles, alien chatter, water, cosmic sweeps).

## Read only this

- `docs/synth/plans/wavetable-psyfx-2026-10-12.md`: the FX track and the FX1 row.
- **FX0's libraries, which you build on (already merged):**
  - `packages/synth-dsp/dsp/modfx.lib`: phaser, flanger, chorus, comb, ring, shifter, the output helper and the sync values at its top;
  - `dsp/mfilter.lib`: the multimode filter;
  - `dsp/vowel.lib`;
  - see how `dsp/phaser.dsp` and `dsp/shifter.dsp` import them. The build inlines a `.lib` where a `.dsp` imports it.
- **An instrument in Faust:** `dsp/fm.dsp`.
  - Voice model: `[midi:on][nvoices:…]`, `freq` / `gain` / `gate`, `snap = gate > gate'`.
  - Its envelopes in `dsp/fm.lib`.
- **The host-written tempo:** `dsp/psybass.dsp`'s header (`bpm` is written by the host and hidden from the UI). `packages/synth/src/engine/events.ts` `TEMPO_SYNCED` lists the modules that get it: add `psyfx`.
- **Build and facts:** `packages/synth-dsp/scripts/build.ts`, `scripts/facts.ts` (`PORTS`, `IMPORT_ALLOW`), `scripts/licence.ts`, `scripts/bench-modules.ts` (CPU).
- **The Faust gotchas (`CLAUDE.md`):**
  - `x*x` compiles to a JS `powf` per sample: use `sq()`;
  - the build fails on JS math imports not on its allow-list;
  - every continuous control glides about 10 ms;
  - no denormals or NaN at any extreme.
- **Where an instrument is registered** (copy the `fm` entries):
  - `apps/web/src/pages/Synth/addtrack.ts`: the `TrackModule` union, the module list with a plain blurb, `TRACK_DB`, and a starter pattern. For psyfx, one long note so a riser plays at once.
  - `packages/plugin-ui/src/layouts/instruments.ts` and the `LAYOUTS` map: every parameter placed, or marked hidden.
  - `packages/plugin-ui/src/manifest.ts`: `auto("psyfx", …, TINTS.instrument)`.
  - `packages/plugin-ui/src/gates.ts`: add `psyfx` to `PRESETS_NOT_YET` (presets and Sounds come in FX4).

## The design (fixed; parameter names are plugin IDs, never renamed after shipping)

**Sources (mixable levels):**
- noise: white, pink and crackle (sparse random impulses, with a density control);
- a tone oscillator: shape from sine to triangle to saw, plus pitch from the note;
- a ring modulator: the tone times a second sine at a ratio or a fixed Hz, with its own level;
- a sub sine for impacts.
- The wavetable oscillator is **not** in FX1: it joins later, once the wavetable engine is merged.

**The sweep curves** run per voice from note-on. Each has a `start` value, an `end` value and a `bend` (−1 to 1: exponential, linear or logarithmic):
- pitch, in semitones from the note (±48);
- filter cutoff;
- level;
- pan;
- FX depth, which drives the FX chain's amounts together.

**The time base (`mode`):**

| Mode | Time base |
|---|---|
| Riser and Downlifter | One shot over `length`: 1/16 to 16 bars, in beats from the host `bpm`. Same engine; the mode only flips the default direction of the curves, so a Sound can also set them freely |
| Zap | One shot over `zap_ms` (5 to 2000 ms) |
| Impact | One shot over `zap_ms`, plus the sub's own fast pitch drop (`sub_drop` semitones) and a noise burst |
| Texture | The curves loop as a triangle over `length` while the note is held |

- **When the note ends early,** the voice releases with `release` from wherever it is.
- **Nothing clicks:** the curve outputs are continuous at retrigger, starting from the current value over a few ms, as Psy Bass does.

**The filter:** `mfilter.lib`'s modes (LP, HP, BP, notch, peak, ladder, comb, vox), resonance, drive, and keytrack off or on.

**The FX chain, in fixed order:**
1. phaser;
2. flanger;
3. chorus;
4. shifter;
5. comb or vox (from the libs).

Each stage has its own amount, scaled by the FX-depth curve. Each stage is exactly bypassed at amount 0, so it costs no CPU when off if Faust allows it; otherwise it is muted cleanly. Then come width and output level.

**Modulation:**
- two LFOs (rate free or synced with modfx's sync values; shapes sine, triangle, saw, square, sample-and-hold);
- **a 4-slot mod matrix as parameters:**
  - sources: LFO 1, LFO 2, velocity, the sweep's own progress (0 to 1), random per note;
  - destinations: pitch, cutoff, resonance, FX depth, pan, level, ring frequency, noise density;
  - an amount from −1 to 1.
- The song's macros already exist at patch level, so you add none in DSP. Make sure the main parameters are cablable so macros and LFO cables can reach them.

**Voices:** 4. CPU target: the module under about 8 % of a phone core at 4 voices with every FX stage on. Measure it; if it is over, say which stage costs what.

## The task

1. **`packages/synth-dsp/dsp/psyfx.dsp`** (version 0.1.0) as designed, built with `npm run build -w packages/synth-dsp`, so `apps/web/public/wam/psyfx/` gets its descriptor and WASM. Add `facts.ts` entries.
2. **Registration** in the four places above. `TEMPO_SYNCED` gets `psyfx`.
3. **Tests** in `packages/synth-dsp/test/psyfx.test.ts`, through the offline engine like `test/modfx.test.ts`:
   - each mode renders bounded audio with no NaN at the parameter extremes;
   - a Riser's centroid rises over its length, and a Downlifter's falls;
   - `length` follows `bpm` (a 1-bar riser at 145 BPM ends where it should);
   - every FX amount at 0 equals the chain bypassed, within a tolerance;
   - a retrigger has no jump (a bounded sample delta).
   - Plus the plugin-ui layout and gates tests.
   - Never pin measured numbers.
4. **Auditions for the coordinator's ear:** a script `packages/synth-dsp/scripts/audition-psyfx.ts` that renders, soloed, at 145 BPM, into `../cs-fx1/auditions/` (not committed):
   - a 4-bar riser;
   - a 2-bar downlifter;
   - three zaps;
   - an impact;
   - an 8-bar texture.
   - Measure each file's level (aim −20 to −12 dBFS) and report the table.
5. **`LABS.md`:** one new section with the CPU (phone units, by the `CLAUDE.md` formula against `proeq`) and anything surprising.

## Files you own

- `packages/synth-dsp/dsp/psyfx.dsp` (and a `psyfx.lib` if it helps); the `facts.ts` entries; `apps/web/public/wam/psyfx/`.
- The registration lines in `addtrack.ts`, `layouts/instruments.ts`, `manifest.ts`, `gates.ts` and `events.ts`.
- The tests, the audition script, and one `LABS.md` section.
- **Don't change** `modfx.lib`, `mfilter.lib` or `vowel.lib`. If one needs a fix, describe it in the report: the four FX0 plugins' goldens depend on them.

## Gates

- `npm run typecheck`, `npm run build -w packages/synth-dsp`, and `npx vitest run packages/synth-dsp/test/psyfx.test.ts packages/plugin-ui apps/web/src/pages/Synth/defaults.test.ts apps/web/src/pages/Synth/litesynth.test.tsx`.
- `npm run build` once at the end, and the licence audit (`npm run studio -- licence-audit --profile sellable`).
- Never the whole suite, never `flock`, no browser, no process left running.

## Report

- Parts 1–5: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The parameter list (name, range, default) and the CPU.
- The audition table (file, level).
- Cite `path:line`.
