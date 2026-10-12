# Task: DK2 lane A: Phase 1 persistence (P1.1 journal, P1.2 render jobs, P1.3 versions, P1.4 project files) and the Project window

You are an implementation worker on Creation Studio (a private web DAW and media studio: Node 22 + tsx, Hono server, React 19 + Vite web app, zustand, vitest).
Infer the scope from this brief and do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one targeted question.
If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one other approach, then stop and report.
Today is 2026-10-11. Claim only what you read in the repo; say "not found" otherwise.
Work only in this folder (`../cs-dk2-a`, a local clone on branch `codex/dk2-a`, see `docs/workers/clones.md`). Codex cannot commit (its sandbox keeps `.git` read-only): leave the work uncommitted and list in the report the commits you would make, one per part below, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>". Never push.
Two others work at the same time: lane B (Sol) builds the desk shell in `apps/web/src/desk/`, and lane C (the coordinator) changes the engine, `audio.ts` and the Synth page root. Touch only the files under "Files you own".

## Read first

`CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`; `docs/reviews/how-it-works-2026-10-11.md` (§2, §4, §7.2, §7.9); `docs/reviews/implementation-plan-2026-10-11.md` (Phase 1: P1.1–P1.4, and Astra §8 recovery cases it cites); `docs/reviews/dk1d-review.md`.
The contracts you build on (the coordinator wrote them; do not edit them): `packages/synth/src/schema/persist.ts` (`Project`, `MediaEntry`, `CSPZ_LIMITS`, `JournalEntry`, `replayDecision`, `VersionInfo`, `RenderJob`, `JOB_TRANSITIONS`), `packages/synth/src/project.ts` (`mediaOf`, `remapAssets`, `buildProject`, `readProject`, `importSong`, `packCspz`, `unpackCspz`, `verifyMedia`, `ProjectError`) and its tests `packages/synth/test/dk1d.test.ts`.
The code you change: `packages/synth/src/node/store.ts`, `packages/synth/src/node/export.ts`, `apps/server/src/synth.ts`, `apps/web/src/pages/Synth/{store,sync,songApi,exportApi}.ts`, `parts/ExportSheet.tsx`, `packages/cli/src/index.ts` (the `song` commands), `packages/mcp/src/index.ts`. Also read `apps/web/src/pages/Synth/session.ts` (the session API; you call it, you do not change it).

## The task

Do the parts in this order. Each ends with its gates green.

**A1. P1.1: the durable edit journal, and recent idempotency keys that survive a server restart.**
- Server: `applyToSong` (`packages/synth/src/node/store.ts`) keeps the last 200 envelope results per song in memory only. Persist them next to the song (for example `<songs dir>/<id>.applied.json`, written atomically with `writeAtomic`), loaded lazily, so a replay after a server restart is still answered as a replay. Keep only what a replay answer needs; never a whole song per key.
- Add a route that answers which of a list of idempotency keys the server has applied for a song (`POST /api/songs/:id/applied {keys: string[]}` → `{applied: string[]}`; at most 500 keys; it spends nothing).
- Page: `apps/web/src/pages/Synth/journal.ts` (new). An async journal with an injectable backend: IndexedDB in the browser (database `creation-studio`, store `journal`, no new dependency), an in-memory backend for tests. Every envelope the store queues for the server is written as a `JournalEntry` (`songFormat: SONG_SCHEMA_VERSION`, its `baseRevision`, its `idempotencyKey`, the envelope, the label, the time) **before** it is sent, and deleted when the server acknowledges it. Hook it into `sync.ts`; keep `createSync`'s injectable style (the journal is an option, so Node tests pass a memory backend).
- On start, after the song loads, read the journal for that song and decide each entry with `replayDecision` (keys answered by the new route): `apply` sends them in order through the existing send loop; `done` deletes them; `branch` saves them as a branch (see below) and tells the user in a notice; `refuse` keeps them, readable, for the Recover tab.
- **A branch** never discards and never forces: the server makes a new song from the version at the entries' base revision (or the current song if that version is gone), titled "<title> (recovered)", and the entries are applied to it in order; entries that fail stay in the journal. Add the route for it (`POST /api/songs/:id/branch {revision, title}` → the new song, 201).
- Write the recovery policy as `docs/synth/recovery.md`: tab crash, browser restart, server restart, a concurrent agent edit, an interrupted export; for each, what the user sees and what is kept. Plain prose, short.
- Tests (Node, with fakes as in `sync.test.ts`): a crash with unsent edits replays them on reload; a replay the server already applied is not applied twice, also after a simulated server restart; a moved song makes a branch and loses nothing; an entry of an older song format is refused and kept.

