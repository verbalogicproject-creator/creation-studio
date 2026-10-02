# Acid: the acid line synth (design draft, 2026-10-01)

Status: a draft from one question round with the user. Not scheduled; engine work for Worker A with listening rounds, after the light days.

## What it is for

The user's instrument for **psychedelic acid melodies and patterns**. Reference: their own Behringer TD-3. In their music it has nothing to do with bass; the bass stays the Psy Bass with its tempo-locked method. The goal is **the sound**, not a copy of the hardware's limits.

## Decisions (the user, 2026-10-01)

| Topic | Decision |
|---|---|
| What must be right | The squelch (resonance at the edge of screaming), the distortion, the knob ride, and **the shape of the modulation: envelopes (ADSR) on the sound**. "I'm after the sound." |
| Writing patterns | The piano roll and macros. No 303-style step view for now. |
| Distortion | Built in, with types to choose from. |
| Oscillator | A saw / square toggle. |
| The module built on 2026-10-01 | Coordinator's suggestion, to be confirmed: **rework it into this synth**, by ear, keeping the name Acid. One instrument, not two half-instruments. |

## What the current module has

`wave` (saw / square), `cutoff` 30 Hz – 8 kHz, `reso`, `env_mod`, one `decay` (0.2 – 2.5 s) on the filter, `accent`, `drive` (one knob, after the filter), `tune`, `level`. Our own ladder filter. Slide is fixed at about 60 ms. The user's verdict: it does not have the acid sound yet. Nothing in it was tuned by ear.

## What to add or change (proposal)

**Needed for the sound**

1. **The squelch, tuned by ear.** Resonance range and the filter's behaviour near self-oscillation, matched against reference recordings (see "Method").
2. **A real filter envelope:** attack, decay, sustain, release and amount, in place of the single decay; with the tempo-sync option the bass has (decay as a share of a 1/16), so a pattern's envelope follows the tempo.
3. **An amp envelope with its own shape** (the current one is a fixed gate with a soft tail): attack, decay, sustain, release.
4. **Distortion with types,** after the filter: a soft overdrive, a hard pedal-style distortion, a fuzz; one Drive knob, one Tone knob, level kept even as the drive rises.
5. **Slide time as a knob** (now fixed), and **accent** kept as it is (louder, wider sweep, build-up over accents in a row).
6. **A lead range:** an octave switch, the starting riff two octaves up, a low cut on the track by default.

**For playing it**

7. **Macros shipped with every Sound:** cutoff and resonance on an XY pad, envelope amount, decay and drive on knobs; the knob ride can be recorded into a shape.
8. **Sounds made in listening rounds,** not from arithmetic.

**Not now**

- A 303-style step view and a pattern generator (the user chose the piano roll).
- A second oscillator, a sub, unison: they move it away from the instrument.

## Method: reference, honest gaps, tasks

The user owns the reference. A few short recordings of the TD-3 with the knob positions written down (resonance low, mid and high; a cutoff sweep; distortion off and on; accents and slides) would let each listening round compare like with like, and let DSP measure what ears then judge (resonance peak height and width, the sweep's time, the distortion's harmonics).

## Recording the reference (after the move; the user, 2026-10-02)

The TD-3 cannot be recorded before the move. Until then the work goes by the user's ears alone: audition files from our module, judged against the sound they know. The guide below waits.

How: the TD-3's audio output straight into a recorder (an audio interface, or the phone through a line-in adapter). The TD-3's USB carries MIDI only, not sound. A phone microphone in front of a speaker is good enough to hear the character, but too coloured to measure resonance or distortion from.

One simple pattern for every take: 16 steps on one note with two octave jumps, two slides and three accents, at 145 BPM, 4 bars each. Say the knob positions aloud at the start of each take, or name the file after them.

| Take | Setting |
|---|---|
| 1–3 | Saw, distortion off, resonance low / half / full; cutoff half, envelope half, decay half |
| 4 | Same as 3, sweeping the cutoff by hand from closed to open and back over 8 bars |
| 5–6 | Envelope amount low / full (resonance at three quarters) |
| 7–8 | Decay short / long |
| 9 | Accent knob at zero, then full, same pattern |
| 10 | Square in place of saw, settings of take 2 |
| 11–12 | Distortion on: little / a lot, settings of take 3 |
| 13 | One long held note with the resonance full and the cutoff swept slowly (shows the filter alone) |
| 14 | Anything that is "the sound" to the user: a favourite pattern, ridden by hand |

Files go into the phone's Download folder (any name); they are the user's own recordings, kept in the data folder and never committed.

## Open questions

- Confirm: rework the current module (coordinator's suggestion), or keep it and build beside it?
- Which distortion characters matter most: the TD-3's own, a pedal, something else?
- Is a filter attack wanted, or only decay, sustain and release?
