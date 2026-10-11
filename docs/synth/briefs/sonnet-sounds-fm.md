# Brief: Sonnet (second device): Lite Synth Sounds, then the FM synth

Read `CLAUDE.md` (or `AGENTS.md`), `HANDOFF.md`, `docs/archive/parallel-work.md`. Clone or pull `https://github.com/verbalogicproject-creator/creation-studio`, `npm install`, then branch `sonnet/sounds`, later `sonnet/fm` (from the latest `origin/master`). Push your branch after each finished step. **This device may not be a phone:** check `CLAUDE.md`'s environment section and use the heavy lock only if it exists here.

Context: the user is a psytrance producer; melodies need plain synths, not only Lyria and the Forge. Acid is the melody/pattern synth (their TD-3), **never a bass**; the bass is the Psy Bass. No artist names in Sound names or descriptions.

## 1. Lite Synth Sounds (no engine work)

The Lite Synth (`packages/synth-dsp/dsp/litesynth.dsp`, descriptor `apps/web/public/wam/litesynth/descriptor.json`) has only two factory Sounds (`apps/web/public/sounds/litesynth/`). Add about **12**, in four groups, each a `Sound` file (copy the shape of `lite-psy-stab.json`) plus an entry in `apps/web/public/sounds/index.json`:

- **Leads** (3): a bright saw lead with glide, a hollow square lead, a detuned supersaw-style lead (two detuned saws).
- **Plucks** (3): a short psy pluck that sits in 1/16s, a resonant pluck, a soft round pluck.
- **Pads** (3): a slow warm pad, a dark filtered pad, an evolving pad (slow LFO on cutoff).
- **Keys / arps** (3): a bell-ish key, an organ-ish key, a tight arp sound for 1/16 patterns at 145 BPM.

Rules: every Sound's `level` makes one note peak about **−8 dBFS** (LABS §53/§54; measure with an offline render, as `apps/web/scripts/acid-level.ts` does; never pin it in a test). Parameter values within the descriptor's ranges (`apps/server/test/sounds.test.ts` and `apps/web/src/pages/Synth/panels.test.ts` check Sounds). **Demo:** render a short phrase per Sound through the engine into one WAV with a spoken-order list, put it where the user can open it, and tell them the order.

## 2. The FM synth (`fm`)

*Settled with the user, 2026-10-07.* It has three operators plus feedback, with the Yamaha OPL wave set. It is also the future Wob's growl source (`docs/future/wob-synth-draft.md` step 4), so the voice lives in a shared library.

- **Files:**
  - the voice goes in `packages/synth-dsp/dsp/fm.lib`;
  - the instrument is `packages/synth-dsp/dsp/fm.dsp`, which imports it.
  
  First check that the build (`packages/synth-dsp/scripts/build.ts`, `licence.ts loadFaustLibs`) resolves a local `.lib`, and that the licence scanner records it as our code. If it doesn't, make the smallest build change and say so in the report.
- **The instrument:** polyphonic with 6 voices, like the Lite Synth (`declare options "[midi:on][nvoices:6]"`; see how the build reads `faustMeta`).
- **Operators:** C (the carrier), M1 and M2.
  - Each operator has `ratio` (0.5, then whole numbers 1–16), `fine` (−50..50 cents) and `wave`.
  - `wave` offers sine, half-sine, abs-sine and pulse-sine, the OPL set. Build them from one sine with cheap math, so there are no extra math imports.
- **Routing:** two M2 depth knobs and no algorithm switch.
  - `m1_index`: M1 → C, 0–10.
  - `m2_to_m1`: M2 → M1, 0–10. Turn it up for a stack.
  - `m2_to_c`: M2 → C, 0–10. Turn it up for parallel.
  - `feedback`: M2 into itself, 0–1.
  
  Every amount is a port, so a macro or shape can morph the routing live. Give each port honest units and scales: they decide how cables move it (`packages/synth/src/engine/convert.ts specOf`).
- **Envelopes:**
  - amp ADSR;
  - one ADSR for each modulator's depth (`m1_a/d/s/r`, `m2_a/d/s/r`), so plucks and bells can have a bright start and decay to a soft tail.
- **Voice extras:**
  - **Pitch envelope:** `p_amount` (−48..48 semitones) and `p_decay`, for zaps, blips and laser plucks.
  - **Mono / legato:** `mono` (off/on) and `glide`. In mono mode one voice plays, and it glides only between overlapping notes.
    - Copy how the engine already does slides: `EngineEvent.slide`, used by Acid (`nvoices:1`) and the Psy Bass (`psybass.dsp` header).
    - If mono mode in a 6-voice module needs an engine or schema change, stop and report it with your proposal. Do not edit `schema/**`, `commands.ts` or `validate.ts`.
  - **Unison:** `unison` (off/on), `detune` (cents) and `width`: two copies panned apart.
    - Faust computes the second copy even when it is off, so it costs on every voice.
  - **Key-scaling:** `keyscale` 0–1. Modulation depth falls as notes rise.
    - The anti-alias limit stays on regardless: effective index × min(1, k / f).
    - Test that a top note at full index stays clean-ish: aliased energy below a bound, with no pinned number.
  - `vel_index` (velocity → brightness), a gentle low-pass `tone`, and `level` `[unit:dB]`.
- **Registrations:**
  - `IMPORT_ALLOW["fm"]` in `packages/synth-dsp/scripts/facts.ts`, each import with its control-rate reason;
  - `fm` in both lists in `packages/synth-dsp/test/facts.test.ts`;
  - a layout map in `apps/web/src/pages/Synth/layouts.ts` with plates for Operators, Routing, Envelopes, Pitch, Voice, and every visible parameter placed;
  - the add-track entry in `apps/web/src/pages/Synth/addtrack.ts` (the `TrackModule` union and `TRACK_DB`, set so a new FM track peaks about −8 dBFS);
  - the instrument panel.
  
  **No schema change is needed.** If you think one is, stop and report.
- **Faust rules:**
  - use `sq()` for any repeated multiplication (otherwise you get a per-sample `powf`);
  - the build fails on a math import that is not allowed.
- **Sounds** go in `apps/web/public/sounds/fm/`. Make 8 factory Sounds, two per group, each peaking about −8 dBFS:
  - **Plucks and blips:** a glassy psy pluck for 1/16 patterns; a percussive blip using the pitch envelope.
  - **Leads:** a metallic lead (stack, feedback); a wide mono lead with glide and unison.
  - **Bells and keys:** an FM bell; an electric-piano key.
  - **Pads and atmos:** a soft evolving pad (slow modulator envelopes); a dark atmosphere using half-sine or pulse-sine waves.
  
  Add a ninth, a growly mid "test" Sound for the future Wob. Name it "test" and do not add it as a factory bass.
- **Pass line:**
  - under **2.5% of a phone core per voice**, unison included, by `packages/synth-dsp/scripts/measure.ts`. If it misses, report the number with and without unison, and stop: whether unison stays is the user's call;
  - live and offline output bit-identical (an engine test, as for the other instruments);
  - the licence audit (`studio licence-audit --profile sellable`) passes;
  - `npm run typecheck`, `npm run build` and `npm test` pass.
- **Demo:** a 4-bar 145 BPM phrase per Sound, rendered through the engine. Tell the user where it is and the order of the Sounds.

## Report at the end of each task

What you built, the measured CPU, what is unverified, any file you had to touch outside this list, and a LABS finding under `## NN.` Push the branch; do not merge to `master`.
