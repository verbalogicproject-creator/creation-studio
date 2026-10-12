# Task: DK2 lane B: the desk shell (tokens and IBM Plex, the window manager, the command registry at runtime) behind `?desk=1`

You are an implementation worker on Creation Studio (a private web DAW and media studio: React 19 + Vite web app, zustand, vitest with Testing Library).
Infer the scope from this brief and do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one targeted question.
If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one other approach, then stop and report.
Today is 2026-10-11. Claim only what you read in the repo; say "not found" otherwise.
This brief overrides generic frontend advice: the desk follows `docs/design/workspace-spec.md` and its tokens, and keeps the codebase's patterns.
Work only in this folder (`../cs-dk2-b`, a local clone on branch `codex/dk2-b`, see `docs/workers/clones.md`). Codex cannot commit (its sandbox keeps `.git` read-only): leave the work uncommitted and list in the report the commits you would make, one per part below, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>". Never push.
Two others work at the same time: lane A (Sol) builds persistence and the Project window's content (`apps/web/src/desk/windows/ProjectWindow.tsx`), and lane C (the coordinator) changes the engine, `audio.ts`, `session.ts` and the Synth page root. Touch only the files under "Files you own".

## Read first

`CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`; `docs/design/workspace-spec.md` (all of it: it is the spec); the reference mockup `docs/design/bakeoff/hybrid/index.html` (look and feel; where it and the spec differ, the spec wins, and §5 lists the mockup's faults you must not copy); `docs/reviews/how-it-works-2026-10-11.md` (§1 walkthrough, §2, §2.3 UX, §4, §7.5, §7.9).
The contracts you build on (the coordinator owns them; do not edit them): `apps/web/src/desk/registry.ts` (`WINDOWS`, `PINNED`, `COMMANDS`, `OpenPlugin`, `DragPayload`, `DRAG_MIME`), `apps/web/src/desk/state.ts`, `packages/synth/src/schema/workspace.ts` (`Workspace`, `WindowState`, `pruneWorkspace`, `refExists`), and `apps/web/src/pages/Synth/session.ts` (the session API: the only way the desk reaches the song, the engine and the transport).

## The task

**B1. Tokens and type** (spec §1).
- `apps/web/src/desk/desk.css` (new): the workspace tokens as CSS variables scoped to the desk root (`.desk`), the derived tokens with `color-mix`, the three depth shadows, the radii, the type scale (11 / 12 / 13 / 18 / 24 px) and IBM Plex Sans 400/500/600 through the `@fontsource/ibm-plex-sans` package that is already installed (import only those weights). Inside `.desk`, alias today's `--cs-*` variables to the new tokens so the old views look right when lane DK3 moves them into windows. Nothing outside `.desk` changes: the phone page keeps its look.
- Sentence case everywhere, `font-variant-numeric: tabular-nums` for every number, visible `:focus-visible` rings, every motion behind `prefers-reduced-motion: no-preference`, text contrast at least 4.5:1.

**B2. The window manager** (spec §2).
- `apps/web/src/desk/workspace.ts` (new): the workspace store (zustand). Its state is a `Workspace` (from `schema/workspace.ts`) plus focus and z-order; it never holds song data. Kept in this browser per song (`localStorage`, wrapped in try/catch like `browserStorage` in `sync.ts`) and read back with `Workspace.safeParse`; export `workspaceSnapshot(): Workspace` and `loadWorkspace(ws: Workspace)` so the coordinator can save it into `.csp` later. When the song changes, prune windows whose subject is gone (`pruneWorkspace`).
- Pure, tested functions (in `apps/web/src/desk/layout.ts`, new): snapping a moved or resized rectangle to the bench edges and to other windows' edges within 8 px, with the guide line to draw; Tile (fill the bench, no overlaps, every window at least its minimum size, larger windows first); the three built-in layouts (Arrange: Playlist large, Channel rack and Mixer below; Mix: Mixer large, Playlist above; Sound design: Channel rack and one plugin or instrument window, Piano roll) and "Save current layout…" (named, kept in the workspace); clamping windows back onto the bench when the browser window shrinks (nothing ever ends up unreachable).
- `apps/web/src/desk/Window.tsx` (new): the window chrome: title bar (title, minimise, maximise, close; a detach button that is shown but disabled with the hint "Detach comes later"), drag by the title bar, resize from a grip and the edges, snap with an amber guide (`--pulse`), focus on press (the focused window gets `--depth-focus`), Esc returns focus to the bench. Keyboard: the title bar is focusable; arrow keys move it by 8 px, Shift+arrows resize. Minimised windows go to the window bar.
- **Placeholder windows:** every registry window that is not built yet opens as a real window whose body says its title, what it will hold (from `wraps`) and when ("Built in DK3"). The "project" window mounts lane A's `ProjectWindow` when that file exists; until the coordinator merges lane A, it is a placeholder like the others (do not import a file that is not in your clone).
- `apps/web/src/desk/Desk.tsx` (new, default export `Desk({ onBack })`): the desk root. Pinned, top to bottom: the transport (mount the existing `parts/TransportBar.tsx` as it is; `PINNED.transport`), the window bar (the Windows menu built from `WINDOWS` and `COMMANDS`, quick toggles, Cables mode, Snap, Tile, Layouts), then the bench with the browser on the left and the windows, then the status bar. It calls `session.open()` once on mount and never disposes the engine on unmount (P2.1: the session owns it).
- **The browser** (`apps/web/src/desk/Browser.tsx`, new): 240–264 px wide, resizable, with a search field and collapsible sections that scroll inside the panel (spec §5.4): Project (the songs list, `GET /api/songs`; opening one calls `session.openSong`), Samples and packs (read the existing caches and APIs in `pages/Synth/samples.ts`, `samplesApi.ts`, `packs.ts`; read, do not change them), Sounds (`useSounds`), Instruments and effects (every module descriptor through `useModules` / `loadModuleFacts`, grouped instrument, effect, modulator), Generated takes (the library API in `apps/web/src/api.ts`, read-only). Each item is draggable with a `DragPayload` under `DRAG_MIME` (the drop targets come in DK3). The empty state from spec §5.3: "No Sounds match …", a suggestion, and "Clear search".
- **The status bar** (`apps/web/src/desk/StatusBar.tsx`, new): the hint of the control under the mouse (read from the nearest `data-hint` attribute, else the element's `aria-label`), the sample rate, the latency and the underruns (from `useSession` and `session.stats()`, polled at most 4 times a second), and the save state (`useSession("saveText")`).
- **The cable visibility mode** (spec §3): Full, Dim, Focused (default), Off, cycled by the C key and by the window bar's Cables control, kept in the workspace store (`cableMode`). No cables are drawn yet (DK4); only the mode and its control.

**B3. The command registry at runtime** (P2.3).
- `apps/web/src/desk/commands.ts` (new): a handler for every id in `COMMANDS` (window commands open or focus their window; `file.*` call the session or open the Project window; `edit.undo` / `edit.redo` call `session.undo()` / `session.redo()`; `transport.play` calls `session.togglePlay()`; `transport.panic` calls `session.panic()`; `view.*` act on the workspace). A test fails if any command id has no handler, or a handler has no command.
- The key map: one keydown listener on the desk root, active only while focus is inside the desk and never while typing in a field; keys come from `COMMANDS[].keys`. Menus are built from `COMMANDS`, never written by hand. The command palette (Ctrl+Shift+P, `view.palette`): a filtered list of every command with its key, opened over the bench, Enter runs, Esc closes; fully keyboard driven.
- Context menus are built with the same command list (a small `ContextMenu` component; reuse `controls/ContextSheet.tsx` behaviour if it fits, else a plain popover).

**B4. Shared grid and gesture helpers.**
- `rollgesture.ts`, `playlistgesture.ts` and `drollgesture.ts` (and their `*ui.ts`) repeat the same pointer, slop, snap-to-grid and box-select helpers. Move the shared ones into `apps/web/src/pages/Synth/grid.ts` (new) without changing behaviour; all their existing tests must still pass unchanged. If a helper differs in a way that matters, keep both and say why in the report.

**Tests for B1–B3** (Testing Library, mocked session): opening every non-hidden window from the Windows menu gives a window with its title; snap, tile, layout and clamp maths (pure tests); the workspace survives a reload (store round-trip through storage) and prunes a window whose channel was deleted; keys do nothing while typing in an input; the palette lists every command and runs one; the browser's search filters and shows the empty state; the status bar shows a `data-hint`.

## Files you own

- Everything new under `apps/web/src/desk/` except `apps/web/src/desk/windows/ProjectWindow.tsx` and `projectApi.ts` (lane A's). You do not edit `registry.ts`, `deferred.ts`, `state.ts`, `registry.test.ts` or `state.test.ts`: if the registry needs a change (a command, a size), describe it in your report.
- `apps/web/src/pages/Synth/grid.ts` (new), `rollgesture.ts`, `playlistgesture.ts`, `drollgesture.ts`, `rollui.ts`, `playlistui.ts`, `drollui.ts` (B4 only; behaviour unchanged).

You do not edit `apps/web/src/App.tsx`, `apps/web/src/pages/Synth/index.tsx`, `session.ts`, `audio.ts`, `store.ts`, `sync.ts`, any file in `pages/Synth/parts/` or `controls/`, or `styles.css`. The coordinator mounts `Desk` behind `?desk=1` when merging; for your own tests, render `Desk` directly.

## Rules (from CLAUDE.md; non-negotiable)

Also read `docs/workers/rules.txt`.
- Never spend money: the browser's Generated takes list only reads the library; no generate, describe or search-by-sound calls.
- Only the coordinator edits `packages/synth/src/schema/**`, `commands.ts` and `validate.ts`.
- Never read, print or copy `.env`, `~/.codex/auth.json`, `~/.ssh` or any key.
- zustand selectors return primitives or are memoised (a selector that builds a new object re-renders without end, React error 185).
- No new dependency. No native `<select>` (use a menu or segmented control); no middle dots ("·") as separators; no all-caps labels; no `→` appended to button text; no monospace for numbers (tabular figures instead).
- Do not open a browser; list the checks that need one (the coordinator runs Chrome at 1920×1080, 2560×1440 and 1280×800).

## Quality

- Follow the codebase's patterns; search for an existing helper before adding one.
- No broad try/catch, no success-shaped fallbacks, no silent early returns, no `as any`.
- User-facing text: plain, short, sentence case, active voice; a button says what it does.
- Never revert changes you did not make; no `git commit --amend`, no `git reset --hard`, no `git checkout --`.
- The root `npm run typecheck` does not cover `apps/web`; `npm run build` does (through `tsc -b`). Run both.

## Gates

`npm run typecheck`; `npm test`; `npm run build`. `npm ci` is already done; the network is off.

## Report

For each part (B1–B4): Done, Blocked (the reason and one question) or Cancelled; never promise later work. Then the commits you would make (subject lines), the files changed, the gate results with numbers (test files and tests passed and skipped), any registry change you need, and the browser checks for the coordinator.
Write plain, direct prose; lists only for parallel items; cite `path:line` for every claim.
