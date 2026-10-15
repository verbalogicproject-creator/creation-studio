# Task: DAW Wave 2, lane D (the quality loop and templates). Sonnet, clone `../cs-quality`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-15. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-quality` (branch `sonnet/wave2-quality`). Commit after each finished step with the trailer "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"; never push.

## Why
- **Refusals are lost.** The store keeps only the last notice (`apps/web/src/pages/Synth/store.ts:222,379`; `apps/web/src/debug/reporters.ts:58–64` remembers one string, no id or count). Wave 1 turned every dead end into a plain-word refusal ("Select an instrument track before making a clip"), so each refusal is a friction event (T31). 63 `setNotice(` calls in 23 files; other lanes own most of those files.
- **Right-click does nothing useful in a detached window:** popups get keys (`desk/detach.ts:90–93` `forwardKeys`) but not the context menu, which is placed on the main bench (`Desk.tsx:105–123`).
- **Templates:** there is one (psy). `NewSong` allows `"empty" | "psy"` (`songApi.ts:35`; server `packages/synth/src/node/store.ts:55–66`); File > New always applies `psyTemplate()` (`sync.ts:283`). The user wants: Psy (today's), Empty, Psy starter (Kick and Psy Bass with home lanes and starter clips at 145 BPM, Sync on), and From this song (its tracks, Sounds and sections, without notes or audio, saved as the user's own template).
- **Rule R5 "saved means saved":** `snapshotOf` lists its keys by hand (`desk/workspace.ts:78`); no test checks every `Workspace` key survives.

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md`, `docs/workers/briefs/wave2-common.md`, the plan's "Lane D", `apps/web/src/desk/windows/journeys.tsx` (the Journeys window, filters at line 10), `packages/director/src/index.ts` (`collaborativeReport`), `apps/server/src/sounds.ts` (how user Sounds are stored: the model for user templates), `pages/Synth/addtrack.ts` (`addTrackCommands`, starts usable).

## The task
1. **Refusal ids:** `setNotice(words, id?)` (backwards compatible: every existing call keeps working); with no id, the id is a stable hash of the normalised words (digits and quoted names folded, so "Track 3 …" and "Track 4 …" are one refusal). `reporters.ts` keeps a ring of refusals by id (count, first and last time, the latest words). `setNotice(undefined)` still clears.
2. **A Refusals tab** in the Journeys window: ranked by count, with the words and when; the ring also goes into `collaborativeReport` so a pasted report carries it.
3. **Right-click in detached windows:** `forwardContextMenu(doc, handle)` beside `forwardKeys`, and the desk's menu rendered inside the popup's own container (a per-popup menu portal), positioned in the popup's coordinates. Text fields in a popup keep the browser's menu (as on the desk).
4. **Templates:** a template registry in a new `apps/web/src/pages/Synth/templates.ts` (`{id, label, build(): Song or commands}`); Psy and Empty as today; Psy starter from `addTrackCommands` (Kick and Psy Bass, Sync on); "From this song" saved to the data folder through a new Origin-guarded server route (like user Sounds; tracks, instruments, inserts, sends, Sounds and sections; no notes, no audio, no assets). File > New from template (`file.new-template`, replacing the stub in `desk/menu/files.ts`) lists them; creating a song from one is a normal new song (the first-run recovery in `sync.ts:24–25` keeps working).
5. **The R5 test:** in `apps/web/src/desk/workspace.test.ts`, every `Workspace` schema key set to a non-default value survives `snapshotOf` and a reload; and `Object.keys(snapshotOf(…))` equals `Object.keys(Workspace.shape)`.

## Tests (one per done-when)
`apps/web/src/debug/refusals.test.ts` (ids stable across digits, counts, the ring in the report), `apps/web/src/desk/detach.test.tsx` (contextmenu forwarded, menu in the popup), `apps/web/src/pages/Synth/templates.test.ts` (each template builds a valid song; the starter has two tracks with home lanes and clips, Sync on; From this song carries no notes or assets), a server test for the template route, `apps/web/src/desk/workspace.test.ts`.

## Files you own
`apps/web/src/pages/Synth/store.ts` (the notice part only), `apps/web/src/debug/reporters.ts`, `apps/web/src/desk/windows/journeys.tsx`, `apps/web/src/desk/detach.ts`, `apps/web/src/desk/Desk.tsx` (context-menu forwarding into popups only), `apps/web/src/desk/menu/{files.ts,MenuHost.tsx}`, `apps/web/src/pages/Synth/{templates,sync,songApi}.ts`, `packages/synth/src/node/store.ts` (new-song kinds only), a new server route file for templates and its registration in `apps/server/src/app.ts`, `apps/web/src/desk/workspace.test.ts`, their tests, `docs/workers/reports/wave2-quality.md`.
**Never:** `parts/PlaylistView.tsx`, `desk/editors/**`, `desk/performance/**`, `desk/contextmenu.ts`, `session.ts`, the coordinator files.

## Rules (all Wave 2 lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network (unless your brief says otherwise). Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R7 in `docs/co-planner/design-rules.md` are binding (R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks).
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first. Every song change is one command envelope (one undo step) unless the brief says "quiet".
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) that comes up while building, in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## The contracts already on master (2026-10-15)
- Commands `slice_range`, `clear_range {channel?}`, `duplicate_range {to?}`, `insert_time`, `delete_time`, `place_audio` in `packages/synth/src/commands.ts` (all take an `idPrefix`; tests `packages/synth/test/range-verbs.test.ts`).
- `workspace.selection.range?: {start, end}` (beats) in `packages/synth/src/schema/workspace.ts`.
- Desk verbs in `apps/web/src/desk/verbs.ts`: object kind `range`, `range.duplicate|clear|clear-track|slice|insert-time|delete-time`, `clip.bake-tempo`, `file.new-template`, and `VerbTarget.range`. Their handlers are stubs that say "is being built (DAW Wave 2)" in `desk/editors/verbs.ts` and `desk/menu/files.ts`; replace the ones your lane owns.
- The plan: `docs/synth/plans/daw-wave2-2026-10-15.md`.

## Report
`docs/workers/reports/wave2-quality.md`: Done or Blocked per numbered task, the commits, gate numbers, what needs a browser check, and any insight.
