# Task: a conventional File menu, Edit and Help, and the Fractal Creation Studio brand (Sonnet)

The user, 2026-10-13: "I will need a 'conventional' File menu: start a new project, load a project, help, export, import, stuff like that", and the name **Fractal Creation Studio**, with a psychedelic triangle logo. Their favourites so far are SVGs from round 2; the final logo may still change, so make swapping easy.

You are an implementation worker (Sonnet, an Agent). Work only in `../cs-file-menu` (branch `sonnet/file-menu`) and commit after every finished step, each subject ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push. Today is 2026-10-13.

## Read first
- CLAUDE.md and HANDOFF.md.
- `docs/synth/plans/oracle-2026-10-13.md`, the "Next wave layout and the File menu" section.
- The desk shell: `apps/web/src/desk/registry.ts` (`COMMANDS`, `WINDOWS`, menus; today's File menu is New song, Open…, Save, Export, Project), `Desk.tsx`, `Palette.tsx`, `ContextMenu.tsx`.
- `apps/web/src/desk/windows/{ProjectWindow,project}.tsx` and `projectApi.ts`: `.csp`/`.cspz` open and save, versions.
- `apps/web/src/pages/Synth/parts/ExportSheet.tsx` and `exportApi.ts`.
- Import paths that exist:
  - audio (`samples.ts`, the take import);
  - MIDI files (`packages/synth/src/midi/`, `packmidi.ts`);
  - wavetables (`apps/server/src/wavetables.ts`, `desk/tools/Wavetables.tsx`);
  - sample pack folders (`apps/server/src/packs.ts`).
- The server's project routes `apps/server/src/song-project.ts`.
- `apps/web/index.html` and `public/manifest.webmanifest`.
- The brand files in `apps/web/public/brand/`:
  - `t9-wordmark.svg`, the header wordmark the user called "really cool";
  - `t1-neon-vortex.svg`, the large emblem;
  - `t7-solid-favicon-dark.svg` and `t8-solid-favicon-light.svg`, the small marks;
  - `docs/brand/logos2.mjs`, which generated them.

## The task
1. **A conventional menu bar on the desk** (File, Edit, View, Transport, Windows, Help), every item a registry command, so the palette, keys and SAG see them. **File:**

   | Item | Keys | What it does |
   |---|---|---|
   | New project | Ctrl+N | Asks whether to keep the unsaved changes |
   | Open project… | Ctrl+O | `.csp`/`.cspz`, through the existing import route |
   | Open recent | — | The last 10 songs and projects, from the song list and localStorage |
   | Save | Ctrl+S | — |
   | Save as… | Ctrl+Shift+S | A new song from this one: the branch route |
   | Save collected (.cspz) | — | The project with its samples |
   | Import ▸ | — | Audio file…, MIDI file…, Project…, Wavetable…, Sample pack folder…, each through its existing path |
   | Export ▸ | — | Audio mix…, Stems…, MIDI…, Project (.csp)…, Project with samples (.cspz)…, through the Export sheet and the project route |
   | Project info | — | The Project window |

   **Edit:** Undo, Redo, plus Cut, Copy, Paste and Select all where the focused editor supports them; otherwise disabled, with the reason as a tooltip. **Help:** Keyboard shortcuts (a window listing every bound key from the registry), the Journey console, What's new (the last few HANDOFF headlines are fine as static text), About Fractal Creation Studio. **About** shows:
   - the big emblem (`t1`);
   - the version: the package version plus the git short hash if the build exposes it, otherwise the package version only;
   - credits;
   - the licence notices of shipped parts: the licence audit's data if there's an easy read, otherwise a short list naming Faust (LGPL with exception), the SADIE II HRIRs, Signalsmith Stretch (MIT), and "MiniMax-Music3 is used if installed".

   Disabled items say why (for example "Save collected needs a saved song").
2. **The brand:**
   - the app title "Fractal Creation Studio" (document title, the desk title bar);
   - the wordmark `t9` at a small size in the desk title bar;
   - the favicon (`t7` for dark; `t8` for light via `prefers-color-scheme` if `<link media>` works) and the PWA icons: render PNGs at 192 and 512 from `t7` at build time or commit them, your choice; keep the SVGs as source;
   - a theme colour matching the logo.

   **Keep every brand file in one place** (`apps/web/public/brand/`, with a `brand.ts` that names which file is which role), so swapping the logo later is one change. Rename user-visible "Creation Studio" strings to "Fractal Creation Studio" where they are the app's name. Package names and ids stay; never rename ids.
3. **SAG ids** on every menu item (through `sagIds`). The wording gate applies: sentence case, no middle dots in labels.
4. **The phone page** gets the same File and Help actions in its existing menu or sheet, where it has one; don't build a phone menu bar.

## Rules
- **Files you own:**
  - `apps/web/src/desk/{registry.ts (menu and commands entries), Desk.tsx (the menu bar mount only)}`;
  - a new `apps/web/src/desk/menu/**`;
  - `apps/web/src/desk/windows/help*.tsx` and an About window;
  - `apps/web/index.html`, `public/manifest.webmanifest`, `apps/web/public/brand/**`;
  - the user-visible app-name strings;
  - tests;
  - `docs/workers/reports/file-help-brand.md`.
- **Not yours:** the schema, `commands.ts`, `validate.ts`, server routes (use the existing ones; if one is missing, say exactly what you need).
- No browser, no network, no spend.

## Gates
- `npm run typecheck` and `npm run build` (the web app typechecks only there).
- Focused vitest suites: `apps/web/src/desk` (registry, desk, keys, wording, sag), `test/boundaries.test.ts`.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/file-help-brand.md`: Done or Blocked per part, the commits, gate numbers, and the Chrome checks for the coordinator.
