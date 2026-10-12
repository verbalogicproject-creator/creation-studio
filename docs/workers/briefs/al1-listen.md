# Task: AL1, the listener grows ears: per-bar musical analysis, A/B diff, region listening, and the CLI/MCP tools. Sonnet, clone `../cs-al1`

You are a Sonnet implementation worker on Creation Studio.
- **Where:** work only in `../cs-al1` (branch `claude/al1`).
- **Commits:** commit after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"). Never push.
- **Gaps:** never stop for one gap.

## Why

Claude and the local model can't hear. AL0 gave them a measured report (`packages/analysis/src/listen.ts`: `listen()`, `listen.report/v1`, `toText`, `spectrogram`; CLI `studio listen`; MCP `listen_take`). AL1 adds the musical layer: what is played, where, how tight, and what changed.

## Read only this

- `docs/reviews/how-it-works-2026-10-11.md` §7.13 (the AL track; the AL1 row).
- `docs/synth/research/ai-listening-2026-10-11.md` §4 (the design: three tiers, one report, `measured` kept apart from `judged`).
- `packages/analysis/src/listen.ts` (AL0) and `packages/analysis/src/dsp.ts`:
  - `onsetEnvelope`, the tempo and beats function, `chroma(x, sr) → { profile, tuningCents }`;
  - the key estimate;
  - our own DSP, no new dependency.
- `packages/analysis/src/index.ts` `analyze()`.
- For songs: `packages/synth/src/inspect.ts` (`inspect_region`) and `renderSongToFile` (`packages/synth/src/node/render.ts`).

## The task (pure TypeScript, our own DSP: no Python, no new dependency)

**1. The bar timeline grows** (in `listen.ts`, or new modules under `packages/analysis/src/listen/`). Per bar:
- band energies in dB: sub < 60, low 60–250, low-mid 250–2k, high-mid 2–6k, air > 6k;
- crest factor;
- onset count and density;
- **timing:** onsets' offsets from the 1/16 grid (mean and spread in ms) and **swing** (the late share of off-beat 1/16s);
- **chord:** from beat-synchronous chroma against major, minor, sus and power templates, with a confidence;
- **key over time:** a sliding 8-bar key with a confidence;
- **repeats:** bars whose chroma and band profile match an earlier bar (the "same as bar 5" label), so sections show up.
- **Events gain:**
  - "kick and bass overlap" (sub-band masking on beats where both are strong; a simple rule);
  - "the drop" (the largest rise in low and sub energy with an onset-density jump);
  - "breakdown" (low energy falls for 4 bars or more).

**2. A/B and regions:**
- `listenDiff(a, b) → { summaryDelta, bars: [{bar, deltas}], biggest: top 10 changes ranked }`, aligned by bar, for two takes or two renders.
- `listenRegion(songId, fromBar, toBar)`: render that region of the song (free, local), listen, and return the report beside `inspect_region`'s symbolic view of the same bars: notes per channel and the playing patterns, as `{ measured, intended }`, so a model can compare what was written with what sounds.

**3. Text for small models:** `toText` gains the new columns in a fixed order, fitting 8k tokens for a 64-bar track. Add `toText(rep, { columns })` to choose the columns.

**4. The CLI and MCP:**
- CLI: `studio listen <id|file> --bars` shows the new columns; `studio listen diff <a> <b>`; `studio song listen <id> --from-bar --to-bar`.
- MCP: `listen_diff {a, b}`, `listen_region {id, fromBar, toBar}`. These go in the existing `packages/cli/src/listen-tools.ts` / `packages/mcp/src/listen-tools.ts`. The descriptions say the numbers are measured and the calls are free.

**5. Tests** on rendered fixtures. Use the synth engine to render known material (the psy template, a known chord progression on the Lite Synth, a swung hat pattern) and ffmpeg `lavfi` tones, so the ground truth is exact:
- the chord names on a I–V–vi–IV progression;
- swing measured close to the swing that was written (a tolerance, not a pinned number);
- repeats found for a repeated 4-bar loop;
- the overlap event when kick and bass share the sub;
- `listenDiff` ranks a 6 dB level change on one bar first.
- Never pin measured numbers.

## Files you own

`packages/analysis/src/**` (`listen.ts` and new files), `packages/analysis/test/**`, `packages/cli/src/listen-tools.ts`, `packages/mcp/src/listen-tools.ts`, the README's listening lines, and the AL1 row in `docs/reviews/how-it-works-2026-10-11.md` §7.13 (mark it done when it is).

## Gates

- `npm run typecheck`, `npx vitest run packages/analysis packages/cli packages/mcp`, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser, and no paid or cloud call.
- `~/creation-studio-data` is read-only for you.
- Follow `docs/workers/rules.txt`.

## Report

- Parts 1–5: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- A sample `toText` of the psy template's 16 bars.
- The gates.
