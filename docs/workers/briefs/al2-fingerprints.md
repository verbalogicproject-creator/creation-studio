# Task: AL2, fingerprints: Chromaprint for exact matches, our own landmark index for excerpts, and `identify`. Sol `high`, clone `../cs-al2`

You are an implementation worker on Creation Studio, a private psytrance DAW and media studio. Read `docs/reviews/how-it-works-2026-10-11.md` §7.13 (the AL track: its rules and the AL2 row), `packages/analysis/src/listen.ts` and `listen/` (AL0 and AL1: the `listen.report/v1` shape, how ffmpeg is called), and `packages/core/src/library.ts` (assets and their meta).
- **Where:** only `../cs-al2` (branch `codex/al2`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The rules (from §7.13)

Free and local; no call spends. Shipped code stays permissive: Chromaprint runs through our ffmpeg's `chromaprint` muxer (present: `ffmpeg -muxers`), never a linked GPL library; our landmark fingerprints are our own TypeScript, written from the published audfprint method (MIT; read the method, write our own). Every result records its tool and licence in `provenance`. Tests are structural on fixtures with known answers; measured numbers are never pinned.

## The task

1. **Chromaprint for exact matches** (`packages/analysis/src/fingerprint/chroma.ts`): the raw fingerprint (`-f chromaprint -fp_format raw`) of a file, its compact hash, and a similarity of two fingerprints (bit-error rate over the best alignment). Duplicate and re-encode detection: the same audio at another bitrate or with a few ms of silence trimmed still matches.
2. **Landmark fingerprints for excerpts** (`fingerprint/landmarks.ts`): a mono 11,025 Hz spectrogram, peak picking, pairs of peaks hashed as (f1, f2, Δt), an inverted index in SQLite (the library's database, a new table with a migration, or a file beside it under `STUDIO_DATA`), and a query that finds a 5 to 10 s excerpt (also level-changed or slightly filtered) in its source with the time offset, by counting aligned hash hits.
3. **Indexing:** fingerprint every audio asset and every render when it enters the library (a hook, cheap and idempotent, keyed by the asset's content hash), plus a backfill command `studio fingerprint --all` that reports progress and can resume.
4. **`identify`**: `studio identify <file|asset-id> [--excerpt]` and MCP `identify_audio`: exact duplicates (Chromaprint), "which take is this" (landmarks, with offset and confidence), and a copy check for generations (a new Lyria take that matches an existing asset or a reference track above a threshold is flagged in its listen report). Add an `identify` section to `listen.report/v1` (versioned, optional).
5. **Tests:** fixtures made by our own synths and ffmpeg (a render, its MP3 re-encode, a trimmed copy, a 6 s excerpt at −6 dB, an unrelated render): exact match found, re-encode matches, excerpt found at the right offset within one frame, the unrelated one never matches; index idempotent; the backfill resumes; provenance present.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `apps/web/**` (other lanes); never touch the user's library: tests use a throwaway `STUDIO_DATA`; no network, no spend. Your sandbox may deny `ffprobe`/`ffmpeg`: write the tests anyway, run what you can, and say which ones the coordinator must run.

## Gates

`npm run typecheck`; `npx vitest run packages/analysis packages/cli/test packages/mcp/test` (report the ones the sandbox blocks). Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; how fast fingerprinting is (seconds per minute of audio) and the index size per hour of audio; the commits; `path:line` cites.
