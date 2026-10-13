# Task W2: the Wavetable upgrade, phase 2: LFOs per voice with drawable shapes. Terra `high`, clone `../cs-wt-w2`

The user (2026-10-13): "start wavetable W2" (the Serum/Vital upgrade; W1 merged: envelopes 3/4, filter 2). Read the research
`docs/synth/research/serum-vital-wavetable-research-2026-10-12.md` §2 (what exists), §6.3 (the LFO design and names), §7 item 7
(the LFO editor) and **§8 W2 (scope and acceptance)**; LABS §72, §86, §108 (W1); `CLAUDE.md`; `docs/workers/rules.txt`;
`packages/synth/src/engine/wavetable.ts` and `wtmod.ts` (W1); `packages/synth/src/shape.ts` (`curveAt`, the painted-shape model);
the face `packages/plugin-ui/src/instruments/wavetable/`; `apps/web/src/pages/Synth/wavetable.ts` (`setTableCommand`: how node
`data` is written as ONE `update` command on the channel's instrument patch: use the same pattern for shapes, no schema change).
**Licences:** Vital is GPL-3.0: do not read or port its source; Serum is closed: features only.

## The task (research §8 W2)
1. **LFOs 3 and 4** (`lfo3_*`, `lfo4_*`) with the existing members (`shape`, `rate`, `sync`, `beats`, `phase`, `retrigger`), per
   voice, as matrix sources (append to the sources list; never reorder).
2. **New members for all four LFOs** (append only): `lfoN_mode` (free, trig, env), `lfoN_rise`, `lfoN_delay`, `lfoN_smooth`,
   `lfoN_loop` (for env mode). Old songs: `lfoN_retrigger` keeps working (free = off, trig = note); **bit-identical** for the old
   five shapes and modes (test against the current build).
3. **Drawable shapes:** `shape` index 5 = "drawn": a one-cycle curve stored in node `data.lfo<N>Shape` (points and per-point curves,
   the `shape.ts` model on a 0..1 phase axis), compiled to a 1024-entry table in the engine when it changes (`lfoshape.ts`), read by
   phase with linear interpolation; a `setLfoShapeCommand` beside `setTableCommand` (one undo step). Sync divisions include dotted and
   triplet (the shared table); an "anchor" option locks the phase to the song bar through the host `beat` write (add `wavetable` to
   `BEAT_SYNCED`? No: that set is the coordinator's file. Instead, if you need it, write in your report exactly what to add; the
   coordinator will add it).
4. **The LFO editor** in the face's LFOs tab: a grid editor (pen, snap, stepper with Shift, a small presets menu: sine, triangle,
   saw, square, ramp up/down, a "wobble" and a "pluck" curve), loop, plus mode/rise/delay/smooth controls; draws the live phase (the
   voice feed already exists, LABS §101). Only real controls, the kit, SAG ids.
5. **Acceptance** (research W2): old retrigger mapping bit-identical; env mode runs one cycle then holds; rise reaches full depth at
   the set time within 1 sample; a drawn shape equals `curveAt` at 64 points within a small tolerance; delay holds zero until it
   ends; offline render equals live (determinism, no wall-clock); 60 s extremes finite. CPU: the same-session old-vs-new bench
   (`node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5` cannot finish in your 30 s sandbox: run the short
   one and say so; the coordinator runs the full one). Three new Sounds (a half-time drawn wobble on cutoff, a one-shot "kick drop" on
   pitch in env mode, a rise-in pad), auditioned soloed and measured (renders go to `auditions/` in your clone).

## Rules
Only `../cs-wt-w2` (branch `codex/wt-w2`). Files you own: `wavetable.ts`, `wtmod.ts`, a new `lfoshape.ts`, the wavetable
descriptor and its tests, `apps/web/src/pages/Synth/wavetable.ts` (the shape command), the wavetable face folder and layout, new
Sounds, an audition script, a new LABS section at the end, `docs/workers/reports/wt-w2.md`. Never the schema, `commands.ts`,
`validate.ts`, `events.ts`, other engine units, other modules. No browser, no network, no spend. Gates: typecheck, focused tests
(`packages/synth/test/wavetable*`, `packages/plugin-ui`, the wavetable face, sounds and table tests in `apps/web/src/pages/Synth/`),
`npm run build`, the licence audit; regenerate SAG then the surface graph at the end. Never the whole suite, never `flock`, nothing
left running. Commits: list them ("Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>").

## Report
Done/Blocked per part; bit-identity; acceptance numbers; short-run CPU; Sound loudness; what needs Chrome or the user's ear.
