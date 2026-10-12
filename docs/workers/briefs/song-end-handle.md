# Task: the song's end handle (`lengthBeats`), honoured by playback, export and the ruler. Sonnet, clone `../cs-songend`

You are an implementation worker on Creation Studio, a private psytrance DAW. The coordinator has just added `lengthBeats?: Beats` to the song (`packages/synth/src/schema/song.ts`; settable with `{ op: "set", field: "lengthBeats", value }`; absent means the end follows the last block, exactly as today; see `packages/synth/test/song-length.test.ts`). Read the playlist extras merge (`apps/web/src/pages/Synth/playlistsections.ts`: `arrangementEnd`, `dragLoopHandle`; `playlist.ts`: `songLength`), the ruler's "End" marker in `PlaylistView.tsx`, and the export path (`packages/synth/src/node/export.ts`) and the render length.
- **Where:** only `../cs-songend` (branch `claude/songend`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The items

1. **`songLength()` and `arrangementEnd()` read `lengthBeats` when it is set,** and fall back to today's derivation when it is absent. One shared helper so the page, export and render agree (if a helper belongs in `packages/synth` for export to use, put it outside `schema/**`, for example `packages/synth/src/length.ts`).
2. **The handle:** the ruler's "End" marker becomes a handle like the loop handles: drag snaps to bars (Alt frees it, the adaptive grid otherwise), keyboard arrows move it by a bar, a double-click or the menu resets it to "follow the last block" (sets the field back to absent); one undo step per drag. Blocks past the end are drawn dimmed, never deleted.
3. **Export and offline render** stop at the song's end when it is set (and include the reverb tail as today).
4. **Tests:** the helper with and without the field; a drag is one undo step; reset returns to absent; an export of a song with an early end is that long (a structural length check).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (the field is done); never `packages/synth/src/host/**`, `packages/plugin-ui/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/pages/Synth apps/web/src/desk packages/synth/test/song-length.test.ts packages/synth/test/export.test.ts` (report tests blocked by ffprobe); `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Items 1–4: Done, Blocked or Cancelled; Chrome checks for the coordinator; the commits; `path:line` cites.
