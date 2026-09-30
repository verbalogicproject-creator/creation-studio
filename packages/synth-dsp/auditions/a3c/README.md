# A3c audition: the Lite Synth

`npx tsx packages/synth-dsp/scripts/audition-a3c.ts` writes six stereo WAV files here (not committed), 4 bars at 145 BPM over the psy kick and bass:

- `stab-dry.wav`, `stab-delay.wav`: off-beat chord stabs (Am, F, C, G), saw + pulse 0.35, detuned, filter envelope closing fast. The delay file sends them to a dotted 1/8 ping-pong.
- `lead-dry.wav`, `lead-delay.wav`: a 16th lead line with the tempo-locked envelope (sync on), slides, and an LFO to pitch at 5.5 Hz (vibrato).
- `pad-dry.wav`, `pad-delay.wav`: whole-bar chords, saw + triangle, slow free LFO (0.25 Hz, triangle) to cutoff.

Listen for: the stabs cut at the step, the vibrato on the lead, the pad's filter breathing across the bar, pan spread by note.
