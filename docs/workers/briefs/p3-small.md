# Task: three Phase 3 items: playlist lane mute and reorder (P3.1), export options and the release report (P3.3), the duck "Reduction" readout (P3.7). Sonnet, clone `../cs-p3`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand, a desk of floating windows over a song edited only through command envelopes). Read `docs/reviews/implementation-plan-2026-10-11.md` Phase 3 (P3.1, P3.3, P3.7 and their INV sources in the inventory it cites) and `CLAUDE.md`'s rules (the song is the bus; zustand selectors return primitives or are memoised; no native select, no middle dots).
- **Where:** only `../cs-p3` (branch `claude/p3`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The items

1. **P3.1 Playlist lanes: mute and reorder** (`apps/web/src/pages/Synth/parts/PlaylistView.tsx` and the desk's playlist window): a mute latch per lane (the lane's `muted` already exists in the song) and reordering by drag on the lane header and by keyboard (Alt+Up/Down on a focused header), each one undo step through the existing generic commands (`update`/`move` on `lanes`; never a new command in `commands.ts`: if the generic ops cannot express a move, stop and say exactly what is missing). The engine already honours `muted`; check it with a render test.
2. **P3.3 Export: options and the release report** (the desk's Export window `apps/web/src/desk/windows/tools.tsx` and the export path `packages/synth/src/node/render.ts` or the export route): WAV 16-bit, 24-bit or 32-bit float; 44.1 or 48 kHz (resampled with ffmpeg's soxr when it differs from the engine's rate). After an export, show the release report beside the file (`releaseReport` in `packages/analysis`: integrated loudness, true peak, LRA, with the plain targets −14 LUFS and −1 dBTP for streaming), and include it in the export result.
3. **P3.7 Duck "Reduction" readout:** where a compressor is keyed (a sidechain), show its gain reduction live on the strip or insert row (`apps/web/src/pages/Synth/parts/TrackFxSheet.tsx` has a start; the desk's mixer insert rows too), read from the comp's `reduction` meter through the analysis or meter feed, never written by the page. LABS §67 notes the meter reads 0.99 on silence in a probe: treat a reading with no input signal as "no signal", not as full reduction.
4. **Tests** for each: the commands an action produces (one undo step), the export options' arguments and the report's presence, the readout's silence rule.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/host/**` (another lane is in the transport); never `packages/plugin-ui/**`, `apps/web/src/desk/{copilot,glassbox,findings,ears}/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk apps/web/src/pages/Synth packages/synth/test/render.test.ts packages/analysis` (report tests your environment blocks); `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Items 1–4: Done, Blocked or Cancelled; Chrome checks for the coordinator; the commits; `path:line` cites.
