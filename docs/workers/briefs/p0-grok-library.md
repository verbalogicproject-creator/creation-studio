# Task: Phase 0 fixes D3 (deleting an asset that is still used) and D5 (true provenance per ingest source)

You are an implementation worker on Creation Studio (a private web DAW and media studio: Node 22 + tsx, Hono server, React 19 web app, vitest, SQLite via node:sqlite).
Infer the scope from this brief and do the whole job without asking questions.
Work only in this worktree (`../cs-grok`, branch `grok/p0-library`). Commit after every finished item; end each commit message with
"Co-Authored-By: Grok Build <noreply@x.ai>". Never push. Two other workers are changing other files at the same time: touch only the files listed under "Files you own".

## Read first

`CLAUDE.md`, `AGENTS.md`, `docs/reviews/implementation-plan-2026-10-11.md` (§2 defects table, §4 Phase 0), `packages/core/src/library.ts`, `apps/server/src/app.ts`.

## The task

**P0.3 / D3: never delete an asset that something still uses.**
- `deleteAsset` (`packages/core/src/library.ts`) removes the row and the folder with no check. The route is `app.delete("/api/assets/:id", …)` in `apps/server/src/app.ts`.
- Add a reference check that finds every user of an asset id:
  - Synth songs and their saved versions: see how `apps/server/src/synth.ts` stores songs, and `sampleAssets(song)` there or in `packages/synth`; reuse it.
  - Sounds (`apps/server/src/sounds.ts`).
  - User kits (`apps/server/src/kits.ts`).
  - Edit documents (`packages/edit`, the project store used by `/api/edits`).
  - Assets whose `parent_id` is this asset. Report these as refs too: do not delete children.
  - Takes used by the parents story repo. Find how parents records studio asset ids (the repo is at `../parents` beside the main checkout, `~/Desktop/codex/my_project/parents`; look for asset ids or a takes file). Make the parents directory configurable in `packages/core` config with a sensible default. If it does not exist, skip that check, and say so in the report.
- Then:
  - `deleteAsset` refuses when refs exist (throw a typed error or return the refs; your choice, but keep one clear API).
  - The route answers **409** with exactly this body (another worker builds the page against it):
    ```json
    { "error": "in_use", "refs": [ { "kind": "song" | "version" | "sound" | "kit" | "edit" | "parents", "id": "<id>", "label": "<human name>" } ] }
    ```
    Use kind `"asset"` for child assets, and add it to the union.
  - An unused asset deletes as before (200 `{ ok: true }`).
- Tests (server and core), using the throwaway `STUDIO_DATA` the test setup gives you:
  - an asset referenced by a song → 409 with that ref;
  - the same for a Sound or a kit;
  - an unreferenced asset → deleted;
  - the parents check is skipped when the folder is absent.

**P0.5 / D5: provenance must say where the file really came from.**
- `addAsset` writes `provenance.json` with `source_status: "model-generated", watermark: "SynthID (Google)"` for every asset, including uploads, pack samples, renders and recordings.
- Add a required `source` to `NewAsset`: `"lyria" | "realtime" | "upload" | "pack" | "render" | "recording" | "slice" | "process" | "sfx"`. Look at what each caller really does and adjust the list to match.
  - Only model generations (`lyria`, `realtime`) get `source_status: "model-generated"` and the SynthID watermark.
  - Uploads, packs and SFX get `"user-supplied"` or `"third-party"`, with any licence the caller knows.
  - Renders, slices and processing get `"derived"` with `parent_id`.
- Update every caller:
  - `packages/core/src/generate.ts`
  - `packages/labs/src/index.ts`
  - `apps/server/src/realtime.ts`
  - `apps/server/src/samples.ts`
  - `apps/server/src/packs.ts`
  - `packages/edit/src/sfx.ts`
  - `packages/edit/src/render.ts`
  - plus any other caller you find with `grep -rn addAsset`.
- Existing assets keep their files; do not rewrite old provenance files.
- Test: one asset per source kind gets the right `source_status` and watermark.

## Files you own

- `packages/core/src/library.ts`, `packages/core/src/config.ts` (the parents dir only), and their tests
- `apps/server/src/app.ts` (the asset delete route only), `apps/server/src/realtime.ts`, `apps/server/src/samples.ts`, `apps/server/src/packs.ts`, `apps/server/src/sounds.ts`, `apps/server/src/kits.ts` (read; add a small exported "who uses this id" helper if needed)
- `packages/core/src/generate.ts`, `packages/labs/src/index.ts`, `packages/edit/src/sfx.ts`, `packages/edit/src/render.ts` (the `addAsset` calls only)
- New tests under `packages/core/test/` and `apps/server/test/`

Do **not** touch `apps/server/src/synth.ts`: another worker owns it. You may import from it, or read the song store directly.

## Rules (non-negotiable)

1. Never spend money: no Lyria, TTS, image, embedding or other paid calls. Tests never call cloud APIs.
2. Never read, print or copy `.env`, `~/.codex/auth.json`, `~/.ssh` or any key.
3. Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts` and `validate.ts`.
4. Touch only the files above. Never push, never force, never delete branches.
5. Never delete or rewrite anything in the real data folder (`~/creation-studio-data`). Tests use the throwaway data dir.
6. Tests never pin measured numbers.

## Gates (run before you finish)

`npm run typecheck`, `npm test`, `npm run build`. `npm ci` is already done; the network is off.

## Report

Plain prose: your commits (hash and subject), the files changed, how parents records takes (or that you could not find out), the gate results with numbers, and anything you did not verify. Start the report with a line `# Report`.
