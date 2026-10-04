# Brief: Sonnet (second device): Lite Synth Sounds, then the FM synth

Read `CLAUDE.md` (or `AGENTS.md`), `HANDOFF.md`, `parallel-work.md`. Clone or pull `https://github.com/verbalogicproject-creator/creation-studio`, `npm install`, then branch `sonnet/sounds`, later `sonnet/fm` (from the latest `origin/master`). Push your branch after each finished step. **This device may not be a phone:** check `CLAUDE.md`'s environment section and use the heavy lock only if it exists here.

Context: the user is a psytrance producer; melodies need plain synths, not only Lyria and the Forge. Acid is the melody/pattern synth (their TD-3), **never a bass**; the bass is the Psy Bass. No artist names in Sound names or descriptions.

## 1. Lite Synth Sounds (no engine work)

The Lite Synth (`packages/synth-dsp/dsp/litesynth.dsp`, descriptor `apps/web/public/wam/litesynth/descriptor.json`) has only two factory Sounds (`apps/web/public/sounds/litesynth/`). Add about **12**, in four groups, each a `Sound` file (copy the shape of `lite-psy-stab.json`) plus an entry in `apps/web/public/sounds/index.json`:

- **Leads** (3): a bright saw lead with glide, a hollow square lead, a detuned supersaw-style lead (two detuned saws).
- **Plucks** (3): a short psy pluck that sits in 1/16s, a resonant pluck, a soft round pluck.
- **Pads** (3): a slow warm pad, a dark filtered pad, an evolving pad (slow LFO on cutoff).
- **Keys / arps** (3): a bell-ish key, an organ-ish key, a tight arp sound for 1/16 patterns at 145 BPM.

Rules: every Sound's `level` makes one note peak about **−8 dBFS** (LABS §53/§54; measure with an offline render, as `apps/web/scripts/acid-level.ts` does; never pin it in a test). Parameter values within the descriptor's ranges (`apps/server/test/sounds.test.ts` and `apps/web/src/pages/Synth/panels.test.ts` check Sounds). **Demo:** render a short phrase per Sound through the engine into one WAV with a spoken-order list, put it where the user can open it, and tell them the order.

## 2. The FM synth (`fm`)

Also the future Wob's growl source (`docs/future/wob-synth-draft.md` step 4), so build it clean and small.

- **Module** `packages/synth-dsp/dsp/fm.dsp`, instrument, polyphonic (6 voices, as the Lite Synth; see how `litesynth.dsp` declares voices and how the build reads `faustMeta`).
- **Voice:** two operators (modulator → carrier) plus **modulator feedback**. Ports: `ratio` (modulator : carrier, whole numbers 0.5, 1–8, with `fine` −50..50 cents), `index` 0–10 (modulation depth), its own **index envelope** (`i_attack`, `i_decay`, `i_sustain`, `i_release`), `feedback` 0–1, `vel_index` 0–1 (velocity → brightness), amp ADSR, `glide`, a gentle low-pass `tone` to tame aliasing, `level` `[unit:dB]`. Units and log scales honest (they decide how cables move them: `packages/synth/src/engine/convert.ts specOf`).
- **Aliasing:** high index at high notes aliases; limit the effective index by pitch (index × min(1, k / f)) and test that a top note at full index stays clean-ish (energy above 20 kHz equivalent folded below a bound; no pinned numbers).
- **Registrations:** `IMPORT_ALLOW["fm"]` in `packages/synth-dsp/scripts/facts.ts` (each with its control-rate reason), `fm` in both lists in `packages/synth-dsp/test/facts.test.ts`, a layout map in `apps/web/src/pages/Synth/layouts.ts` (every visible parameter placed), the add-track entry in `apps/web/src/pages/Synth/addtrack.ts` (`TrackModule` union, `TRACK_DB`, set so a new FM track peaks about −8 dBFS), the instrument panel. **No schema change is needed**; if you think one is, stop and report.
- **Faust rules:** use `sq()` for any repeated multiplication (otherwise a per-sample `powf`); the build fails on a math import not allowed.
- **Sounds** (8, `apps/web/public/sounds/fm/`): an FM bell, an electric-piano key, a glassy psy pluck, a metallic lead, a soft FM pad, a growly mid bass for the future Wob tests (named "test", not a factory bass), a percussive blip for 1/16 patterns, a bright arp.
- **Pass line:** under 1.5% of a phone core per voice by `packages/synth-dsp/scripts/measure.ts`; bit-identical live/offline (an engine test as for other instruments); licence audit (`studio licence-audit --profile sellable`) passes; `npm run typecheck`, `npm run build`, `npm test` pass.
- **Demo:** a 4-bar 145 BPM phrase per Sound rendered through the engine; tell the user where and in which order.

## Report at the end of each task

What you built, the measured CPU, what is unverified, any file you had to touch outside this list, and a LABS finding under `## NN.` Push the branch; do not merge to `master`.
