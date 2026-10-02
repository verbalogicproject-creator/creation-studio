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
