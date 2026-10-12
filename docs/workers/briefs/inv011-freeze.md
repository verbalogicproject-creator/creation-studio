# Task: INV-011, freeze and unfreeze a track (render the channel to an audio asset and play that in its place). Sol `high`, clone `../cs-freeze`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-011 and its sources (PLAN P3 A5 and F, the lite design note), `apps/web/src/pages/Synth/contextmenus.ts` near the disabled Freeze item ("On PC"), the offline renderer (`packages/synth/src/node/render.ts`, `renderSongToFile`, stems in `export.ts`), audio blocks and the audio player (how a lane plays an audio asset), the library (`packages/core/src/library.ts`: assets with meta and provenance), the render jobs (`packages/synth/src/node/jobs.ts`, `apps/server/src/render-worker.ts`), and `CLAUDE.md`'s rules.
- **Where:** only `../cs-freeze` (branch `codex/freeze`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Freeze a channel:** a render job renders that channel alone (its instrument, inserts and post-fader sends' dry part; the song's tempo and length; the master chain not included), to a 48 kHz float WAV asset in the library with meta `{ kind: "freeze", song, channel, songRevision, hash of the channel's patch and notes }`.
2. **Play the frozen audio in its place:** the channel gains a frozen state that the engine honours. While frozen, its instrument and inserts are bypassed and the asset plays through the channel's strip (fader, pan, sends) in sync with the transport. **If this needs a field in the song schema** (`channel.frozen?: { asset, hash }` or similar), do not change `packages/synth/src/schema/**`: write the exact field and its zod shape in your report as a request to the coordinator, and implement everything else against a small adapter that reads it, with tests on a local fixture that carries the field.
3. **Unfreeze** returns to live processing (one undo step); editing a frozen channel's notes or patch marks the freeze stale (the hash no longer matches) and the channel says so with a refreeze action; the page never plays a stale freeze silently.
4. **The CPU it saves:** report the engine load with the channel frozen against live, for the heaviest instrument (Psy FX with four voices, or the Wavetable with unison).
5. **The menu:** enable Freeze and Unfreeze in the channel context menu and the desk's mixer strip menu, with a progress line while rendering (the render job's progress) and a plain error if it fails.
6. **Tests:** the render is the channel alone (a fixture where another channel is loud stays out of it); the asset's meta; a stale hash after a note edit; unfreeze is one undo step; the engine bypasses the instrument while frozen (structural, no pinned levels).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (requests in the report instead); never `packages/synth/src/host/browser/**` beyond what playback of the frozen asset needs (another lane is adding CPU telemetry there: keep your change small and say exactly what you touched); never `packages/plugin-ui/**`; no network, no spend, no browser; never touch the user's library: tests use a throwaway `STUDIO_DATA`.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test apps/web/src/pages/Synth apps/server/test` (report tests blocked by ffprobe); `npm run bundle -w packages/synth`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–6: Done, Blocked or Cancelled; the schema request, exactly; CPU saved; the commits; `path:line` cites.
