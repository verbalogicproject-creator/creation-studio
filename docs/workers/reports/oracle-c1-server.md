# Oracle C1 lane C — server, CLI and MCP

Date: 2026-10-13. Checkout: `cs-oracle-server`, branch `codex/oracle-server`. Work is uncommitted; no push.

## Numbered parts

1. **Blocked at the boundary gate; implementation done.** `gpu.ts` owns one lazy broker, defaults to `idleBroker()`, permits test injection, installs the Qwen gate and exposes status, job, SSE, cancel, pause/resume and release. Mounted under the existing API guard. GETs read only. SSE snapshots events immediately, writes them in order and unsubscribes on disconnect. **Named blocker: server GPU dependency declaration.** `apps/server/package.json` does not declare `@creation-studio/gpu`; that manifest is outside the lane's owned files. The coordinator must add `"@creation-studio/gpu": "*"` to dependencies and update the corresponding lockfile entry as appropriate. No boundary allow-list was weakened. The unnecessary CLI GPU type import was removed, resolving the other initial dependency failure.
2. **Done.** POST resolves the parent with `ensureWav`, submits Demucs with `{asset}` context and ingests completion events in the background. Each saved stem has `parentIds`, title, stem role, `htdemucs_ft`, Demucs/MIT provenance dated 2026-10-13 and a $0 ledger row. Actual asset rights inherit from the parent; MIT records the separator's licence, not ownership of the parent's audio. Total GPU time is divided across output ledger rows so summing them counts the job once. Cache lookup groups complete outputs by job, content hash, model and four/vocals-only mode. Duplicate content under another parent id reuses stem ids and returns references to the requested parent. Simultaneous submissions and repeated completion events are deduplicated. Missing/malformed outputs report failed. GET reports saved results without ingestion; previously saved jobs remain readable after route/server reinitialization. An un-ingested completed job after a restart reports a recovery instruction: split again.
3. **Done.** `groove.ts` is exported by analysis. Drums use `fineOnsets`, attack-window band powers, GM 36/38/42 and a sixteenth grid; velocity is derived from attack energy. Bass uses Basic Pitch, integrates the MIDI tempo map into seconds, applies the requested grid, keeps the strongest note per step, folds pitches by octaves into 28–52, drops durations below 1/32 and trims sustained overlaps. `startSeconds` establishes beat zero and excludes earlier attacks. The route returns notes only. Missing Basic Pitch retains the existing message found in `packages/labs/src/index.ts`: `Basic Pitch isn't installed (see README: Python helpers).`
4. **Done.** `setLocalGate` waits before the llama.cpp request, reports busy with a waiting reason, and releases on success or request failure. Without an installed gate the existing request path is unchanged. Acquisition refusal propagates without calling llama.cpp or recording an attempted chat. `recordLocal` is implemented in `localgen.ts` and re-exported through the already public `local.ts`, keeping edits within ownership.
5. **Done.** Registered `studio gpu status|pause|resume|release`, `studio stems <asset> [--two vocals]` and `studio groove <asset> --part drums|bass --bpm N`. All use server HTTP routes and the configured studio token. Stems polls every 250 ms until saved references or a terminal error; a 30-minute wait limit reports the still-active job and cancellation route. Groove allows the existing Basic Pitch helper's long runtime.
6. **Done.** `split_stems` and `groove_capture` use `LIVE_URL`, describe their $0/local operation, require no browser bridge, and report server errors. MCP splitting also waits for saved references or returns cached stems immediately.

## Files

- Server: `apps/server/src/{gpu,stems,groove}.ts`; imports and mount lines in `app.ts`.
- Server tests: `apps/server/test/{gpu,stems,groove}.test.ts`.
- Analysis: `packages/analysis/src/groove.ts`, its export in `index.ts`, `packages/analysis/test/groove.test.ts`.
- Core: `packages/core/src/{localgen,local}.ts`; `packages/core/test/{localgen,local}.test.ts`.
- CLI: `packages/cli/src/gpu-tools.ts`, registration in `index.ts`.
- MCP: the two tools and their local media HTTP helper in `packages/mcp/src/index.ts`.
- This report.

No GPU package, schema, command or validation files changed. HANDOFF/LABS edits are outside this lane's ownership; this report supplies the coordinator's handoff.

## Gates and evidence

- Node `v22.23.3`, npm `10.9.9`.
- `npm run typecheck`: passed.
- Required focused command: `npx vitest run apps/server/test/{gpu,stems,groove}.test.ts packages/analysis/test/groove.test.ts packages/core test/boundaries.test.ts` — **99 passed, 1 failed; 13 files passed, 1 failed**. The sole failure is `test/boundaries.test.ts` → declares every workspace package it imports: `apps/server -> gpu`.
- After snapshotting mutable broker events before asynchronous SSE writes, reran typecheck and the affected GPU/stems suites: **12 tests passed in 2 files**. No further boundary rerun was needed; the manifest blocker remains unchanged.
- `git diff --check`: passed.
- Tests use fake brokers, generated WAV bytes, synthetic band-limited bursts, fake MIDI transcription, fake fetch and mocked media probing/fingerprinting. MCP callbacks are exercised with stdio connection disabled. No real server listener, GPU, Python model, browser, network or paid call was started. Never ran the full suite or flock.

## Coordinator work and unverified behavior

1. Add the server dependency above; rerun the boundary gate on the merge. This is the only known worker-gate blocker.
2. After lane A lands, replace `makeBroker`'s single `idleBroker()` expression with `createBroker(...)` and its import. The idle broker found in the repo refuses submissions and has no-op pause/unload/acquire methods; actual scheduling is not claimed here.
3. Run the plan's GPU smoke test, including Demucs full/vocals-only outputs, Qwen waiting/release, pause and cancellation, with no worker wave running. Verify the real helper's role names, file metadata, startup and completed-job recovery behavior.
4. Coordinator browser/ear checks: Split stems → place_stems → one undo; Groove → user's Drum Kit/Psy Bass. Classification accuracy on real/polyphonic loops is **unverified**; synthetic fixtures establish class/grid contracts, not producer-grade transcription. Basic Pitch is not run here.

**Not safe for live testing yet:** no server is built/started by this lane, and the broker is intentionally idle until the coordinator swaps it. No audible audition was made or written outside this checkout.

## Proposed commits (coordinator makes them)

1. `Oracle C1: add GPU routes, Qwen gate and free local accounting — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `Oracle C1: ingest and cache Demucs stems with provenance — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `Oracle C1: capture grooves and expose free CLI and MCP tools — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

Include this report with the third commit and the coordinator-owned dependency fix with the first. Nothing was committed by Codex.
