# @creation-studio/core

What every other package stands on: configuration, the library, the cost ledger and the providers.

| File | What |
|---|---|
| `config.ts` | Paths, `.env` loading (keys never leave the server), `STUDIO_DATA`, budgets (`STUDIO_DAILY_USD`, `STUDIO_CONFIRM_USD`) |
| `db.ts`, `library.ts` | SQLite library of assets with provenance; deleting a referenced asset is refused |
| `ledger.ts`, `prices.ts` | The cost ledger: estimate, reserve, settle to real usage |
| `generate.ts`, `models.ts`, `discover.ts` | Lyria generation and the model registry (every cloud call `store: false`) |
| `ffmpeg.ts`, `cache.ts`, `export.ts`, `presets.ts` | ffmpeg wrapper, caches, asset export with provenance, cue presets (`presets/*.yaml`) |
| `local.ts` | The local llama.cpp provider ($0, loopback only) |
| `anthropic.ts`, `copilot-cloud.ts` | Claude Haiku 5.5, the Copilot's paid option: estimate, then confirm |

**Rule:** never spend without the user's click. Every paid path estimates first and settles in the ledger.

## May import

Node built-ins, `@google/genai`, `yaml`. Never another workspace package and never `apps/*`: everything else depends on core, not the other way round.

**Known exception (to remove):** `library.ts` imports `sampleAssets` and the `Song` type from `../../synth/src/…` by relative path to find which songs use an asset. That makes a cycle (synth depends on core). The separation-of-concerns pass inverts it: whoever deletes an asset passes in the reference check, or the check moves to synth's `node/` (`docs/workers/briefs/soc-plan.md`).

## Tests

`npx vitest run packages/core` (uses a throwaway `STUDIO_DATA`).
