# A5-synth audition files (the Sample Synth)

Mono, 16-bit, 48 kHz, 4 bars at 145 BPM (one 1/16 step is 103.4 ms): a kick and a 1/16 melody in G minor
pentatonic with a few slides, played by one sample of the starter kit across the keyboard (root C4 = MIDI 60).
Made by `npx tsx packages/synth-dsp/scripts/audition-a5.ts`; the WAV files are not in git (`.gitignore` here).
Bars 1 and 2 sit around G3, bars 3 and 4 an octave higher. Sync is on: every note is one 1/16 long whatever
the gate does (`attack` 1 ms, `velocity` 0.6, slides glide in 50 ms).

| File | Sound | What it shows |
|---|---|---|
| `01-zap-dry.wav` | `zap` (a pitch sweep), sustain 0.3, sync_decay 0.5, sync_release 0.25, low-pass 6 kHz, reso 0.25 | An unpitched sweep played as notes: the keyboard changes its speed and so its range, not a clear pitch. Listen for whether the melody reads at all |
| `02-zap-delay.wav` | the same, plus the delay send (1/8 dotted, feedback 0.45, send -8 dB) | The tempo-synced tail fills the gaps between the 16ths; the synth itself does not overflow its step |
| `03-rim-dry.wav` | `rim` (a short click), tuned an octave down, sustain 0.5, sync_decay 0.4, sync_release 0.2, low-pass 9 kHz | A short transient as a pitched pluck: the pitch is in the ring of the click |
| `04-rim-delay.wav` | the same with the delay send | The classic psy pluck with a dotted echo |
| `05-zap-sync-off.wav` | `zap` with sync off (decay 0.4 s, release 0.3 s) | The free envelope: tails run into the next 16th. This is what the sync removes |

Things to listen for: no click at a slide or at the step edge (the gap at the edge is the release), a steady
level across the keyboard (the sample is resampled, so a high note is shorter), and whether the melody is
usable on an unpitched sample at all (`rootOf` reports `zap` as unpitched, see A5-tune).
