# A3b audition files (the Lite effects)

145 BPM, 16-bit, 48 kHz. Made by `npx tsx packages/synth-dsp/scripts/audition-a3b.ts` through the real graph
compiler and engine (sends, return buses, tempo events, master limiter). The WAV files are not in git (see
`.gitignore`). Mono files are 4 bars of kick and rolling bass; stereo files are 2 bars of a short stab plus a tail.

| File | What it shows |
|---|---|
| `01-dry-kick-bass.wav` | The psy kick and bass with no effects |
| `02-eq-boosts.wav` | EQ3 on both: kick low +4 dB at 70 Hz and high +6 dB at 5 kHz; bass low +5 dB at 90 Hz, mid -4 dB at 400 Hz, high +8 dB at 3 kHz |
| `03-bass-comp-off.wav` | Compressor inserted but at ratio 1 (a bit-exact pass-through), make-up 6 dB: the reference |
| `03-bass-comp-mix50.wav` | Ratio 6, threshold -26 dB, mix 50 % (parallel compression), make-up 6 dB |
| `03-bass-comp-mix100.wav` | The same at mix 100 % |
| `04-stab-delay-1-16-pingpong.wav` | A stab through the delay send, 1/16, ping-pong, feedback 0.5, low-pass 5 kHz, high-pass 200 Hz (stereo) |
| `04-stab-delay-dotted-1-8-pingpong.wav` | The same at a dotted 1/8 |
| `05-stab-zita-decay-2s.wav` | The stab through Zita as a 100 % wet send, decay 2 s, pre-delay 20 ms, low cut 120 Hz |
| `05-stab-space-decay-2s.wav` | The same through Space (jpverb), decay 2 s; the two are level-matched (Space's wet path is scaled to Zita's loudness) |
| `06-master-pushed-6dB-no-limiter.wav` | Both channels +6 dB into the master with no limiter (peaks above 0 dBFS; the file is scaled down to fit) |
| `06-master-pushed-6dB-limiter-1dB.wav` | The same with the limiter, ceiling -1 dBFS, release 80 ms |
