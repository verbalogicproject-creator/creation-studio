# Task: the live output passes 0 dBFS while playing. Find why and fix it. Sol `high`, clone `../cs-overs`

You are an engine worker on Creation Studio, a private psytrance DAW (a render-ahead engine in a Worker, a player AudioWorklet, a light live engine for monitoring when stopped, shared monitoring through the song's graph when playing; LABS §62, §66 option A: the shared graph holds the master limiter at −1 dBFS).
- **Where:** only `../cs-overs` (branch `codex/overs`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The evidence (the coordinator's keys gate in Chrome, 2026-10-12; `docs/reviews/keys-gate-run2.json`)

The director's output tap (`apps/web/src/debug/output.ts`: an AnalyserNode branch on "the final node feeding the context destination", peak over 150 ms after a note) read, for every instrument on the "Browser checks" song:
- **light mode (stopped):** −107 to −5.9 dBFS, never above −1;
- **shared mode (playing the song, a note pressed):** −1.1 to **+4.7 dBFS**, over −1 dBFS on 249 of 250 presses, for every instrument, including Sample Synth.

So either the song's master exceeds the limiter's ceiling in the browser path, or the tap reads a node that is not the limited output (for example a meter, a gain after the limiter, or the sum of the player and the light engine), or the live note in shared mode joins after the limiter.

## The task

1. **Find the final node and the limiter:** trace from the player worklet's output to `context.destination` (`packages/synth/src/host/browser/transport.ts`, `transport-player.ts`, `apps/web/src/pages/Synth/audio.ts` where the tap is attached), and where the master limiter runs (`packages/synth/src/engine/compile.ts`, the master patch). State what the tap reads.
2. **Offline proof:** render the check song's starter content offline (`renderSongToFile` or the engine directly, 16 bars, as `apps/web/scripts/audition-sounds.ts` does), with and without a held live note through the same shared-monitoring path if it can be driven offline; report the master peak (true peak if you can, 4x oversampled) and the integrated loudness. If offline stays at or below −1 dBFS and the browser path does not, the fault is in the browser path; if offline also passes it, the fault is in the engine or the song.
3. **Fix the cause,** smallest change: the limiter last before the destination with nothing after it but a unity tap; live notes in shared mode entering before the master chain; the tap on the true final node. Never lower the song's levels to hide it.
4. **A test** that fails before the fix: the browser transport's node graph (with a fake AudioContext, as the existing transport tests do) has the limiter's output as the only input of the destination, and the tap reads that node; plus an engine-level test that a hot song with a held shared-mode note stays at or below the ceiling (a structural assertion, not a pinned level).
5. LABS: what the tap read, the cause, the fix.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**`, `packages/synth-dsp/dsp/psyfx*` (another lane), `apps/web/src/desk/**`; no network, no spend, no browser. Rebuild the runtime bundles (`npm run bundle -w packages/synth`) if you change `packages/synth/src/host/**` or the engine.

## Gates

`npm run typecheck`; `npx vitest run packages/synth/test apps/web/src/debug apps/web/src/pages/Synth/audio.journeys.test.ts` (report tests your sandbox blocks with ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; the cause in one paragraph; peaks before and after (offline); the commits; `path:line` cites.
