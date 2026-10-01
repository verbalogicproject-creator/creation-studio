# A11 audition files (Room, our own reverb)

145 BPM, 16-bit, 48 kHz, stereo. Made by `npx tsx packages/synth-dsp/scripts/audition-a11.ts` through the real graph compiler and engine. The WAV files are not in git (see `.gitignore`).
Each pair or trio is the same material through Zita, Space and Room as a 100 % wet send, decay 2 s, pre-delay 20 ms, low cut 120 Hz. Space and Room are trimmed with their `level` so the last 2 s (the tail) have the same RMS as Zita's; the script prints the trims.

| File | What it shows |
|---|---|
| `stab-zita-decay-2s.wav`, `stab-space-decay-2s.wav`, `stab-room-decay-2s.wav` | A short three-note stab, 2 bars plus a 3 s tail |
| `groove-*-decay-2s.wav` | Kick, rolling bass, and the starter drum kit (snare, hats) with the drums sent to the reverb |
