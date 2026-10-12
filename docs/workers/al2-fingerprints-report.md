# AL2 fingerprints — implementation worker report

Date: 2026-10-12. Clone: `cs-al2`, branch: `codex/al2`. No push, network, spend, user-library access, browser or persistent server.

## Parts 1–5

| Part | Status | Implementation/evidence |
|---|---|---|
| 1. Chromaprint | Done | `packages/analysis/src/fingerprint/chroma.ts:13` reads raw uint32 words through the ffmpeg muxer; `:7` compact SHA-256; `:34` best-alignment bit-error rate. Known render, MP3 re-encode and 9 ms trim match. |
| 2. Landmarks and SQLite index | Done | `packages/analysis/src/fingerprint/landmarks.ts:18` peak picking, `:65` original peak-pair hashing, `:87` streaming mono 11,025 Hz extraction; `packages/core/src/db.ts:56` additive migration; `packages/analysis/src/fingerprint/index.ts:147` aligned hash query. Six-second level-changed and mildly filtered excerpts resolve within one 23.220 ms frame. |
| 3. Indexing and backfill | Done | `packages/core/src/library.ts:147` shared audio/render ingest hook; `packages/analysis/src/fingerprint/index.ts:82` content-hash idempotence and aliases; `:103` references indexed in place; `:113` resumable, uncapped backfill with progress and per-asset failures. No paid generation is retried due to a fingerprint failure. |
| 4. Identify and copy check | Done | `packages/cli/src/fingerprint-tools.ts:17`, `packages/mcp/src/fingerprint-tools.ts:6`, `packages/analysis/src/fingerprint/index.ts:223`. `packages/analysis/src/listen.ts:88` optional independent `listen.identify/v1`; `:302` current-index lookup; `:364` text copy flag. New Lyria-like fixtures cache flags on ingest and get full matches, offsets and provenance in listen reports. |
| 5. Fixtures and verification | Done | `packages/analysis/test/fingerprint.test.ts:20` own synth render; `:66` exact/re-encode/trim; `:75` excerpt offsets; `:86` unrelated/silence rejection; `:98` idempotence; `:111` backfill interruption and failure recovery; `:130` reference/copy/provenance. CLI and MCP contract tests are separate. |

The landmark code is original TypeScript, with no audfprint or GPL library dependency. Provenance records the actual ffmpeg version and GPL-enabled system build as a helper process; Chromaprint's MIT/LGPL attribution and our method reference are kept separately.

## Measurements

`node --import tsx packages/analysis/scripts/bench-fingerprint.ts` creates a fresh throwaway `STUDIO_DATA`, renders 60 seconds through our FM synth and removes its scratch data afterward (`packages/analysis/scripts/bench-fingerprint.ts:8`). Measurements include helper startup and file hashing; the original synth render time is excluded.

| Quantity | Measured |
|---|---:|
| Index wall time / minute audio | 0.2353 s |
| Fingerprint extraction + SQLite storage | 0.1902 s |
| Landmark pairs / minute fixture | 4,773 |
| Added SQLite bytes / minute fixture | 122,880 |
| Extrapolated index bytes / hour | 7,372,800 (7.37 MB, 7.03 MiB) |
| Cached/idempotent indexing | 0.0227 s |
| Six-second filtered excerpt query | 0.1207 s |
| Known / returned excerpt offset | 5.137 / 5.13161 s |

Index size includes page allocation and both inverted/per-recording indexes. The per-hour figure is a linear extrapolation from one minute, not an hour-long or large-library benchmark. Thresholds and real-world recognition across mixed psytrance tracks, room noise, pitch shifts and time stretching are uncalibrated; the tests establish only the specified generated fixture answers. No measured speed, size or confidence is pinned by tests.

## Gates

- `npm run typecheck`: passed.
- `npx vitest run packages/analysis packages/cli/test packages/mcp/test`: passed, 22 files / 134 tests.
- Extra focused library regression: `npx vitest run packages/analysis/test/fingerprint.test.ts packages/core/test/library-provenance.test.ts packages/core/test/library-references.test.ts packages/core/test/library-render-provenance.test.ts`: passed, 4 files / 36 tests.
- Sellable licence audit: passed with disposable data through `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`. The `npm run studio` wrapper was blocked by tsx's Unix IPC socket (`listen EPERM`); the loader entry point needs no listener and runs successfully.
- ffmpeg/ffprobe: no fingerprint or focused test blocked by the sandbox. The coordinator need not rerun a blocked audio test; normal review/merge gates still apply.
- No whole-suite run or web build/browser check (no web/schema edits).

## Commits and gaps

**Commits: none.** The required commit was attempted; git could not create `.git/index.lock` because this sandbox exposes `.git` read-only (`Read-only file system`). Code and docs are preserved in the clone, uncommitted. No permission escalation or sandbox workaround was attempted. The coordinator must commit this diff with the required trailer:

```text
AL2: index audio fingerprints and identify duplicates and excerpts

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

The no-network rule prevented opening the primary audfprint repository/method publication. I read the repository's existing method description at `docs/synth/research/ai-listening-2026-10-11.md:227` and wrote our own spectrogram/peak/pair/aligned-vote implementation from that description. Primary-source method reading/verification remains a coordinator gap; no reference code was copied and no dependency fetched.

Safe to test the CLI/MCP implementation in this clone with throwaway data. The studio server was not built or started. Nothing is left running. Import/reference/backfill commands mutate whichever library `STUDIO_DATA` selects, so the coordinator should deliberately choose its test folder.
