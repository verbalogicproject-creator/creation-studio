# Wave 2 lane D (quality loop and templates): report

Branch `sonnet/wave2-quality` in `../cs-quality`. All five tasks Done.

## Tasks
1. **Refusal ids: Done.** `setNotice(words, id?)` (store.ts) counts each refusal in a ring in `debug/reporters.ts` (`rememberRefusal`, `refusalId`, `refusalList`, max 50, oldest evicted). Id = FNV-1a of the normalised words (digits and quoted names folded). `setNotice(undefined)` clears and does not count. The ring is registered as director state `refusals`, so the pasted `collaborativeReport` carries it (no change to `debug/director.ts` needed). Test: `debug/refusals.test.ts`.
2. **Refusals tab: Done.** Journeys window has a Journeys | Refusals toggle; the list is ranked by count with words and "N min ago" (refreshes on the console's 1 s clock). Test in `windows/journeys.test.tsx`.
3. **Right-click in detached windows: Done (needs a browser check).** `forwardContextMenu(doc, handle)` and `menuPlacement` in `detach.ts`; `openDetached` takes `onContextMenu`; `Desk.tsx` keeps `popupMenu` state and renders the same `ContextMenu` through a portal into the popup's container, in the popup's coordinates. The desk's React context handlers skip events that come from a popup document (they reach the tree through the portal and used to place the menu on the main bench). Text fields keep the browser menu (`contextAction` "native"). Test: `desk/detach.test.tsx` (forwarding, placement, markup at the coordinates, a text field stays native).
4. **Templates: Done.** `pages/Synth/templates.ts`: registry (`BUILT_IN_TEMPLATES`: Psy, Empty, Psy starter), `psyStarter()` (Kick and Psy Bass via `addTrackCommands`, bass with `PSY_BASS_PARAMS` so Sync is on, loop 16 beats), `songAsTemplate` (instrument tracks with Sounds, inserts, sends, returns, lanes with home tracks and empty clips, sections; no notes, audio patterns, assets, takes, cables), `createFromTemplate` (empty server song then one envelope), client for `/api/templates`. Server: `apps/server/src/templates.ts` (GET, POST, DELETE; re-checks no notes/audio/assets/recordings), registered in `app.ts` under the Origin guard. UI: File, New from template opens a "templates" dialog (MenuHost) listing built-in and own templates, with "From this song" (name + Save as template) and Delete for own ones. Unsaved edits show the existing "new-unsaved" dialog. Tests: `templates.test.ts`, `apps/server/test/templates.test.ts`, three cases added to `desk/menu/files.test.ts`.
5. **R5 test: Done.** `desk/workspace.test.ts`: a `Required<Workspace>` fixture (a new schema key will not compile until given a value), every key non-default, `Object.keys(snapshotOf(..))` equals `Object.keys(Workspace.shape)`, and a save/reload round trip.

## Files touched beyond the "Files you own" list (small, needed)
- `apps/web/src/desk/ContextMenu.tsx`: uses the menu's own `ownerDocument` (outside-click, focus, arrows) so it works inside a popup.
- `apps/web/src/desk/menu/host.ts`: one dialog kind `{ kind: "templates" }`.
- `apps/web/src/desk/windows/journeys.css`, `journeys.test.tsx`: tab styling and test.
- `apps/web/src/desk/detach.test.tsx` is new beside the existing `detach.test.ts`.

## Not done / decisions
- `sync.ts`, `songApi.ts` and `packages/synth/src/node/store.ts` unchanged: `session.ts` is off limits so the desk cannot pass a template through `newSong`; `createFromTemplate` creates an empty song (`template: "empty"`) and applies one envelope, then `session.openSong`. The first-run path (`createFirst`, `TEMPLATE_PENDING_KEY`) is untouched. If the apply fails after the create, an empty song is left in the library (the error is shown); the first-run key recovery is not used for user-made songs.
- File > New (Ctrl+N) still makes the Psy song, as before.

## Commits (on sonnet/wave2-quality)
Refusal ids; Refusals tab; detached right-click; Templates; R5 test; this report.

## Gates
typecheck clean; build ok; focused tests 22 files, 160 tests pass (refusals, journeys, detach x2, contextmenu, desk, menu, workspace, templates web and server, sounds, sync, wording, boundaries). SAG and surface graph regenerated last: no diff (no new SAG ids). Whole suite not run (coordinator's).

## Needs a browser check
- Right-click in a detached popup: the menu appears at the pointer inside the popup, items run, Esc/outside click close it, a text field keeps Chrome's menu, closing the popup removes the menu.
- File > New from template: dialog, each template makes and opens a song; Save as template then appears in the list; Delete works.
- Refusals tab ticks up while using the desk.

## Insights / third knowledge
- The refusal ring plus the report: a pasted report now tells the AI which dead ends the user hit most, so friction events (T31) become a ranked to-do list without any new instrument. The same ranking could feed the co-planner's taste notes.
- Portals carry React events across documents: a popup's right-click already reached the desk's handler and was drawn on the wrong bench. Any future popup feature (drops, key capture) should check `target.ownerDocument`.
- `songAsTemplate` plus the Origin-guarded route is also a "share a rig" format: a Sounds-only song skeleton, near a user Sound's storage model.
