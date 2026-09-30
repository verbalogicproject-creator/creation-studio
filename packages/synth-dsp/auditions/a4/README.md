# A4-sync audition files (the tempo-locked Psy Bass envelope)

Mono, 16-bit, 48 kHz, 4 bars at 145 BPM (one 1/16 step is 103.4 ms), kick plus a rolling 1/16 bass on G1.
Made by `npx tsx packages/synth-dsp/scripts/audition-a4.ts`; the WAV files are not in git (about 6 MB).
Every sync file has `sync 1`, `attack` 1 ms, `hold` 25 ms and `reso` 0.4. The rest of the step (103.4 - 26 ms
= 77 ms) is shared by `sync_decay` and `sync_release`; the note is cut at the step whatever the gate does.

| Slope | sync_decay | sync_release | sustain | cutoff | env_amount | filter envelope when link is off |
|---|---|---|---|---|---|---|
| short and punchy | 0.25 | 0.10 | 0.10 | 200 Hz | 3200 Hz | hold 20 ms, decay 40 ms |
| rolling | 0.50 | 0.25 | 0.35 | 250 Hz | 2200 Hz | hold 20 ms, decay 90 ms |
| full and round | 0.70 | 0.30 | 0.65 | 300 Hz | 1300 Hz | hold 20 ms, decay 200 ms |

| File | What it shows |
|---|---|
| `01-punchy-link-on.wav`, `-off.wav` | The click at the top of each 1/16, then a fast drop and a low sustain: a tight, clipped bass. Link on: the click is on cutoff and gain together. Off: the separate 40 ms filter envelope |
| `02-rolling-link-on.wav`, `-off.wav` | Half the remaining time is decay, a quarter release: the classic rolling psy bass |
| `03-round-link-on.wav`, `-off.wav` | Long decay to a high sustain, low envelope amount: full and round, the bass fills the step. With link off the filter stays open 200 ms but the note is still cut at the step |
| `04-rolling-with-slides.wav` | The 303-style line from A3a with slides (link on). Each slid note gets its own step from the slide; the pitch glides in 60 ms and the level dips to the release and comes back over 4 ms |
| `05-rolling-with-slides-link-off.wav` | The same with the separate filter envelope |
| `06-sync-off-v2.wav` | Sync off, v2 behaviour: decay 0.2 s, release 0.05 s. Held notes and the tail run into the next 16th; this is what the sync removes |

Things to listen for: no bass overflow into the next step (the gaps at the step edge are the release), no click
at the slides, and whether the release at the end of a step is audible as a pump (raise `sync_release`
shortens the decay first, so the tail can be made longer only at the cost of the slope).
