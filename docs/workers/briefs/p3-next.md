# Task: P3.2 pack MIDI patterns into the drum roll, and the release report for CLI and MCP exports. Sonnet, clone `../cs-p3b`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/implementation-plan-2026-10-11.md` (P3.2 and its INV-055 source in the inventory it cites), `packages/synth/src/midi/` (the MIDI file reader and drum mapping), `apps/server/src/packs.ts` (sample packs indexed in place, never copied or committed), and the P3.3 merge (`packages/synth/src/node/export.ts`: `ExportOptions.releaseReport` is injected; the server's render worker passes the analysis package's `releaseReport`).
- **Where:** only `../cs-p3b` (branch `claude/p3b`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The items

1. **P3.2:** MIDI files found in an indexed sample pack appear in the desk's Samples and kits window (and the phone page's picker) as drum patterns; one click loads a pattern into the selected Drum Kit track's drum roll as a new pattern (one undo step, existing generic commands), mapped by General MIDI drum notes onto the kit's 8 pads with the existing drum mapping; unmapped notes are listed, never silently dropped. A preview plays the pattern on the selected kit without changing the song. Pack files are read in place; a pack's MIDI never enters the library or git.
2. **Release report for the CLI and MCP exports:** `studio export` and MCP `export_song` pass the analysis package's `releaseReport`, so their results include the report like the server's; print it as plain lines in the CLI (integrated LUFS, true peak, LRA, against −14 LUFS and −1 dBTP).
3. **Tests:** a fixture pack with a small GM drum MIDI file (generated in the test, never a real pack's file): it lists, loads into a new pattern in one undo step, maps known notes, lists unmapped ones; the CLI and MCP export results carry the report.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/host/**`, `packages/plugin-ui/**`, `apps/web/src/desk/{copilot,glassbox,findings,ears}/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk apps/web/src/pages/Synth apps/server/test packages/synth/test/midi*.test.ts packages/synth/test/export.test.ts packages/cli/test packages/mcp/test` (report tests your environment blocks); `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Items 1–3: Done, Blocked or Cancelled; Chrome checks for the coordinator; the commits; `path:line` cites.
