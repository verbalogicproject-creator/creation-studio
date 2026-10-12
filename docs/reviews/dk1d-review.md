# DK1d review, with improvements for DK1e (2026-10-11)

*A concise stage review by the coordinator.*

## What DK1d built

**`schema/persist.ts`:**
- **`Project`** (`.csp`): the song (upgraded through `migrateSong` on read), carried user Sounds, presets and kits, the workspace, and a media manifest (`MediaEntry`: builtin or library, sha256, `media/<sha256>.<ext>`, provenance).
- **`CSPZ_LIMITS`.**
- **`JournalEntry`**, and **`replayDecision`**, the journal's replay rule:

  | Decision | When |
  |---|---|
  | `apply` | The entry is based on the song's current revision |
  | `done` | The server already has it (its idempotency key) |
  | `branch` | The song moved on: never discard, never force |
  | `refuse` | It was made against an older song format |

- **`VersionInfo`**.
- **`RenderJob`**, with `JOB_TRANSITIONS`.

**`project.ts`:**
- `mediaOf` and `remapAssets` cover audio patterns, Drum Kit pads, Sample Synth samples and their source, and takes.
- `buildProject` requires a manifest entry for every sample.
- `readProject` refuses in words a file that isn't a project, a damaged one, or one from a newer studio; it upgrades old songs.
- `importSong`: a new id, revision 0, assets relinked; missing media are reported and kept.
- `packCspz` stores media uncompressed.
- `unpackCspz`:
  - accepts only `project.json` and `media/<sha256>.<ext>`, so no path can climb out of the folder;
  - checks counts and sizes from the zip's directory before inflating;
  - refuses non-zips in words.
- `verifyMedia` checks the sha256s, with the hasher passed in.

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major | A song never records which Sounds it came from (`apply_sound` copies their content), so "the user Sounds a song uses" cannot be computed | The project carries what the caller passes. The P1.4 save dialog offers "Include my Sounds and presets", off by default. Later, a Sound could stamp `sourceSound` on the channel; noted, not scheduled |
| 2 | Minor | `synth-core.js` grew by 19 KB (fflate and the project code), because the browser bundle takes the whole package index | Acceptable now. DK2 C can split the browser runtime's entry from the index if start-up time suffers |
| 3 | Minor | `MediaEntry.id` is looser than `Id` (built-in kit ids contain `/`), so it refuses `..` explicitly | Done, with a test through the archive path |
| 4 | Minor | `replayDecision` needs the server's recent idempotency keys, which today live in memory per process | DK2 lane A: persist the recent keys beside the song (bounded), so a restart doesn't turn `done` into `branch` |

## Improvements carried into DK1e and DK2 A

1. The P1.4 routes, CLI and MCP are built on `buildProject`, `readProject`, `importSong`, `packCspz`, `unpackCspz` and `verifyMedia`. The server supplies the library lookup by sha256 for `assetMap`.
2. The journal (P1.1) stores `JournalEntry`. A `branch` saves the edits as a version named "Recovered edits". The Recover dialog lists `refuse` entries read-only.
3. The render-job runner (P1.2) enforces `JOB_TRANSITIONS`; progress only rises.
4. DK1e: the Project window (Versions, Recover, Missing media) goes into the window registry.

## Gates

- 146 test files and 2,588 tests passed (25 skipped); the new `dk1d.test.ts` has 13.
- Typecheck, build and the sellable audit passed.
- The browser bundles were rebuilt.
