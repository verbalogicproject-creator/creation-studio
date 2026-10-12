# Task: INV-047, playlist extras: a sections row, song-length handles, pattern search and adaptive snap. Sonnet, clone `../cs-plx`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand; the song is edited only through command envelopes). Read `docs/reviews/docs-inventory.md` INV-047 and its sources (HIAF phase 5, STI, DSN), `apps/web/src/pages/Synth/parts/PlaylistView.tsx` (the desk reuses it; the pattern strip has only a kind filter today, about `:520`), `apps/web/src/pages/Synth/playlist.ts` (the playlist commands, including today's lane mute and reorder), and `CLAUDE.md`'s rules (zustand selectors return primitives or are memoised; no native select; no middle dots).
- **Where:** only `../cs-plx` (branch `claude/plx`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The items

1. **Sections row:** above the lanes, named sections (Intro, Build, Drop, Break, Outro or any name) as ranges on the timeline: add, rename, resize and delete, each one undo step. **If the song has no field for sections,** do not change `packages/synth/src/schema/**`: store them where the song already keeps free-form data if such a place exists, otherwise write the exact field you need in the report as a request to the coordinator and build the row against a small adapter with tests on a fixture.
2. **Song-length handles:** the song's end (and the loop range, if the transport has one) drawn as handles on the ruler; dragging snaps to bars; one undo step per drag.
3. **Pattern search:** a search field in the pattern strip filtering by name and kind together, keyboard reachable, the result count shown.
4. **Adaptive snap:** the snap grid follows the zoom (bars when zoomed out, beats, then 1/4 and 1/16 when zoomed in), shown on the ruler; Alt while dragging disables snap; the current grid named in the toolbar.
5. **Tests:** the commands each action produces (one undo step), the snap grid at several zoom levels, the search filter.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/host/**`, `packages/plugin-ui/**`, `apps/web/src/desk/{copilot,glassbox,findings,ears}/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/pages/Synth apps/web/src/desk`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Items 1–5: Done, Blocked or Cancelled; any schema request, exactly; Chrome checks for the coordinator; the commits; `path:line` cites.
