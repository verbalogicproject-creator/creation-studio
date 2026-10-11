# Wob: a talking wobble bass (draft, 2026-10-01)

> **Status (2026-10-11):**
> - **Steps 1 & 2: Done (2026-10-02, LABS §52).** Vowel insert effect (`dsp/vowel.dsp`, `vowels.ts`) and three-letter syllable generator/picker built.
> - **Steps 3–6: Blocked until after 2026-10-23** (the user's gate: the parents birthday project comes first).
> - Note: The syllable lives on the note (`Note.syllable`), not on a separate lane (decided 2026-10-02).

A draft captured while the idea was fresh, from the user's description and two question rounds. Steps 1–2 are built; steps 3–6 are scheduled after 2026-10-23. Related: insight T16 in `future-upgrades-emergent-insights.md`, the note in `notes-for-future.md`.

## The idea, in the user's words

"A dubstep wob synth with sub, bass and mid channels, an easy intuitive way to synthesise the sound of the bass and the frequency of the wob, and a feature to choose between wobs: wowowo, wawawa, wewewe, yoyoyo, yayaya, yawyawyaw, waywayway… different frequencies and filters achieve a different wob bass, which sounds like a robot yoyoyo-ing the wob bass. It's easier to explain to someone who has lips."

The user's example pattern (counted in 1/16ths, a 2-bar loop is 32 of them): 6 × 1/8 "wow", 4 × 1/16 "yo", 2 × 1/16 "yaw" one tone above the bassline, 2 × 1/16 "wo" one tone below. (That fills 20 of the 32 sixteenths; the rest is open: rests or a repeat.)

"The genre is relatively simple; building what we are planning would basically enable dubstep creation, and decent as well, if done right."

## What it is, technically

A **vowel (formant) bass**: the wobble is not a filter opening and closing, it is a filter moving between mouth shapes. A vowel is two resonant peaks (formants). "W" is the mouth at **oo**, "Y" is the mouth at **ee**. Every spelling is a path:

| Spelled | Path | 
|---|---|
| wow | oo → oh → oo |
| wa | oo → ah |
| we | oo → eh |
| yo | ee → oh |
| ya | ee → ah |
| yaw | ee → ah → oo |
| way | oo → eh → ee |

So a wob is **three letters: start (W, Y) × vowel (A, E, I, O, U) × ending (none, W, Y)**.

Starting formant values (adult male averages, Peterson & Barney 1952; to be tuned by ear and shifted by "Mouth size"):

| Vowel | Sound | Formant 1 | Formant 2 |
|---|---|---|---|
| A | ah | 730 Hz | 1090 Hz |
| E | eh | 530 Hz | 1840 Hz |
| I | ee | 270 Hz | 2290 Hz |
| O | oh | 570 Hz | 840 Hz |
| U | oo | 300 Hz | 870 Hz |

## Decisions (the user, 2026-10-01)

| Topic | Decision | Status |
|---|---|---|
| Channels | **Three layers, each in its own band.** Sub: clean and mono, never wobbled. Bass: the growl with the vowel filter. Mid: brighter, wider, may carry distortion and effects. Bass and mid wob; the sub does not. | Scheduled (Step 3) |
| The low-end contract | **Built in and not switchable** (see below). "The difference between a wob machine and a wob bass instrument." | Scheduled (Step 3) |
| The growl source | In order: a saw and pulse stack with drive (first), **FM** (second), **wavetables** (third; the user works with Serum in FL Studio), and a **sample** as the source (free with the Sample Synth). | Step 3 (saw/pulse), Step 4 (FM) |
| Writing the wobs | **Superseded (2026-10-02):** Syllable lives on the note (`Note.syllable`), no wob lane. Ordinary notes in piano roll. | Superseded |
| Picking a syllable | **Three letters, then a mouth pad to bend it:** the letters draw the path on a small pad (closed ↔ open, back ↔ front); its points can be dragged; a path can be saved as a word. | Done (Step 2, `parts/VowelSection.tsx`) |
| Pitch offsets | **In piano semitones** per step. |
| Rates | A **1/8, 1/16, 1/12 switcher** (1/12 = twelve wobs per bar, the triplet feel), per step and as a big control. |
| Extra mouth sounds | "Extra flavour", later: **R** (the growl roll: "rawr", "wrr"), **noise bursts** ("ch", "sh", "ts"), **M / N** (the closed mouth). |
| Big knobs | **Growl** (distortion and FM amount), **Mouth size** (all formants shifted together: small robot ↔ big monster), **Bite** (how sharp the vowel peaks are), **Width** (mid layer only), **Sub** (level), and the **rate switcher**. |

## Two layers of movement: how it is said, and what is speaking (the user, 2026-10-01)

A wob is not a static sound that only changes its vowel. In the music the user means, the source itself is heavily modulated, and that is what makes one wob unlike another. So the instrument has two independent layers:

1. **Articulation: how the wob is pronounced.** The syllable lane and the per-note syllable: a path through the two formants (the shapes engine, insight T16).
2. **Timbre: what is speaking.** The synthesis of the bass and mid channels: FM amount and ratio, wavetable position, pulse width, detune and unison, drive and fold, the growl's own filter. This layer is moved by the **patch bay**: macros, the XY pad, painted shapes, LFOs, note velocity and accent.

How it fits the plan, with nothing new in the architecture:

- **Every timbre parameter of the module is a port** (the rule: every parameter with a spec is a port), smoothed click-free like the others. An XY pad cabled to a set of them (X to FM amount and wavetable position, Y to drive and formant sharpness, each cable with its own range and curve) is the "one gesture, many changes" control. The user already did this by hand with the XY pad on EQ mid and cutoff.
- **The module is designed for it:** the timbre parameters are chosen so that each one is audible and safe over its whole range (no dead zones, no jumps in loudness), because they will be swept, not set once.
- **The low-end contract holds:** the sub channel exposes no timbre ports. Cables can reach the bass and mid channels only; the sub stays clean and mono whatever the pad does.
- **A Wob Sound ships its movement:** the Sound carries its macros and cables (Growl, Bite, Mouth size, Width), so loading it gives the moves, not only the tone. Open: a Sound cannot yet carry a surface control such as an XY pad; decide in planning whether a Sound may suggest one ("add this Sound's pad to the Macros tab").
- **A performance becomes a shape:** an XY move recorded with the shape editor's Record tool is a painted shape that repeats with the song or with each note. Play the pad once, keep the motion.

What this adds to the open questions: which timbre parameters (it depends on the source: saw/pulse, FM, wavetable), and whether the two layers need a shared clock (a timbre shape that restarts with each syllable).

## The low-end contract (not switchable)

| Rule | Why |
|---|---|
| The sub is one mono sine and nothing touches it: no wob, no filter, no distortion, no stereo effect, no detune | Everything added to a sine is mud |
| The sub's phase restarts at every note | A consistent punch on every note |
| The bass and mid layers are high-passed at a matched crossover (about 100 Hz; the crossover frequency and the sub's octave are the only low-end controls) | Two sounds can only cancel where both have energy; if only the sub lives below the crossover there is nothing to cancel with |
| The growl's oscillators are locked to the sub's pitch; FM ratios are whole numbers; detune and unison only on the mid layer | A detuned fundamental beats against the sub |
| Everything below about 150 Hz is mono; width lives only in the mid layer | Stereo bass vanishes on a club system and cancels in mono |
| Distortion before the vowel filter, a lighter one after | The vowel stays readable: grime that still talks |
| The sub's level does not follow the wob | A steady floor under a moving mouth |

One mono voice with glide and legato.

## Why it is cheap for us (what already exists)

| Need | Already built |
|---|---|
| A syllable = a path through two values over one wob | A **painted shape layer with y and z** (formant 1, formant 2), read by `packages/synth/src/shape.ts`, played by the engine on the song clock (the wob lane) or the note clock (a wob per note), per voice, tempo-locked |
| The formant peaks | The TPT state-variable stage from the bass (band-pass output), two or three in parallel, with resonance compensation |
| The clean sub | The parabola-with-correction sine from the bass's sub oscillator; phase reset is a note-on rule |
| Rates locked to the tempo | `bpm` reaches modules (`TEMPO_SYNCED`); the note-value table of the delay and the LFO (add 1/12) |
| Big knobs | Macros and the patch bay; Sounds for presets |
| A sample as the source | The Sample Synth in front of the vowel filter |
| Per-step pitch | Notes, or a pitch cable from the lane |

## What is new work

1. **One module (`wob`)**: three layers with the crossover, the growl source (saw/pulse stack + drive; later an FM pair with whole-number ratios; later a wavetable oscillator reading 2048-sample frames, the format Serum exports, for tables the user made or owns), the vowel filter (2–3 formant band-passes, "Mouth size" as a common shift, "Bite" as Q), drive before and after, the mid layer's width. No per-sample JS maths; measured cost on the phone.
2. **The syllable model** (pure): letters → a path of (formant 1, formant 2) points over one wob → a shape layer; the mouth pad edits the same points; words saved as small presets.
3. **The wob lane**: steps with syllable, rate (1/8, 1/16, 1/12) and semitone offset; it writes shapes and pitch; a note's own syllable overrides it.
4. **Consonants** (later): R as a fast flutter of a third formant and the level; noise bursts through the vowel filter at the start of a syllable; M/N as a low-pass with a nasal dip.
5. **Listening rounds.** A convincing growl is sound design, not architecture. The first version will be a good vowel bass, not a commercial preset pack; FM and wavetables close the gap.

## Open questions for the planning session

- What fills the rest of the user's 2-bar example (12 sixteenths are unassigned)?
- Is the wob lane per pattern (it moves with the bassline's blocks) or per song?
- Does the mid layer have its own source (so it can be a different sound) or the bass's source with more drive?
- Wavetables: an importer only (the user's Serum tables) or also a small editor?
- Lite (phone) or Full (PC)? One mono voice with three formant filters should fit the phone; measure.
- Which licence for imported wavetables and for the factory words (ours).

## A first test list (for when it is built)

Sub purity (no harmonics above −60 dB with every other control at maximum); nothing below the crossover in the bass and mid layers (−40 dB at half the crossover); mono below 150 Hz (left = right); the sub's phase at note-on is constant; each syllable's formants land within 5 % of the table at the path's vowel point; "Mouth size" shifts both formants by the same ratio; rates 1/8, 1/16 and 1/12 at 140 BPM measured from the output; no click when a syllable changes mid-note; determinism across chunk sizes; cost per voice.

## Gap report (2026-10-02)

What we are missing, ranked, with a build order and six questions for the user: `docs/synth/research/wob-gap-report-2026-10-02.md` (research by Worker B; its first section lists what could not be verified: only five web pages were opened, licences were not read from the repositories). Two findings change this draft: **no new lane type is needed** (the user's example is sixteen ordinary notes, so the syllable lives on the note, `Note.syllable`, and the roll and playlist are reused), and **the multiband belongs inside the module** on the bass and mid layers (as an ordinary insert it would pump the sub).

## The plan (approved by the user, 2026-10-02)

**Decisions:** the syllable lives **on the note** (no wob lane; the "Writing the wobs" row above is superseded); growl source saw/pulse first, then a two-operator **FM on the phone** (also the melody FM synth), wavetables on the PC; the multiband ("Squash") **inside the Wob** on the bass and mid layers only; **steps 1 and 2 now, steps 3–6 after 2026-10-23**.

| Step | What | Who | When | Status |
|---|---|---|---|---|
| 1 | **Vowel**, an insert effect: three parallel band-passes, ports `f1` 200–1000 Hz, `f2` 500–2500 Hz, `mouth` 0.5–2, `bite` 0–1, `mix`, `level`; the vowel table as data in `packages/synth/src/vowels.ts` (Csound bass and tenor tables); an audition set that answers the three ear questions (table, start letter, glide) | Worker A (task A15-vowel, after A14) | now | **Done** (2026-10-02, LABS §52) |
| 2 | The **syllable generator** (`syllablePath`: three letters → a shape layer, y = formant 1, z = formant 2; the start letter stays about 25 ms) and the **three-letter picker** in the Vowel panel: Write makes a note-clock shape and its two cables in one envelope; Bend opens the shape editor | Worker B (task B15-syllables) | now | **Done** (2026-10-02, LABS §52) |
| 3 | Wob module v0: sub, growl, the vowel filter inside, mid layer, fixed crossover, mono with legato; the contract tests; ports no cable can reach (a descriptor flag read by the compiler and the validator) | Worker A, coordinator | after 2026-10-23 | Blocked (after 2026-10-23) |
| 4 | FM growl: two operators, whole-number ratios, locked to the sub | Worker A | after | Blocked (after 2026-10-23) |
| 5 | A syllable on each note: `Note.syllable`, a per-voice source, the note's length reaching the module, letters in the roll | coordinator, A, B | after | Blocked (after 2026-10-23) |
| 6 | Distortion kinds shared with Acid, the in-module Squash, the Wob Sound with macros and its mouth pad | A, B, coordinator | after | Blocked (after 2026-10-23) |

PC later: wavetables, a sample growl source, comparison with Serum by ear, the resample path.

