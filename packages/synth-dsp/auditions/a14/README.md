# A14 audition sets (Acid rebuilt by the 303 circuit research)

One set per step, in `<step>/`; WAV files are not in git (see `.gitignore`). Made by `node --import tsx packages/synth-dsp/scripts/audition-a14.ts <step>` through the real graph compiler and engine. Mono, 16 bit, 48 kHz, one gain per set (the files of a set compare as in a mix). Every set has the previous step's main file beside it (`previous-step-N-main.wav`).

**The riff** (every set): 145 BPM, 4 bars of 16 steps in a lead range (A3 to C5, an octave jump up), a normal note is 58 % of a step, **accents on steps 1, 5, 6 and 13 (5 and 6 in a row)**, **slides into steps 8 and 12**. Note numbers: 57 57 69 60 | 62 64 57 67(slide) | 57 57 64 62(slide) | 60 57 72 57; accented: 57, 62, 64, 60.

## Step 0: the module before A14 (the baseline)

`main.wav`, `reso-low.wav`, `reso-full.wav`: the first Acid (v0.1.0) on this riff, cutoff 500, resonance 0.7 / 0.2 / 1. This is what the user called "not the acid sound".

## Step 1: the feedback high-pass and the filter (v0.2.0)

What changed: the filter is now Open303's TB_303 form (MIT, adapted with attribution): four coupled stages with the first at double rate, a 150 Hz high-pass inside the resonance feedback, the saturator in the feedback path only, resonance k up to 17 with the knob skew, and a passband gain compensation so the level does not fall as the resonance rises. The loop is solved without delay, so the resonance stays in tune at any cutoff. Settings: cutoff 700, resonance 0.7, env mod 0.55, decay 0.4, accent 0.7, drive 0.15, level -10 (the filter is louder than before).

| File | What it is |
|---|---|
| `main.wav` | The riff, the base setting |
| `reso-low.wav`, `reso-full.wav` | Resonance 0.2 and 1.0 (compare `previous-step-0-reso-full.wav`) |
| `low-register-full-reso.wav` | The riff an octave down at full resonance: **the low notes should stay clean** (no boom), the top should squelch |
| `cutoff-ride.wav` | 8 bars, resonance 0.9, cutoff 250 Hz up to 3 kHz and back by hand (the knob ride) |

Listen for: the squelch at the top while the low notes stay tight; whether full resonance is at the edge of screaming without turning into a clean sine; whether the level feels the same as resonance moves.

## Step 2: the knob ranges and the Env Mod mapping

What changed: the cutoff knob is narrow now (300 Hz to 2.4 kHz) and the envelope does the travelling. Env Mod is Open303's measured mapping: the envelope is biased, so the resting cutoff lies **below** the knob, raising Env Mod lowers it, and Env Mod never reaches zero travel (about 0.75 to 5 octaves). The instantaneous cutoff is floored at 200 Hz. `tune` now reaches two octaves each way (the lead range). Sets are level-matched to step 1's main file. Settings: cutoff 800, resonance 0.7, env mod 0.5, decay 0.4, accent 0.7, drive 0.15.

| File | What it is |
|---|---|
| `main.wav` | The riff, base setting (compare `previous-step-1-main.wav`: same filter, now with the new cutoff and Env Mod behaviour) |
| `env-mod-low.wav`, `env-mod-high.wav` | Env Mod 0.1 and 0.9 at the same cutoff: with more, the notes start brighter and **rest darker** |
| `cutoff-low.wav`, `cutoff-high.wav` | Cutoff 400 and 1800 Hz |
| `lead-up-an-octave.wav` | The riff with tune +12 (the lead range) |
| `cutoff-ride.wav` | 8 bars, cutoff 300 Hz to 2.4 kHz and back, resonance 0.9, env mod 0.3 |

Listen for: whether the knob now sits where you expect on a real unit (the middle of the knob should already be a useful, not a dull, tone); the sweep per note; whether Env Mod feels "biased" the way the hardware does.

## Step 3: the accent circuit

What changed: accent is now the circuit, not "louder and wider". On an accented note (velocity 127; steps 1, 5, 6 and 13 of the riff, **5 and 6 in a row**): (1) the main envelope's **decay is forced to its shortest**, 200 ms, whatever the Decay knob says; (2) the **main envelope is added to the amplifier** (the loudness of the accent, scaled by the Accent knob); (3) the main envelope charges a **capacitor through a diode and a resistor that follows the Resonance knob** (a time constant of 47 ms at resonance 0 up to 147 ms at full), and that voltage is added to the cutoff (up to 1.5 octaves at full accent). The capacitor empties slowly (150 ms) and does **not reset between notes**, so accents in a row climb: the second of the two in a row should open the filter further than the first. The separate build-up of step 0-2 is gone. Settings: cutoff 800, resonance 0.7, env mod 0.5, decay 0.6, accent 0.7, drive 0.15. Level-matched to step 2.

| File | What it is |
|---|---|
| `main.wav` | The riff (compare `previous-step-2-main.wav`) |
| `accent-0.wav`, `accent-half.wav`, `accent-full.wav` | Accent knob 0, 0.5, 1. At 0 the accented notes only have the short decay |
| `reso-low-accents.wav`, `reso-high-accents.wav` | Resonance 0.2 and 1.0: the smoothing is quick at low resonance and slow and smooth at high |
| `decay-long-accents.wav` | Decay 2 s: unaccented notes ring long, accented ones stay short and snappy |

