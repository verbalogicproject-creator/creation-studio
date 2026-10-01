# A12 audition files (Acid)

130 BPM, mono, 16-bit, 48 kHz. Made by `node --import tsx packages/synth-dsp/scripts/audition-a12.ts` through the real graph compiler and engine. The WAV files are not in git (see `.gitignore`); every file has the same gain, so levels compare as in a mix.

The line is a classic 16-step acid riff on A1 (note 33) with octave jumps to A2, **two slides** (steps 5, 10 and 14 slide into their note), and **accents** on steps 1, 7, 12 and 16, repeated for 4 bars. One thing changes per file; the rest is the base setting:

Base: `wave` 0 (saw), `cutoff` 350 Hz, `reso` 0.7, `env_mod` 0.55, `decay` 0.4 s, `accent` 0.7, `drive` 0.15, `level` -3 dB.

| File | What changes |
|---|---|
| `01-saw.wav`, `01-square.wav` | `wave` 0 and 1 (the square is shaped from the saw) |
| `02-reso-low.wav`, `-mid`, `-high` | `reso` 0.2, 0.6, 0.95 |
| `03-env-mod-low.wav`, `-high` | `env_mod` 0.2 and 0.9 |
| `04-decay-short.wav`, `-long` | `decay` 0.2 s and 1.6 s |
| `05-accent-0.wav`, `-0.5`, `-1` | `accent` 0, 0.5, 1 (the knob; accented notes are the same notes) |
| `06-drive-0.wav`, `-0.5`, `-1` | `drive` 0, 0.5, 1 |
| `07-knob-ride-8-bars.wav` | 8 bars; `cutoff` opens from 150 Hz to 2.5 kHz and closes again (exponential), `reso` breathes between 0.45 and 0.95 twice. The acid gesture. |

What to listen for: the squelch of the resonance on the filter sweep, the accent (louder, wider sweep, shorter, and each accent in a row pushes the cutoff a little higher), the slides (a quick glide, no new filter sweep on the slid note), the square's narrowing with pitch, and what drive does to the resonance.
