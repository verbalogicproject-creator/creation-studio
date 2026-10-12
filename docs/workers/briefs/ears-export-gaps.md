# Task: two gaps found by the docs pass: Ears' live identify, and the export options in the CLI and MCP. Sonnet, clone `../cs-gaps2`

You are an implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** only `../cs-gaps2` (branch `claude/gaps2`). **Commit** after each item ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The gaps (found in the code by the docs worker; verify first)

1. **Live identify is not connected:** `apps/server/src/ears.ts` keeps its default "unavailable" adapter, `bindLiveFingerprint` is never called, so `/api/ears/identify` answers 503. Bind it at server start to AL2's landmark index (`packages/analysis/src/fingerprint/`: the query for an excerpt, its offset and confidence), so the Ears window's Identify key answers "this is take X at 1:23" or "no match" on the user's library. Test with a throwaway `STUDIO_DATA`: index a fixture render, post an 8 s excerpt of it, get the match and offset; an unrelated excerpt gives no match.
2. **Export options in the CLI and MCP:** the Export sheet and `ExportOptions` take `format` (`s16`, `s24`, `f32`) and `sampleRate` (44100 or 48000), but `studio song export` and MCP `export_song` do not. Add `--format` and `--rate` to the CLI and `format` and `sampleRate` to the MCP tool, with the same validation; tests on the arguments and a short real export where ffmpeg is available (report if your environment blocks it).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/**`, `packages/plugin-ui/**`, `packages/synth/src/host/**`, `packages/synth/src/engine/**`; no network, no spend, no browser; never the user's library.

## Gates

`npm run typecheck`; `npx vitest run apps/server/test packages/analysis packages/cli/test packages/mcp/test packages/synth/test/export.test.ts`. Never the whole suite, never `flock`, nothing left running.

## Report

Each gap: Done, Blocked or Cancelled; the commits; `path:line` cites.
