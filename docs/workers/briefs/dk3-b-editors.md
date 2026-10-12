# Task: DK3 lane B: the Playlist, Piano roll, Step sequencer and Channel rack as desk windows; the Project window restyled

You are an implementation worker on Creation Studio, a private web DAW and media studio. The stack is a React 19 and Vite web app, with zustand and vitest. There is **no DOM test environment**: tests render markup with `react-dom/server` and drive handlers and pure functions, like the existing `apps/web/src/desk/*.test.tsx`.
Infer the scope from this brief and do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one targeted question.
If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one other approach, then stop and report.
Today is 2026-10-11. Claim only what you read in the repo; say "not found" otherwise.
Work only in this folder (`../cs-dk3-b`, a local clone on branch `codex/dk3-b`). Codex cannot commit: leave the work uncommitted and list the commits you would make, one per part, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>". Never push.
Two others work at the same time:
- **Lane A** (Sol) builds the Mixer window, in `apps/web/src/desk/mixer/` and `desk/windows/mixer.tsx`.
- **The Kit lane** (Sonnet) builds the plugin kit and AutoFace in `packages/plugin-ui/`.

The coordinator owns the Plugin and Instrument windows. Touch only the files under "Files you own".

## Read first

- `CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`.
- `docs/design/workspace-spec.md`, especially §2 (windows), §5 (states, the browser, empty states) and §6 step 4.
- `docs/reviews/how-it-works-2026-10-11.md`: §1 (the walkthrough), §2.3 (UX) and §4 (DK3).
- `docs/reviews/dk2-review.md`: findings 3, 6 and 9.

The desk as it stands:
- `apps/web/src/desk/Desk.tsx`, `Window.tsx`, `workspace.ts` (`workspaceStore.open(type, ref)`, `openPlugin`), `registry.ts`, `layout.ts` and `commands.ts`;
- `bodies.ts`, the window-body registry: `registerBody(type, Component)`, where a body gets `{ window }` with its `ref`;
- `drag.ts` (`readDrag`, `isDeskDrag`) and `Browser.tsx` (`writeDrag`);
- `apps/web/src/pages/Synth/grid.ts`, the shared grid helpers from DK2;
- `apps/web/src/pages/Synth/session.ts`, the only way the desk reaches the song, engine and transport.

## The task

**B1. Four editor windows.** Register their bodies in `apps/web/src/desk/windows/editors.tsx` and set their `status: "built"` in `registry.ts`; that is the only edit you make to `registry.ts`.
- Playlist (`parts/PlaylistView.tsx`), Piano roll (`parts/RollView.tsx` + `RollGrid.tsx`), Step sequencer (`parts/DrumRoll.tsx`) and Channel rack (`parts/RackView.tsx` + `AddTrackSheet.tsx`) become window bodies. **Keep their logic:** wrap and adapt, don't rewrite. Every existing test of these parts passes unchanged, and the phone page (`pages/Synth/index.tsx`) looks and behaves exactly as before.
- **Window refs:** a Piano roll window shows one pattern and channel; a Step sequencer shows one drum pattern. Use `WindowRef` `{kind:"pattern", id}` or `{kind:"channel", id}` from `packages/synth/src/schema/workspace.ts`, and keep several open at once (`multi: true`).
- **The playlist's "open" flow** (today `onOpen` switches the phone's view) opens or focuses the matching Roll or Step window with `workspaceStore.open`. The rack's per-channel "open instrument" opens the Instrument window (`workspaceStore.open("instrument", {kind:"channel", id})`). That body is the coordinator's and shows a placeholder until it lands.
- **Fit a window, not a phone:** each body fills its window body, resizes with it (a `ResizeObserver`, no fixed 412 px), scrolls inside itself, and keeps its gestures (the grid helpers in `grid.ts`). Desk styling goes in a new `apps/web/src/desk/editors/editors.css`, scoped under `.desk`, with the workspace tokens. Never change `synth.css` or `playlist.css` for the desk.
- **Drop targets** (`readDrag`):
  - **Channel rack:** a `module` of category instrument, or a `sound`, adds a track with it. Use the existing add-track helpers (`addtrack.ts`, `sounds.ts`) through `session`/the store's `edit`.
  - **Rack row:** a `pack-file`/`sample` on a Drum Kit pad or a Sample Synth row loads it, through the same path the phone's pickers use (`takePackFile`, then the sample command).
  - **Playlist:** a `pattern` drops a block at the pointer's bar.
  - Every drop is one undo step. A refused drop says why in the desk's notice line, never silently.
- **Keys:** the editors' own keys work while focus is inside their window and never steal the desk's command keys (`commands.ts` `handleDeskKey`).

**B2. The Project window restyled** (DK2 finding 3). `desk/windows/ProjectWindow.tsx` gets the desk tokens. Versions become a dated list: "Today 14:02", "Yesterday", then the date, using `Intl.DateTimeFormat`, never raw ISO text. Open uses a styled button with a hidden file input, not the browser's plain file button. Its logic and `projectApi.ts` stay as they are.

**Tests:**
- every built window's body renders inside `Desk` for the check-song shape (`psyTemplate()`) with no throw;
- the playlist's open goes to `workspaceStore.open` with the right ref;
- each drop target accepts and refuses the right kinds (a pure function per target, tested);
- `bodies.test.ts` stays green (built equals registered);
- the dated version labels (pure function, fixed "now").

## Files you own

- New: `apps/web/src/desk/editors/**`, and the body registrations in `apps/web/src/desk/windows/editors.tsx`.
- Edit: `apps/web/src/desk/windows/ProjectWindow.tsx` (B2 only), and the `status` field of the playlist, roll, steps and rack entries in `apps/web/src/desk/registry.ts`.
- Edit, only to make them fit a window (an optional prop, a container size instead of the viewport, a callback instead of a phone view switch), with the phone behaviour unchanged: `apps/web/src/pages/Synth/parts/{PlaylistView,RollView,RollGrid,DrumRoll,RackView,AddTrackSheet}.tsx`.
- Tests next to the files above.

Don't touch:
- `Desk.tsx`, `bodies.ts`, `drag.ts`, `workspace.ts` or `session.ts`;
- `store.ts`, `audio.ts`, `sync.ts`, `index.tsx` or `synth.css`;
- any file of lane A (`desk/mixer/**`, `windows/mixer.tsx`, `MixerView.tsx`, `TrackFxSheet.tsx`, `HqFxView.tsx`, `FxControls.tsx`);
- `packages/**`.

If you need a change in a file you don't own, describe it in the report.

## Rules

Read `docs/workers/rules.txt` (non-negotiable). Also:
- No new dependency.
- No native `<select>`.
- No middle dots as separators, no all-caps labels, no `→` on buttons, no monospace numbers (use tabular figures).
- zustand selectors return primitives or are memoised.

## Gates

- `npm run typecheck`, `npm run build`, and the focused tests: `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/{playlist,roll,droll,rack,tracks}*`, plus any test file you touch.
- Never the whole suite, never `flock`.
- Don't open a browser. List the Chrome checks for the coordinator (who runs `~/pw/desk-reach.mjs` on the check song).

## Report

- For B1 and B2: Done, Blocked (the reason and one question) or Cancelled.
- Then:
  - the commits you would make;
  - the files changed;
  - the gate results with numbers;
  - any change you need in a file you don't own;
  - the browser checks to run.
- Cite `path:line` for every claim.
