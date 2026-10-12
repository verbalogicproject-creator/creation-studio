# Task: FX4, about 40 Psy FX Sounds, auditioned soloed and measured. Sol `high`, clone `../cs-fx4`

You are a sound-design and implementation worker on Creation Studio, a private web DAW for psytrance. **Follow the format, house style, audition rules and measurement rules of `docs/workers/briefs/sounds-psy-pack.md` exactly** (read it first); this brief changes the engine and the groups.
- **Where:** only `../cs-fx4` (branch `codex/fx4`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The engine

`psyfx` (descriptor `apps/web/public/wam/psyfx/descriptor.json`; LABS §73 and §83): modes Riser, Downlifter, Zap, Impact, Texture with `length` (bars) or `zap_ms`; sources (white, pink, crackle with density, tone with shape, ring by ratio or Hz, a sub with drop and decay); per-note curves for pitch, filter, level, pan and FX depth (start, end, bend); the multimode filter; the five-stage effects chain (phaser, flanger, chorus, shifter, comb or vox); two LFOs; four mod slots, whose sources include the **step sequencer** (FX2: `seq_on`, `seq_steps`, `seq_rate`, `seq_swing`, the pattern in node `data.seq` with lanes pitch, filter, gate, fx and prob; read `packages/synth/src/engine/psyfxseq.ts` and FX2's report in `docs/workers/reports/fx2.md` for the exact shape a Sound must carry).

## The groups (about 40)

| Group | Count | What |
|---|---|---|
| Risers | 8 | 4, 8 and 16 bars: white-noise sweep, pitched tone riser, ring riser, phaser riser, a sequenced riser (the sequencer's filter lane stepping up), a vox riser, a tension riser with sub, a short 1-bar snare-like riser |
| Downlifters | 6 | noise fall, pitch dive, filter close with flanger, a sequenced fall, a long cosmic exhale, a reverse-feel downlifter |
| Zaps and lasers | 8 | short zap, laser fall, laser rise, pew, a sequenced laser burst (gate lane), ring zap, bubble, a stereo ping-pong zap |
| Impacts | 6 | sub drop impact, noise crash, metallic hit (ring and comb), a cinematic boom, a short tight impact, a reverse-swell into impact |
| Textures and psychedelic | 12 | gurgle, alien chatter (random on vox and pitch), water drops, cosmic sweep, a stepping sequenced texture (pitch lane), a swirling flanger bed, a crackle field, a talking comb, a laser rain, a breathing noise pad, a glitch stutter (gate lane at 1/32 with chance), a wind |

Each Sound: real parameter names within range, a `data.seq` only where the sequencer is used (valid per FX2's parser), a plain one-line `description`, group tags, a `level` so its audition sits between −20 and −12 dBFS.

## Auditions and measurement

As in the psy pack brief, with phrases for this engine: risers and downlifters play one note across their length, ending on a kick at the drop; zaps and lasers a hit every beat; impacts one hit per bar; textures a held note for 4 bars. 145 BPM, the track soloed (the kick only for the riser and impact phrases), rendered to `../cs-fx4/sound-auditions/` (not committed), then measured: loudness, and difference from the rest of the group. Redo any Sound that is silent, clipped, below −30 dBFS or nearly identical to another in its group. Report the table. Leave the final WAVs and a bypass reference (the init patch on the same phrase) in `../cs-fx4/sound-auditions/final/` for the coordinator to send on.

## Files you own

The Psy FX section of `apps/web/scripts/make-sounds.mjs` (another lane is adding a Wavetable section to the same file: add yours as a separate block and function, never edit theirs), the Sounds it writes (`apps/web/public/sounds/**`), the Psy FX phrases in `apps/web/scripts/audition-sounds.ts`, and their tests.

## Rules and gates

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**`; no network, no spend. `npm run typecheck`; `npx vitest run apps/web/src/pages/Synth/sounds.test.tsx packages/synth/test/sound*.test.ts packages/synth/test/psyfxseq.test.ts`; `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` once at the end. Never the whole suite, never `flock`, no browser, nothing left running.