**A2. P1.2: render jobs.**
- `packages/synth/src/node/jobs.ts` (new): a job runner on `RenderJob` and `JOB_TRANSITIONS` (never another transition). One job runs at a time, the rest queue. The export runs **outside the server's event loop** (a `node:worker_threads` worker or a child process; it must start under tsx in dev and tests, and from the same sources in `npm start`). Progress is 0..1 and only rises; cancel stops the work and leaves no half-written files; each job writes into its own folder `renders/<song id>/<job id>/`; a failure has plain words in `error`. Jobs live in memory and in `<data>/jobs/<id>.json` (so a restart reports an interrupted job as failed with "The server restarted during this export.").
- `exportSong` (`node/export.ts`) gets an optional progress callback and an `AbortSignal`; change nothing else in it.
- Routes: `POST /api/songs/:id/export` now answers **202** with the job (it keeps the 409 on a stale revision and the 422 on a bad body); `GET /api/render-jobs/:jobId`; `POST /api/render-jobs/:jobId/cancel`; the file route serves a finished job's files (`GET /api/songs/:id/export/file?job=<id>&path=<name>`), with the same per-segment path checks as today. The CLI keeps calling `exportSong` directly (no job).
- Page: `exportApi.ts` and `ExportSheet.tsx` start a job, show its progress, offer Cancel, and list the files when done. Keep the "Save, then export" flow (P0.4) working.
- Tests: the server answers another request while a job runs (well under 100 ms); progress only rises; cancel ends as `cancelled` with no files; a bad transition is impossible; the export sheet shows progress and cancel (Testing Library, mocked API).

