# Task: the psychedelic Sound pack: bells, pads, plucks, lasers and psychedelic sounds on the engines we have. Sonnet, clone `../cs-sounds-psy`

You are a Sonnet sound-design and implementation worker on Creation Studio, a private web DAW for psytrance.
- **Where:** work only in `../cs-sounds-psy` (branch `claude/sounds-psy`, made from the presets lane's branch, so `make-sounds.mjs` and the audition scripts are there).
- **Commits:** commit after each part, ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push.
- **Gaps:** never stop the lane for one gap.

## What the user asked for

"bells, pads, plucks, lazers, psychedelick sounds, stuff like that": a real palette of different sounds, not variations of one.

## What you build with (no new DSP)

- **Five engines:** FM (`fm`, 3 operators with ratios, waves, feedback, envelopes, a pitch envelope, an LFO, unison), the Lite Synth (`litesynth`: two oscillators, a filter, an LFO, the tempo-locked envelope), Acid (`acid`), Psy Bass (`psybass`) and the Sample Synth (`samplesynth`).
- **Parameters:** in `apps/web/public/wam/<id>/descriptor.json`. Use only real names, within their ranges.
- **A Sound** (`packages/synth/src/schema/sound.ts`) carries the instrument's `params` and, optionally:
  - its own **`inserts`** chain: effects such as `delay`, `room`, `zita`, `space`, `vowel`, `profilter`, `proeq`, `comp`, `eq3`, `utility`, as a `Patch` like the existing Sounds with a chain in `apps/web/scripts/make-sounds.mjs`;
  - **`sends`**;
  - **`macros`**;
  - **`connections`**: cables, for example a modulator such as `lfo` or `random` in the instrument patch moving a parameter. See how `apply_sound` lands them: `packages/synth/src/commands.ts` near line 209.
  - **This is how psychedelic movement is made:** LFO and random cables on cutoff, FM depth, vowel or pan, with delay and reverb in the Sound.
- **The existing Sounds** in `apps/web/scripts/make-sounds.mjs` show the format and the house style: plain one-line descriptions, tags from use, no artist names.

## The task

**S1. About 36 new Sounds**, added to `make-sounds.mjs` (then run it):

| Group | Count | What |
|---|---|---|
| Bells | 6 | Mostly FM with inharmonic ratios: glass, tubular, music box, ritual bell, a detuned "psy bell" with delay, a dark gong |
| Pads | 6 | FM and Lite: a slowly breathing pad, a swirling pad (LFO on cutoff and pan), choir-ish (Vowel), a dark drone, a bright shimmer (reverb), an evolving texture with random |
| Plucks | 6 | Lite, FM and Acid: a short psy pluck, a resonant pluck with delay, a kalimba-like FM pluck, a glassy pluck, a muted pluck, a dotted-delay pluck |
| Lasers and zaps | 6 | FM's pitch envelope and Acid slides: a falling laser, a rising laser, a zap, a "pew" short shot, a long dive bomb, a bubble |
| Psychedelic | 12 | Moving, alien, trippy: a talking vowel lead, a gurgle (Acid plus Vowel plus a random cable), a metallic warble (FM feedback plus LFO), a ring-like FM drone, a squelchy acid rise, a phase-y sweep (Pro Filter plus an LFO), "water drops", "alien chatter", a reverse-feel swell, a 1/16-gated stab, a wobble lead, a cosmic sweep with a long space reverb |

- Each Sound gets a plain `description` saying what it is and where it sits in a track.
- Tags for its group (bell, pad, pluck, laser, psychedelic, …).
- A sensible `level`: aim for −20 to −12 dBFS on its audition.

**S2. Auditions that let each sound be heard** (extend `apps/web/scripts/audition-sounds.ts`):
- Each Sound plays a **phrase fitting its group**, not the instrument's starter line:
  - bells: a sparse 4-note melody;
  - pads: two long chords;
  - plucks: a 1/16 arpeggio;
  - lasers: a hit every beat;
  - psychedelic: a rolling 1/16 line with some long notes.
- Replace that channel's notes in the template's pattern. 4 bars at 145 BPM, the track soloed.
- Render the new Sounds into `../cs-sounds-psy/sound-auditions/`; don't commit the WAVs.
- **Then measure them yourself before you finish** (the user found the last batch "all the same", so this is required):
  - every file's level (ffmpeg `ebur128` or the RMS);
  - each Sound's difference from the others in its group: the RMS of the sample difference against the group's average, or a spectral centroid and envelope comparison.
  - **Redo any Sound** that is silent, clipped, below −30 dBFS, or nearly identical to another in its group.
  - Report the table.

**S3. Tests:** the existing Sound tests pass (each file parses, the index matches); add one checking every new Sound's parameters exist and are within range.

## Files you own

`apps/web/scripts/make-sounds.mjs`, the Sounds it writes (`apps/web/public/sounds/**`), `apps/web/scripts/audition-sounds.ts`, and the tests for them.

## Gates

`npm run typecheck`, `npx vitest run apps/web/src/pages/Synth/sounds.test.tsx apps/web/src/pages/Synth/presets.test.ts packages/plugin-ui`, and `npm run build` at the end. Never the whole suite, never `flock`, no browser, and no process left running.

## Report

- S1–S3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The measured table (file, level, how different it is from its group).
- The audition folder's path.
