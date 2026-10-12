# Task: a live waveform feed for faces (the Wavetable's post-FM frame, the Psy FX playhead from the engine). Sol `high`, clone `../cs-wavefeed`

You are an engine worker on Creation Studio, a private psytrance DAW. Two faces need what only the engine knows: the Wavetable face (WT3, `packages/plugin-ui/src/instruments/wavetable/`) shows a dashed raw frame because it cannot see the waveform after FM, sync and warp from the other oscillator; the Psy FX face (FX3) draws its sequencer playhead from the held key's time, not the engine's song frame with swing and loop (Grok's review, `docs/reviews/grok-wave-oct12.md`, "Improvements"). Read the analysis feed (`packages/synth/src/engine/spectrum.ts`, the kit's `useAnalysisFeed`), the per-insert tap lane's design if merged (`docs/workers/briefs/inv013-insert-spectrum.md`; check `git log` for it), the ParamBridge (`packages/plugin-ui/src/bridge.ts`) and the studio adapter (`apps/web/src/pages/Synth/pluginbridge.ts`).
- **Where:** only `../cs-wavefeed` (branch `codex/wavefeed`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **A voice-state feed on demand:** a face asks the bridge for `voice` state of its node (`ParamBridge.voice?.subscribe(f)`, optional): for the Wavetable, one cycle of the first active voice's output after warp and FM (resampled to 256 points), its position and the note; for Psy FX, the sequencer's current step, lane values and the song frame (from `seqFrame` at the audible frame, swing and loop included). Only while a face subscribes; at most 30 updates a second; nothing allocated per block in the engine.
2. **The faces use it:** WT3's "what you hear" draws the real post-FM cycle when a note plays (the dashed raw frame stays as the reference when silent); FX3's playhead follows the engine's step.
3. **Tests:** the feed's shape and rate limit; a known Wavetable patch with FM gives a cycle different from the raw frame; the Psy FX step matches `seqAt` at the audible frame including a loop wrap; zero cost with no subscriber (structural: no copy happens).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/**`; keep host changes small and listed; no network, no spend, no browser. Rebuild the bundles.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test packages/plugin-ui apps/web/src/pages/Synth` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–3: Done, Blocked or Cancelled; Chrome checks for the coordinator; the commits; `path:line` cites.
