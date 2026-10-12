# Task: DK3 AL0: the listening report from what we already measure (`listen.report/v1`, `studio listen`, MCP `listen_take`, spectrogram PNGs)

You are a Sonnet implementation worker on Creation Studio. Work only in `../cs-dk3-al0`, a local clone on branch `claude/dk3-al0`. Commit after each finished part, with a subject ending in "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push. **Never stop the lane for one gap:** build the rest, leave that piece out, report it.
Another lane (M, Sol) adds CLI and MCP tools in `packages/mcp/src/synth-tools.ts` and `packages/cli/src/song-tools.ts`. Yours go in your own files, so the merges don't collide.

## Why

Claude and the local model can't hear. AL0 gives them a measured report of a take or a song render, made only from tools we already have: no new install, no model, and nothing that spends. It is the first step of the AL track (`docs/reviews/how-it-works-2026-10-11.md` §7.13). Read only §4.2 of `docs/synth/research/ai-listening-2026-10-11.md`; it describes the report's shape.

## What exists (call it; don't change it)

- `packages/analysis/src/index.ts`:
  - `analyze(file): Analysis` (key, keyStrength, bpm, bpmConfidence, beats in seconds, lufs, truePeakDb, clippedSamples, tailSilence, duration), our own DSP plus ffmpeg;
  - `analyzeAsset` shows how a library id becomes a file (`getAsset`, `assetPath` from `@creation-studio/core`).
- `packages/analysis/src/report.ts`: `releaseReport(file)` (integrated LUFS, LRA, true and sample peak, per-channel RMS, clipping, DC, balance, low-band mono compatibility, tail).
- `packages/synth/src/node/render.ts`: `renderSongToFile(song, file, opts)`, and `getSong(id)` from `@creation-studio/synth/node`. This is how a Synth song becomes a WAV, free and local.
- ffmpeg 8 is on this PC with `ebur128` (momentary and short-term series with `metadata=1` or its framelog), `aspectralstats` (centroid, flatness, rolloff and flux per frame), `showspectrumpic` and `showcqt`.

## The task

**L1. The report** (`packages/analysis/src/listen.ts`, exported from the package index):
- `listen(input: { file } | { asset } | { song, fromBar?, toBar? }, opts: { detail?: "summary" | "bars" }): ListenReport`. A song is rendered to a temp WAV in the data folder's `renders/listen/` and cleaned up after.
- `ListenReport`, `schema: "listen.report/v1"`:
  - `summary`: duration, LUFS-I, LRA, true peak, crest, tempo with confidence, key with confidence, flags (clipping, DC, tail, mono issues);
  - `timeline`, one row per bar from the measured beats (4 beats a bar; for a song, its own tempo and meter): bar, start seconds, short-term LUFS, centroid, flatness, rolloff, flux, and an `events` list made by simple rules over the series ("drop at 32.0 s, +8 LU", "level falls 6 LU at bar 33");
  - `provenance`: for each block the tool (`analyze`, `releaseReport`, `ffmpeg ebur128`, `ffmpeg aspectralstats`), its version where known, and its licence;
  - every number carries its unit, either in the field name (`lufsS`, `centroidHz`) or a units map, and `measured` stays apart from anything judged (AL0 has no judged part).
- `toText(report)`: a compact text form, one header line and one line per bar with fixed columns, for a small model's context.
- `spectrogram(file, out, kind: "spectrum" | "cqt")` writes a PNG with `showspectrumpic` or `showcqt`.

**L2. The CLI and MCP:**
- **CLI** `studio listen <id|file> [--bars] [--text] [--png <file>] [--cqt]`, where the id is a take id or a song id (`song-…`). It goes in a new `packages/cli/src/listen-tools.ts`, registered by one line in `packages/cli/src/index.ts`.
- **MCP** `listen_take {id? , path?, detail?, text?}` returns the report (or its text form); add `spectrogram {id? , path?, kind?}`, which returns the PNG path. It goes in a new `packages/mcp/src/listen-tools.ts`, registered by one line in `packages/mcp/src/index.ts`. The descriptions end in "Free." and say the numbers are measured.

**L3. Tests** (`packages/analysis/test/listen.test.ts`). Make the inputs with ffmpeg `lavfi` (a sine, then silence, then a louder sine) in a temp folder:
- the timeline has the expected number of bars;
- a level jump shows up as an event;
- the units and provenance are present;
- `toText` gives one line per bar;
- the PNG file exists.
- **Don't pin measured numbers** (`CLAUDE.md` rules): check the order of values and their presence.

## Files you own

- New: `packages/analysis/src/listen.ts`, `packages/analysis/test/listen.test.ts`, `packages/cli/src/listen-tools.ts`, `packages/mcp/src/listen-tools.ts`.
- Edit:
  - `packages/analysis/src/index.ts` (the export only);
  - one registration line each in `packages/cli/src/index.ts` and `packages/mcp/src/index.ts`;
  - `README.md` (its CLI and MCP lists, one line each);
  - `docs/reviews/how-it-works-2026-10-11.md` §7.13 (mark AL0 done, when it is).
- Nothing in `apps/**` or `packages/synth/**`.

## Rules and gates

- Follow `docs/workers/rules.txt`. Never spend money, and never call Gemini or any cloud API.
- Gates:
  - `npm run typecheck`;
  - the focused tests: `npx vitest run packages/analysis packages/cli packages/mcp`;
  - `npm run build`.
- Never the whole suite, never `flock`, no browser, and no process left running.

## Report

- L1–L3: Done, Blocked (the reason and one question) or Cancelled.
- The commits (hashes and subjects).
- The files.
- The gate results with numbers.
- A sample `toText` output from a real take in the user's library. Read-only: run `studio listen` on one asset id from `studio list`, in your clone with `STUDIO_DATA` pointing at `~/creation-studio-data`, which is fine because it is read-only. Write no file there except the temporary render folder, and remove that.
- Cite `path:line`.
