# Task: INV-051, the modulation recorder: record a macro or control move while playing, kept as one automation envelope on stop. Sonnet, clone `../cs-modrec`

You are an implementation worker on Creation Studio, a private psytrance DAW (the song is edited only through command envelopes; automation and painted shapes are cabled through `connections`). Read `docs/reviews/docs-inventory.md` INV-051 and its sources (HIAF phase 6), the parameter menu's "Automate" and "record-automation" (`apps/web/src/pages/Synth/pluginbridge.ts`, the armed set), `packages/synth/src/host/record.ts`, the shapes (`packages/synth/src/shape.ts`, `song.shapes`), the Macros window (`apps/web/src/desk/windows/panels.tsx`) and the phone page's Macros tab, and how the transport's Record key works for notes (`apps/web/src/desk/performance/`). First check what already exists: if part of this is built, finish it rather than duplicating it, and say what you found.
- **Where:** only `../cs-modrec` (branch `claude/modrec`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **Arm and record:** a record latch on each macro and surface control (and the existing "record automation" on a parameter's menu, if it is not already wired to recording), active while the transport plays: the moves are captured with their song beat (thinned to at most one point per 1/64 beat and by a small value tolerance), nothing written to the song while recording.
2. **On stop:** one envelope per recorded control as a painted shape layer (or the existing automation form, whichever the engine plays today) cabled to its target, written in one command envelope (one undo step); recording over an existing take replaces only the recorded range.
3. **Visible:** recorded envelopes show in the Shape editor and as a lane overlay where the playlist draws automation (if it does; otherwise only the Shape editor, and say so).
4. **Tests:** thinning, the replace-the-range rule, one envelope per control in one undo step, nothing written during recording.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (if a field is missing, write the exact request in the report); never `packages/synth/src/host/**` (another lane is there: read it, do not change it), `packages/plugin-ui/**`, `PlaylistView.tsx` beyond a read-only overlay hook if needed; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/pages/Synth apps/web/src/desk packages/synth/test/record.test.ts packages/synth/test/shape*.test.ts`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–4: Done, Blocked or Cancelled; what already existed; any schema request; Chrome checks for the coordinator; the commits; `path:line` cites.
