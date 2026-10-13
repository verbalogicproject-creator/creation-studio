# Brief: read-only review of the FX wave and its follow-ups (Creation Studio)

You review code; you edit nothing. Read the files directly with your file tools; do not invoke any skill, plan tool or subagent. Begin your answer with the heading `# Grok review: FX wave (2026-10-13)` and nothing before it.

Scope: the changes from commit fbfa98c to HEAD (`git log --oneline fbfa98c..HEAD`, `git diff fbfa98c..HEAD -- <path>`). Focus on:
- packages/synth-dsp/dsp/{delay3d,progate,promb,autopan,psybass,limiter}.dsp and dyn.lib, xover.lib, binaural.lib
- packages/synth/src/engine/events.ts (the BEAT_SYNCED host beat write), compile.ts (COMP_TYPES), engine/wavetable.ts (W1)
- packages/synth/src/node/loudness.ts and its CLI wiring in packages/cli/src/index.ts
- apps/web/src/desk/plugin/FxStrip.tsx and the faces in packages/plugin-ui/src/{delay3d,progate,promb,autopan}/
Skip generated files (sag-surface.json, surface-graph.json, descriptor.json, presets JSON).

Project rules to check against: CLAUDE.md "Rules" (song is the bus, commands only; zustand selectors return primitives or are memoised; no audio-rate JS math imports; tests never pin measured numbers; a new parameter needs a layout place), and docs/workers/rules.txt.

Look for real defects: wrong DSP maths (denormals, unbounded feedback, clicks on parameter or mode changes, phase drift after seek/loop, latency mismatches), state that is not reset or restored, React re-render loops, undo steps that are split or merged wrongly, commands that bypass the song, tests that pass vacuously, and licence problems. Verify each finding by reading the code; give file:line, a concrete failure scenario, severity (Critical/Major/Minor), and a suggested fix. No style nits. If you find nothing in an area, say so in one line. Keep the report under 900 words.
