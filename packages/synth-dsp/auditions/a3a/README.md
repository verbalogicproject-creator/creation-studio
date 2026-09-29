# A3a audition files (Kick v2, Psy Bass v2)

Mono, 16-bit, 48 kHz, 4 bars at 145 BPM, kick plus a rolling 1/16 bass on G1 (49 Hz), no duck. Made by
`npx tsx packages/synth-dsp/scripts/audition-a3a.ts`; the WAV files are not in git (see `.gitignore`).

| File | What it shows |
|---|---|
| `01-kick-old-decay-0.32.wav` | The old kick: decay 0.32 s, tune 48 Hz. The tail is still 2.5 dB under its peak when the first bass 16th starts and masks the bass |
| `02-kick-new-defaults.wav` | The new defaults: decay 0.12 s, tune 55 Hz, click tone 3.5 kHz, clip 0.3. 17 dB under its peak at that moment |
| `02b-kick-new-long-hold-0.06.wav` | Hold 0.06 s with decay 0.1 s: a fuller body without a longer tail |
| `02c-kick-new-clip-0.9.wav` | Clip 0.9: more punch, same peak |
| `03-bass-drive-0.wav`, `-0.4`, `-0.9` | Bass drive off, medium, strong (same peak; the body gets denser) |
| `04-bass-sub-0.wav`, `04-bass-sub-0.7.wav` | Sine sub one octave below (24.5 Hz for G1) off and on |
| `05-slides-60ms.wav`, `05-slides-150ms.wav` | A 303-style line with slides; slide time 60 ms and 150 ms |
| `05-same-line-no-slides.wav` | The same line with the slide flags off, to hear what the slides add |
| `06-reso-sweep-0-to-0.95.wav` | Resonance 0, 0.35, 0.65, 0.95 (one value per bar) at cutoff 400 Hz: the level should stay about the same while the tone changes |
