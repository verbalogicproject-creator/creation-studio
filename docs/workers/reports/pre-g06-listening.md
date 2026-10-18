# Pre-G06 lane L4: blind listening renders (2026-10-18)

Script: `packages/synth-dsp/scripts/listening-blind.ts` (run: `node --import tsx packages/synth-dsp/scripts/listening-blind.ts`). Test: `packages/synth-dsp/test/listening-blind.test.ts` (structural: the matcher, no pinned numbers).

- Set A (`A1`..`A12`): the 12 Psy Bass factory Sounds, the same 2-bar rolling phrase (`psyPattern`, roll, G1) at 145 BPM, dry, through the song engine (so tempo-linked envelopes and the bass-acid cables work as in the app).
- Set B (`B1`..`B4`): Polish Tight, Warm, Dense, Clean (amount 1, auto gain on, oversample 1) on the Psy template's 2-bar full mix (kick, bass, drums, acid).
- Loudness (ffmpeg ebur128, integrated LUFS): spread before matching A 2.5 LU, B 1.3 LU; after, 0.0 LU (ffmpeg rounds to 0.1). Gains are only negative (to the quietest). True peaks after: A at most -3.3 dBTP, B at most -6.6 dBTP (ceiling -1).
- WAVs (24-bit, 48 kHz, shuffled with a crypto source): `~/Downloads/listening-2026-10-18/`. Key (name to Sound or character, raw LUFS, gain, matched LUFS): `docs/workers/reports/listening-key.json` only.

Notes: the Sounds still marked version 0.3.0 render on the 0.4.0 module by name, as the app does. Each run reshuffles and rewrites the folder and the key together, so do not re-run after listening starts. Set B ran with Polish auto gain on, so its raw spread is small; matching still applied.

Insight: the matcher is a pure function (`matchGains`), reusable for any later blind A/B (the true-peak cap lowers the target only when a render's own peak would pass -1 dBTP).
