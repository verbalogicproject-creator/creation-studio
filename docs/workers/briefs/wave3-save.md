# Task: DAW Wave 3, lane F (saving like FL). Sonnet, clone `../cs-save`

You are an implementation worker on Creation Studio. Infer the scope and do the whole job without asking. Today is 2026-10-18. Work only in `../cs-save` (branch `sonnet/wave3-save`); commit after each finished step (end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`); never push. No network, no browser.

## Why
The user saved "psy roll copy" with Save as and asked "where is psy roll copy.json?". Save as branches the song into `~/creation-studio-data/songs/song-<random id>.json` (`packages/synth/src/node/store.ts:137–141`) and shows no path; Export downloads `song-<id>.cspz`. The user chose FL's model: **Save as opens Chrome's save dialog (choose where), the song remembers that file, and Ctrl+S rewrites it** (still keeping a library version); the title bar shows the file name; exports and downloads are named by title.

## The task
1. **Save as** (`apps/web/src/desk/menu/files.ts:87–97`, the dialog in `MenuHost.tsx`): call `window.showSaveFilePicker` first, inside the click (before any await; the comment at `files.ts:3`), suggesting `<title>.cspz`; then branch the song as today; then fetch the project bytes (`POST /api/songs/:id/project` as `projectApi.ts` does) and write them through the handle; remember the handle for the new song id in IndexedDB (a new `apps/web/src/pages/Synth/filehandle.ts`). If the picker is missing (not Chromium) or cancelled: Save as works as today and says where the copy lives.
2. **Save (Ctrl+S):** when the song has a remembered handle, request write permission if needed (`queryPermission`/`requestPermission`, inside the key press) and rewrite the file, and keep the library version as today; without a handle, as today. A refused permission says so in words and still keeps the library version.
3. **Names:** downloads and exports are named by a filename-safe title (`apps/server/src/song-project.ts` header and `files.ts:83`); notices name the file ("Saved psy roll copy.cspz").
4. **The title bar** shows the file name when the song has one (that element only).

## Tests
- `apps/web/src/pages/Synth/save-file.test.ts` with a fake handle and a fake picker: Save as writes once and remembers per song; Ctrl+S rewrites; no picker falls back; a refused permission says so; names are filename-safe.

## Files you own
`apps/web/src/desk/menu/files.ts`, `apps/web/src/desk/menu/MenuHost.tsx` (the dialog bits), `apps/web/src/desk/windows/projectApi.ts`, new `apps/web/src/pages/Synth/filehandle.ts`, the title bar's file-name element, `apps/server/src/song-project.ts`, their tests, `docs/workers/reports/wave3-save.md`.
**Never:** the playlist, Ears, the mixer, the Oracle face, the coordinator files.

## Report
The commits, gate results (typecheck, build, focused tests with `--maxWorkers=2`, wording and boundaries), what needs the user's check in Chrome (the real dialog and permission prompts), any insight.
