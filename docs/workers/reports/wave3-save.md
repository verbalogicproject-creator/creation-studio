# Wave 3 lane F: saving like FL (Sonnet, branch sonnet/wave3-save)

## Done
- `pages/Synth/filehandle.ts` (new): file-handle types, `safeFileName`/`projectFileName`, an IndexedDB handle store (own database `creation-studio-files`), a zustand name store for the title bar, `savePicker`, `mayWrite` (query then request permission), `writeFile`.
- `desk/menu/files.ts`: Save as calls the picker first (synchronously after the dialog's submit click, before any await), suggests `<title>.cspz`, branches, opens the copy, fetches `POST /api/songs/:id/project` through `ProjectApi.save` and writes through the handle, then remembers it per new song id. No picker or a cancelled one: works as before and the notice says the copy lives in the library, not in a file. Save (Ctrl+S) asks write permission inside the key press, keeps the library version, then rewrites the file; a refused permission says so in words (fault tone) and still keeps the version. Downloads are named by title (`Demo.cspz`).
- `apps/server/src/song-project.ts`: `Content-Disposition` named by title (ASCII fallback plus `filename*=UTF-8''`).
- Title bar: `desk/menu/FileNameTag.tsx` beside the song title (reloads the remembered name when a song opens), one CSS rule.
- Save as dialog hint mentions the Chrome dialog and Ctrl+S.

## Gates
typecheck clean; build clean; focused tests (`save-file.test.ts`, `desk/menu`, `apps/server/test/song-project-names.test.ts`, `wording.test.ts`, `test/boundaries.test.ts`, `desk.test.tsx`, SAG surface and surface-graph tests) pass with `--maxWorkers=2`. SAG and the surface graph needed no regeneration (they passed unchanged).

## Needs the user's Chrome check
- The real save dialog opens from the Save as submit button (the picker needs the click's activation; the code calls it first thing) and the file lands where chosen.
- Reload, then Ctrl+S: Chrome shows its "allow editing this file" prompt (permission is not kept across reloads); accept and the file is rewritten; refuse and the notice says so.
- The title bar shows the file name after Save as and after reopening that song.
- Export and Save collected download as `<title>.cspz` / `.csp`.

## Notes
- `safeFileName` is duplicated on the server and in the web app (packages cannot be shared without touching a coordinator-owned package); a tiny shared helper in `packages/synth` would remove it.
- Saved files are `.cspz` (with samples) only; the file is a snapshot at save time, not a live link, so a song edited after Save and not saved again differs from its file.
- Insight: the remembered handle makes "open the song's own file" cheap later (a Recent entry could reopen straight from the handle).
