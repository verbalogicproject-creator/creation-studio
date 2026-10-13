# Report: File menu, Edit, Help and the Fractal Creation Studio brand (Sonnet, 2026-10-13)

Branch `sonnet/file-menu` in `../cs-file-menu`.

## Status per part

| Part | State |
|---|---|
| 1. Menu bar (File, Edit, View, Transport, Windows, Help) | **Done** |
| 2. Brand (title, wordmark, favicon, manifest, PNG icons, theme colour, one place) | **Done** (see "Open" for the wordmark's shape) |
| 3. SAG ids and the wording gate | **Done** for every command item; menu group and submenu openers are containers, not commands, so they carry none |
| 4. Phone page | **Not done, and why:** the phone page has no menu or sheet for file actions (its header has Undo, Redo and a Dev key; the Dev sheet is a developer panel). The brief says "where it has one"; I did not touch `Header.tsx` or `index.tsx` beyond the app-name rename. See the question below |

## What changed

- `apps/web/src/desk/registry.ts`: File commands (New project, Open project, Open recent, Save, Save as, Save collected, Import x5, Export x5), Edit (Undo, Redo, Cut, Copy, Paste, Select all), Help (Keyboard shortcuts, Journey console, What's new, About), three new windows (`shortcuts`, `whatsnew`, `about`). `DeskCommand` gained `sub` (submenu) and `native` (a key the editor handles itself, shown but never bound). Ids are unchanged: `file.new` is now labelled "New project", `file.open` "Open project…".
- `apps/web/src/desk/menu/`: `model.ts` (order, submenus, disabled reasons, the recent list), `MenuBar.tsx`, `MenuPanel.tsx` (nested submenus, arrow keys, disabled items stay focusable and carry the reason as title and hint), `MenuHost.tsx` (new-project, save-as, pack-folder and recent dialogs; a notice), `host.ts`, `files.ts` (the actions), `edit.ts`, `about.ts`, `menu.css`.
- `Desk.tsx`: the menu bar mount, `MenuHost`, the brand in the title bar. `commands.ts`: spreads `fileHandlers` (replacing the three old File handlers; the `file.open`/`file.save` Project-window routing is gone from the test too).
- `windows/helpWindows.tsx`, `windows/AboutWindow.tsx`; `sag/windows.ts` lists the three static windows as agent-safe.
- Brand: `apps/web/src/brand.ts` (name, theme colour `#0d0716`, role to file); `index.html` (title, theme colour, `t7` dark and `t8` light favicons through `media="(prefers-color-scheme: ...)"`, apple-touch icon); `manifest.webmanifest` (name, 192 and 512 PNGs); `public/brand/icon-192.png` and `icon-512.png` committed, rendered from `t7` with ffmpeg's librsvg (command in `brand.ts`). A test fails until `brand.ts`, `index.html` and the manifest agree.
- App-name strings renamed: `App.tsx` masthead, `support.ts` messages, the phone header's back label (`Header.tsx`, `shell.test.tsx`), the desk's Back hint. Not renamed: `debug/director.ts`'s report title (a test pins it; it is for the AI, not the user), `styles.css` comment.

## How each File item works

| Item | Behaviour |
|---|---|
| New project (Ctrl+N) | Saved song: makes a new one at once. Unsaved edits: a dialog (keep editing, or open Project to see Recover). The session already refuses in words; there is no discard-edits path in the session, so "keep" is the only choice |
| Open project… (Ctrl+O), Import, Project… | File picker (`.csp`/`.cspz`) then `projectApi.open` and `session.openSong` |
| Open recent | Submenu of up to 10: remembered songs (localStorage `creation-studio.desk.recent`) first, topped up from `/api/songs`; the open song is left out. Also a palette command that opens a dialog |
| Save (Ctrl+S) | Songs autosave, so Save keeps a named version ("Saved from the File menu") and says the revision |
| Save as… (Ctrl+Shift+S) | Dialog for a name, `POST /api/songs/:id/branch` at the saved revision, opens the copy |
| Save collected (.cspz), Export, Project (.csp), Export, Project with samples | `projectApi.save` then a download |
| Import, Audio file… | `uploadSample` to the library (a notice says where to find it) |
| Import, MIDI file… | Parsed and mapped as a new drum pattern through the pack MIDI path (`drumPatternPlan`, `loadDrumPatternCommands`); needs a Drum Kit track, else says so |
| Import, Wavetable… | `importTable` |
| Import, Sample pack folder… | Dialog for a path, `addPack` (the server only accepts allowed roots) |
| Export, Audio mix, Stems, MIDI, All formats | Open the Export window (see "Needs from the coordinator") |
| Project info | The Project window |

Edit: Cut, Copy, Paste and Select all act on the last focused editor: a text field through the browser's editing commands; the piano roll's grid through the keys its own handler already answers (Ctrl+C, V, A). Cut is disabled in the roll ("The piano roll has no Cut yet"); everywhere else without an editor they are disabled with "Click into a text field or the piano roll first." Their Ctrl keys are shown, not bound, so the desk key map does not hijack or loop on the browser's own keys.

## Commits

1. `5fdbcf7` the whole feature (menu, files, help, brand, icons).
2. The follow-up commit with the tests, the regenerated SAG and surface graph, the test fixes and this report (hash in `git log`).

## Gates (in the clone)

- `npm run typecheck`: pass. `npm run build` (`tsc -b && vite build`, covers apps/web): pass.
- Focused vitest: `apps/web/src/desk` (59 files, 474 tests) plus `test/boundaries.test.ts`: all pass. Also `packages/synth/test/surface-graph.test.ts`, `surface-sag.test.ts`, `shell.test.tsx` and `apps/web/src/debug`: pass (68 files, 521 tests together).
- New tests: `menu/menu.test.tsx` (order, submenus, disabled reasons, recent list, edit target, panel markup with SAG ids), `menu/files.test.ts` (New, Save, Save as, collected download, dialogs, refusals), `menu/brand.test.ts`, `windows/helpWindows.test.tsx`.
- Regenerated in order: `UPDATE_SAG_SURFACE=1` (`sag/surface.test.ts`), then `UPDATE_SURFACE_GRAPH=1` (`surface-graph.test.ts`). `apps/web/public/sag-surface.json` and `packages/synth/surface-graph.json` changed. LABS.md untouched.
- Never ran the whole suite, no `flock`, no browser, no network, nothing left running.

## Chrome checks for the coordinator

1. Menu bar: six menus in order; File submenus Import and Export open on hover, click and ArrowRight; Escape and clicking outside close; arrow keys move; a disabled item is dimmed and shows its reason on hover.
2. Ctrl+N and Ctrl+O reach the desk (Chrome may keep Ctrl+N for a new window in a normal tab; it works in an installed PWA). Ctrl+O's file picker opens from the key press. Ctrl+Shift+S opens Save as.
3. New project with a saved song makes a song; make an edit and choose New project before the badge says saved to see the dialog.
4. Open a `.csp` and a `.cspz`; Save collected downloads a `.cspz`; Save as makes and opens a copy; Open recent lists songs and opens one.
5. Import: an audio file (library asset), a MIDI file (new drum pattern in a song with a Drum Kit), a wavetable `.wav`, a pack folder path under an allowed root.
6. Edit: click into the roll, select notes, Edit, Copy then Paste; click a text field (the Library search) and use Cut, Copy, Paste, Select all. Paste reads the clipboard (Chrome asks permission the first time).
7. Help: Keyboard shortcuts lists every key; About shows the emblem, the version line (development build) and the licence notices; What's new; Journey console opens.
8. Brand: tab title, the light and dark favicons (switch the OS theme), the title bar mark and text (text hides under 1280 px), the PWA install icon.

## Needs from the coordinator, and open points

- **Export presets:** the Export items for Audio mix, Stems and MIDI open the Export window; they cannot tick the matching format because `ExportSheet.tsx` takes no initial options. If you want that, add an optional "initial formats" prop (or a tiny store) to the sheet; one line in `files.ts` then passes it.
- **Version:** neither package.json has a `version`. About shows the package version and short hash only if the build sets `VITE_APP_VERSION` and `VITE_GIT_HASH`; otherwise "development build". To fill them: set the env in the build, or add a `define` in `vite.config.ts` (not mine).
- **Wordmark in the title bar:** `t9` is a square emblem plus text on a black field, not a horizontal wordmark, so at 30 px only the triangle reads. I show it beside the text "Fractal Creation Studio" (the text hides under 1280 px). A horizontal lockup would suit a title bar better.
- **Phone page question:** do you want a "File and help" sheet reached from a new key in the phone header (`Header.tsx`, `index.tsx`, both outside this lane)? The menu model and actions are already reusable from `desk/menu/`.
- Files outside the stated ownership that I had to touch, minimally: `commands.ts` (handlers), `sag/windows.ts` (agent-safe list), `windows/index.ts` (import), `pages/Synth/parts/Header.tsx`, `shell.test.tsx`, `pages/Synth/support.ts`, `App.tsx` (the app name), `commands.test.ts` and `desk.test.tsx` (the apostrophe in "What's new" is escaped in markup; the old test routed Open and Save to Project).
- Not verified without a browser: focus behaviour of the menus and the Edit actions, file pickers, downloads, favicon switching.
