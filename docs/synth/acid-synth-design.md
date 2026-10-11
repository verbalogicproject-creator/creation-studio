# Acid: the acid line synth (design draft, 2026-10-01)

> **Status (2026-10-11): Built; remaining: TD-3 tuning.**
> Rebuilt (task A14, LABS §52) with panel, descriptor v0.2.0, and factory Sounds in place. The TD-3 reference recording session and fine tuning against the user's hardware remains (INV-025).

## What it is for

The user's instrument for **psychedelic acid melodies and patterns**. Reference: their own Behringer TD-3. In their music it has nothing to do with bass; the bass stays the Psy Bass with its tempo-locked method. The goal is **the sound**, not a copy of the hardware's limits.

## Decisions (the user, 2026-10-01)

| Topic | Decision | Status |
|---|---|---|
| What must be right | The squelch (resonance at the edge of screaming), the distortion, the knob ride, and **the shape of the modulation: envelopes (ADSR) on the sound**. "I'm after the sound." | Done in rebuild (LABS §52) |
| Writing patterns | The piano roll and macros. No 303-style step view for now. | Built |
| Distortion | Built in, with types to choose from. | Done (dist_type, LABS §52) |
| Oscillator | A saw / square toggle. | Built |
| The module built on 2026-10-01 | Coordinator's suggestion, to be confirmed: **rework it into this synth**, by ear, keeping the name Acid. One instrument, not two half-instruments. | Done: reworked in A14 (LABS §52) |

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

## What the research says our module gets wrong (2026-10-02)

Full report with sources and what could not be verified: `docs/synth/research/acid-303-research-2026-10-02.md`. The circuit is well documented (Stinchcombe's analysis of the filter, Whittle's notes on accent and slide, the MIT-licensed Open303 code with measured constants). Our module was built without it. The differences, most audible first:

| # | The real instrument | Our module today |
|---|---|---|
| 1 | A **high-pass inside the resonance feedback** (about 150 Hz in Open303): low notes stay clean, the top squelches | No high-pass in the feedback: the lows resonate and boom |
| 2 | **Accent is a circuit**: the decay is forced to its shortest, the filter envelope is added to the loudness, and a smoothed copy of it pushes the cutoff through a capacitor that does not empty between notes; the smoothing follows the **resonance knob** | Louder, wider, shorter, with a separate build-up; not tied to resonance |
| 3 | **Cutoff knob is narrow** (about 300 Hz – 2.4 kHz); the envelope does the travelling; **Env Mod is biased** (raising it also lowers the resting cutoff; it never reaches zero; about 0.75 – 5 octaves) | 30 Hz – 8 kHz knob, unbiased envelope amount from zero |
| 4 | Four **coupled** stages with one half-value capacitor, real spread poles, gain compensation so the bass does not drop with resonance; resonance to the brink of oscillation (k up to 17) with a skewed knob | Coupled ladder, but tuned from arithmetic; no knob skew, compensation unchecked |
| 5 | **Amp:** about 3 ms attack, a long decay cut by the gate, with the filter envelope leaking into loudness on every note | A gate with a soft tail |
| 6 | **Gate** about 58 % of a step; a slid note holds the gate and does not retrigger | The roll's 303 feel uses 50 % |
| 7 | **Slide** is a constant-time lag; sources give a 22 ms time constant, settling in about 60 ms | Fixed "about 60 ms"; check which of the two it is |
| 8 | High-passes around the filter (about 44 Hz before, 24 Hz after) | None |
| 9 | **Square** shaped from the saw, duty moving from about 71 % on low notes to 45 % on high notes | Shaped from the saw; duty behaviour unchecked |

**Distortion:** after the filter, with a high-pass before the clipper, so the resonant peak clips first and screams. The TD-3's own is based on the Boss DS-1 (hard clipping, a mid scoop in its tone control). The pedal figures in the report are unverified snippets.

**Where the user's wishes go beyond the original:** the 303 has one decay knob; the user wants the shape (ADSR). Plan: the classic behaviour is the default and the tuning target; attack, sustain and release are extra controls that leave the classic sound untouched at their defaults. Distortion types likewise.

**Licences:** Open303 is MIT (may be adapted with attribution); the Faust library's diode ladder is permissive; JC303 is GPL and a1k0n/303 has no licence (read only, never copied).

**Build order (Worker A):** 1 feedback high-pass and knob ranges; 2 the Env Mod mapping; 3 the accent circuit; 4 the amp; 5 slide, gate, square, the outer high-passes; 6 distortion types; then the user's extra envelope controls. An audition round after each of 1–4.

## The user's ears on the rebuild (2026-10-02, steps 1 and 2)

"Actually sounds really good." The first module's auditions were "not bad at all: that's the direction". Wanted on top: **easy cutoff, resonance and ADSR knobs** (the Quick plate: cutoff, resonance, env mod, then the envelope), and **reverb and delay sends** on the track from the start. Both go into Worker B's panel task after A14.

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