**A3. P1.3 and P1.4: versions, `.csp` and `.cspz`, CLI and MCP.**
- Versions (routes exist: `GET /:id/versions`, `POST /:id/versions/:revision/restore`): add `POST /:id/versions {label}` (save a named version now) and make restore also possible as a new song (`{asNew: true}` → a new song id, the original untouched).
- `packages/synth/src/node/projectio.ts` (new): build a project for a song (`buildProject` with media entries made from the library: sha256, name, bytes, the asset's provenance and licence; built-in kit sounds as `builtin`; the user Sounds, module presets and kits the song uses inlined), and read one back (`readProject`, then `importSong` with assets relinked by sha256 from the library; for a `.cspz`, `unpackCspz` + `verifyMedia`, then the media imported into the library through the same function the sample upload uses, never by writing files by hand). Missing media is reported in the result, never silently dropped.
- Routes: `POST /api/songs/:id/project {format: "csp" | "cspz", workspace?}` answers the file as a download (JSON or zip bytes; POST because the page may send its workspace); `POST /api/songs/import` takes a `.csp` (JSON) or a `.cspz` (bytes, `application/zip`) with a body limit, and answers `{song, missing, upgradedFrom?}` (201). `ProjectError` answers 422 with its words.
- A relink route for the Missing media tab: `POST /api/songs/:id/relink {from, to}` writes a new revision with `remapAssets` and saves a version labelled "relinked" (like `restoreVersion` does). Refuse a `to` asset that does not exist.
- CLI: `studio song save <id> <file>` (`.csp` or `.cspz` by the extension) and `studio song open <file>` (prints the new id and any missing media).
- MCP: `save_project {songId, path, collect?}` and `open_project {path}`; free, and they say so in their descriptions, like `list_songs`.
- Tests: a song with library samples round-trips through `.cspz` into a fresh data folder with its samples relinked and their bytes equal; a `.csp` whose media is missing opens with the missing list; restore as a new song leaves the original untouched; a damaged zip and a zip with `../` names are refused in words.

**A4. The Project window.**
- `apps/web/src/desk/windows/ProjectWindow.tsx` (new) plus `apps/web/src/desk/windows/projectApi.ts`: the content of the desk's "Project" window (lane B makes the window frame; you make what goes inside, as a component with no frame of its own). Three tabs:
  - **Versions:** the list (newest first, label, time, revision), "Save version…" with a name, "Restore", "Open as new song".
  - **Recover:** journal entries that were refused or failed to branch, each with what it was (its label and time) and "Discard" (asks first).
  - **Missing media:** every sample the song uses that the library does not have (the existing missing list in `samples.ts`, plus an import's report), each with "Locate…" (choose a library asset; this uses the relink route) and "Retry".
  - And the file actions: "Save project (.csp)", "Collect and save (.cspz)", "Open project…" (a file input; on success the session opens the new song with `session.openSong`).
- Style: the workspace tokens are not in yet (lane B adds them), so use plain class names prefixed `cs-project-` and today's `--cs-*` variables; lane B or the coordinator restyles later. Sentence case, short plain words, no native `<select>`, no middle dots ("·") as separators, `tabular-nums` for numbers, visible focus.
- Tests (Testing Library, mocked API and session): each tab renders its empty state and its list; restore and open-as-new call the right routes; open-project calls `session.openSong` with the imported song id.

## Files you own

- `packages/synth/src/node/store.ts`, `packages/synth/src/node/export.ts` (progress and abort only), new `packages/synth/src/node/jobs.ts`, `packages/synth/src/node/projectio.ts` and any worker entry file next to them; `packages/synth/src/node/index.ts` (append exports only).
- `apps/server/src/synth.ts`, new files in `apps/server/src/` for the job and project routes, and their tests in `apps/server/test/`.
- `packages/cli/src/index.ts` (the `song save` and `song open` commands only), `packages/mcp/src/index.ts` (the two tools only).
- `apps/web/src/pages/Synth/journal.ts` (new), `sync.ts`, `store.ts` (only what the journal needs), `songApi.ts`, `exportApi.ts`, `parts/ExportSheet.tsx`, and their tests. Keep every export `session.ts` imports from them (`startSync`, `refreshSync`, `openSongSync`, `currentSongId`, `saveBadge`, `synthStore`).
- `apps/web/src/desk/windows/ProjectWindow.tsx`, `apps/web/src/desk/windows/projectApi.ts` and their tests.
- `apps/web/src/desk/state.ts`: append one row per new store, nothing else (its test fails if a store is missing).
- `docs/synth/recovery.md` (new).

If you truly need another file, keep the change minimal and name it in your report. In particular you do not edit `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `project.ts`, `apps/web/src/desk/registry.ts`, `session.ts`, `audio.ts` or `index.tsx`.

## Rules (from CLAUDE.md; non-negotiable)

Also read `docs/workers/rules.txt`.
- Never spend money: no Lyria, TTS, image, embedding or other paid calls; tests mock them. No route that spends may answer a GET; every new `/api/*` route sits behind the existing Origin/Host guard (mount it the way `songRoutes` is mounted).
- Only the coordinator edits `packages/synth/src/schema/**`, `commands.ts` and `validate.ts`. If a contract there is wrong or missing something, stop that part and describe the change in your report.
- Never read, print or copy `.env`, `~/.codex/auth.json`, `~/.ssh` or any key.
- Tests use a throwaway `STUDIO_DATA` (as the existing server tests do) and never touch the real library. Tests never pin measured numbers.
- Don't delete assets that the parents repo's takes point to: nothing here deletes library assets.
- Do not open a browser; say which checks need one (the coordinator runs them).

## Quality

- Follow the codebase's patterns; search for an existing helper before adding one (`writeAtomic`, the sample upload path, `SongId` checks, `problemsOf`).
- No broad try/catch, no success-shaped fallbacks, no silent early returns, no `as any`.
- Error messages say what happened and what to do, in plain words.
- Never revert changes you did not make; no `git commit --amend`, no `git reset --hard`, no `git checkout --`.
- The root `npm run typecheck` does not cover `apps/web`; `npm run build` does (through `tsc -b`). Run both.

## Gates

`npm run typecheck`; `npm test`; `npm run build`; `npm run studio -- licence-audit --profile sellable` (it must pass; avoid adding a dependency) (avoid adding one). `npm ci` is already done; the network is off.

## Report

For each part (A1–A4): Done, Blocked (the reason and one question) or Cancelled; never promise later work. Then the commits you would make (subject lines), the files changed, the gate results with numbers (test files and tests passed and skipped), and what needs a browser to verify (for example IndexedDB across a real tab crash, the download in Chrome).
Write plain, direct prose; lists only for parallel items; cite `path:line` for every claim.
