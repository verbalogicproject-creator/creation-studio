# Drum Kit audition files

48 kHz, 16-bit. Made by `npx tsx packages/synth-dsp/scripts/audition-kit.ts` from the starter kit in
`apps/web/public/kits/psy-starter/` (made by `packages/synth-dsp/scripts/make-kit.ts`). The WAV files are not in git
(see `.gitignore`). The groove goes through the real graph compiler and engine.

| File | What it shows |
|---|---|
| `sound-snare.wav` | Pad 1, a short snappy snare: a 170 to 260 Hz sine body and band-passed noise |
| `sound-clap.wav` | Pad 2, four noise bursts and a tail |
| `sound-hat-closed.wav` | Pad 3, a tight bright tick (choke group 1) |
| `sound-hat-open.wav` | Pad 4, the open hat (choke group 1: the closed hat cuts it) |
| `sound-crash.wav` | Pad 5, a 2.2 s crash |
| `sound-ride.wav` | Pad 6, a ride with a bell ping |
| `sound-rim.wav` | Pad 7, a dry rimshot |
| `sound-zap.wav` | Pad 8, a falling noise zap |
| `groove-8bars-dry.wav` | 8 bars at 145 BPM: kick, rolling bass, 16th closed hats, off-beat open hats (cut by the next closed hat), snare on 2 and 4, a clap on 4, a crash every 4 bars, a rim and a zap in the last beat of each 4 bars. Stereo |
| `groove-8bars-reverb.wav` | The same with the drums sent to Zita (decay 1.4 s, low cut 200 Hz) at -14 dB |
| `groove-8bars-no-drums-reference.wav` | Kick and bass only, to hear what the kit adds |