Listen for: accents that are loud, short and open the filter further when they come in a row; the difference the resonance makes to how smoothly the accent sweeps; whether the accent is too loud (the amp boost is Open303's, halved: 2 x the knob).

## Step 4: the amp

What changed: the amplifier is the original's: about 3 ms of attack, a **long exponential decay (1.23 s) that the gate cuts**, with a short release (1 ms on a normal note, 50 ms on an accented one) and a 200 Hz de-click so the 1 ms release does not click. And the **main (filter) envelope leaks into the loudness on every note** (0.45 of it, plus the accent's share while the gate is up). Notes now have a snappier front and a tail that follows the gate. Settings as step 3, level-matched to it.

| File | What it is |
|---|---|
| `main.wav` | The riff (compare `previous-step-3-main.wav`) |
| `decay-short.wav`, `decay-long.wav` | Decay 0.2 s and 2 s: the decay knob now also changes how loud the note starts (the leak) |
| `accent-0.wav`, `accent-full.wav` | Accent 0 and 1 (the accented release is longer: 50 ms) |
| `reso-full.wav` | Resonance 1 |

Listen for: the front of the notes (a little thump from the envelope leak), the gaps between notes (clean, the 1 ms release must not click), the accented notes' longer tail, and whether normal notes sound too long or too short at the 58 % gate.

## Step 5: slide, the square, the high-passes

What changed: **Slide time is a knob** (the time constant of the RC lag in Hz; default 20 ms, so it has settled in about 60 ms). The sources disagree (the circuit's 100k into 0.22 uF is 22 ms; Open303 uses 12 ms), so both are rendered. A slid note holds the gate and restarts nothing. The **square** is a biased tanh comparator on the saw whose duty moves from about 71 % on low notes to 45 % on high ones (measured here: 74 %, 63 %, 57 %, 47 % at 55, 110, 220, 880 Hz). **High-passes** around the filter, as in the original's path: 44 Hz before it, 24 Hz after it. Settings as step 4 (level-matched to it).

| File | What it is |
|---|---|
| `main.wav` | The riff, slide 20 ms (compare `previous-step-4-main.wav`: the high-passes thin the very lowest end a little) |
| `slide-12ms-open303.wav`, `slide-22ms-circuit.wav`, `slide-45ms-slow.wav` | The two slides into steps 8 and 12 with the three time constants |
| `square.wav`, `square-lead-octave-up.wav` | The riff on the square, and an octave up: the pulse is wide low and narrows going up |

Listen for: which slide time feels like your TD-3 (the knob goes from 5 to 100 ms); whether the square has the right hollow character low and the right brightness high.

## Step 6: distortion with types

What changed: the drive is now a distortion with **three types**, after the filter **and** the amp (so the resonant peak and the loud accents clip first): `dist_type` 1 **overdrive** (a high-pass at 250 Hz picks what is clipped, a smooth asymmetric clip, bass left alone), 2 **distortion** (DS-1 like: 120 Hz high-pass, treble pre-emphasis, hard clip, a tone control that crosses a low-pass and a high-pass at 700 Hz, so there is a mid scoop), 3 **fuzz** (very high gain, asymmetric bias, the same kind of tone at 1 kHz); 0 is off. `drive` is the amount (0 is an exact bypass), `dist_tone` the tone. The hard clips run at 2x oversampled. The pedal numbers are tuned by ear from the research's unverified snippets: this is the round that decides them. The base is step 5's riff, drive 0 is `main.wav` (clean, level-matched to step 5).

| File | What it is |
|---|---|
| `main.wav` | Clean (type off), the reference |
| `overdrive-30.wav`, `overdrive-70.wav` | Drive 30 % and 70 % |
| `distortion-30.wav`, `distortion-70.wav` | The DS-1-like distortion |
| `fuzz-30.wav`, `fuzz-70.wav` | The fuzz |
| `distortion-70-dark.wav`, `distortion-70-bright.wav` | Tone 0 and 1 |
| `distortion-70-reso-full.wav` | Resonance 1 with the distortion: the scream |

Listen for: which character is the acid distortion for you (the TD-3's own is DS-1 based); whether the bass thins out (it should, a little, with the distortion type); whether the fuzz is too rough (it keeps some aliasing: about -30 dB off the harmonics); the level staying about even as you add drive.

## Step 7: the extra envelope shapes (beyond the original)

What changed: the controls the original does not have: **filter attack, sustain and release**, **amp attack, sustain and release**, and the **decay as a share of a 1/16 note** (follows the song's tempo). All are off at their defaults, and then the sound is exactly the classic one (`main.wav` here is the step 6 path with the clean setting; a test pins that the line's golden did not move). Each file switches one on; the riff is the same, level-matched to step 6's clean file.

| File | What it is |
|---|---|
| `main.wav` | Classic (all the new controls at 0) |
| `filter-attack-60ms.wav` | The filter opens over 60 ms instead of 3 ms |
| `filter-sustain-half.wav` | The filter settles at half open instead of closing all the way |
| `filter-release-300ms.wav` | After the gate falls the filter closes over 300 ms |
| `amp-attack-40ms.wav` | A 40 ms fade-in on every note |
| `amp-sustain-half.wav` | The long decay settles at half level |
| `amp-release-150ms.wav` | A 150 ms tail after the gate (normal notes) |
| `decay-sync-3-sixteenths.wav` | The decay is 3 sixteenths long at 145 BPM (0.31 s) |

Listen for: whether any of these gives the "psychedelic" shaping you want without losing the acid character; which of them you would put on the main panel.
