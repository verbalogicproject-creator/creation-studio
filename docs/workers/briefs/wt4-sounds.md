# Task: WT4, about 30 Wavetable Sounds, auditioned soloed and measured. Sonnet, clone `../cs-wt4`

You are a Sonnet sound-design and implementation worker on Creation Studio, a private web DAW for psytrance. **Follow the format, house style, audition rules and measurement rules of `docs/workers/briefs/sounds-psy-pack.md` exactly** (read it first); this brief changes only the engine and the groups.
- **Where:** only `../cs-wt4` (branch `claude/wt4`). **Commit** after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push. Never stop the lane for one gap.

## The engine

`wavetable` (descriptor `apps/web/public/wam/wavetable/descriptor.json`; LABS §72 and the WT1 and WT2 sections): two table oscillators (position, warp: bend, sync, PWM, mirror, FM from osc 2, quantise), sub, noise, unison, the shared multimode filter, two envelopes, two LFOs, an eight-slot mod matrix, glide and mono, macros. Each oscillator's table is node data `data.table` (`wt:<pack>/<name>`, the shipped tables in `apps/web/public/wavetables/`; list them, use real ids only). Movement: route LFOs and the mod envelope to position and warp in the matrix, and cables from `lfo`/`random` modulators as in the psy pack.

## The groups (about 30)

| Group | Count | What |
|---|---|---|
| Leads | 6 | psy lead (moving position), screaming sync lead, vowel-table talker, detuned supersaw-style, glassy digital lead, mono glide lead |
| Pads | 6 | morphing pad (slow position sweep), harmonic-sweep pad, dark drone, shimmer, evolving texture with random, breathing formant pad |
| Plucks and keys | 5 | psy pluck, digital pluck with delay, metallic key, glass mallet, short stab |
| Basses | 5 | growl seed bass (mono, glide), reese-style unison bass, sub plus table bass, warp-bend bass, rolling psy bass in the 1/16 style (low, short; level per Sound) |
| Psychedelic | 8 | talking table (vowel tables with an LFO on position), table scanner, alien chatter (random on position and warp), sync sweep, FM warble, bit-crushed quantise drift, swirling stereo spread, a riser made by the mod envelope |

Each Sound: real parameter names within range, its `data.table` refs, a plain one-line `description`, group tags, a `level` so its audition sits between −20 and −12 dBFS.

## Auditions and measurement

Exactly as in the psy pack brief: a group phrase (leads: a 1/16 riff with long notes; pads: two long chords; plucks: a 1/16 arpeggio; basses: the rolling 1/16 off-beat line under the kick, the kick soloed with it only for basses; psychedelic: a rolling line with long notes), 4 bars at 145 BPM, the track soloed, rendered to `../cs-wt4/sound-auditions/` (not committed), then measured: loudness, and difference from the rest of the group (RMS against the group average or spectral centroid and envelope). Redo any Sound that is silent, clipped, below −30 dBFS or nearly identical to another in its group. Report the table. Copy the final WAVs to `~/Downloads/wt4-wavetable-sounds/` for the user's ear, with a bypass reference (the bare init patch on the same phrase).

## Files you own

`apps/web/scripts/make-sounds.mjs` (the wavetable section), the Sounds it writes (`apps/web/public/sounds/**`), `apps/web/scripts/audition-sounds.ts`, and their tests (every new Sound's parameters exist and are in range; its table refs exist).

## Rules and gates

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**` (WT3 is there); no network, no spend. `npm run typecheck`; `npx vitest run apps/web/src/pages/Synth/sounds.test.tsx packages/synth/test/sound*.test.ts`; `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` once at the end (new Sounds are graph nodes). Never the whole suite, never `flock`, no browser, nothing left running.
