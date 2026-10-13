# Task: Split stems and Groove capture in the playlist, plus the GPU chip (Oracle C1, lane D, Sonnet)

You are an implementation worker (Sonnet, an Agent) on Creation Studio. Work only in `../cs-oracle-web` (branch
`sonnet/oracle-web`) and commit after every finished step, each subject ending with
"Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push. Today is 2026-10-13.

## Read first
CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md` (cycle 1), `packages/synth/src/commands.ts` (`place_stems`
and `STEM_ROLES`: the command you send), `packages/gpu/src/protocol.ts` (job and status shapes),
`apps/web/src/pages/Synth/freezeApi.ts` (the polling pattern), `apps/web/src/pages/Synth/playlist.ts` and
`parts/PlaylistView.tsx` (the block menu, `menuItems`; "Make unique" shows how a block action is built),
`apps/web/src/pages/Synth/drumkit.ts`, `addtrack.ts`, `packmidi.ts` (a MIDI pattern onto a kit), `apps/web/src/desk/StatusBar.tsx`,
`packages/plugin-ui/src/kit/sag.ts` (SAG ids).

## The server routes (lane C builds them in parallel; code against these shapes, test with fetch mocks)
| Route | Answers |
|---|---|
| `POST /api/gpu/stems {asset, two?: "vocals"}` | `{job}` or `{stems}` when cached |
| `GET /api/gpu/stems/:job` | `{status, stems?: {drums,bass,other,vocals | no_vocals: AssetRef}}` |
| `GET /api/gpu/jobs/:id` | A `GpuJob` |
| `POST /api/gpu/jobs/:id/cancel` | The cancelled job |
| `GET /api/gpu/status` | A `GpuStatus` |
| `POST /api/groove {asset, part: "drums" \| "bass", bpm, startSeconds?}` | `{notes}`: drums give GM pitches (36 kick, 38 snare, 42 closed hat) with beats and velocity; bass gives pitches, beats and durations |

## The task
1. **Split stems.** An audio block's menu item "Split into stems", plus "Vocals only" (the `two: "vocals"` variant), in `PlaylistView`'s `menuItems`.
   - `stemsApi.ts` starts the job and polls it at 250 ms like `freezeApi.ts`.
   - A small sheet, `parts/StemsSheet.tsx`, shows progress, a Cancel button, and the error in plain words.
   - When it's done, send one `place_stems` command (`idPrefix` from the existing id helpers, `muteOriginal: true`) with the label "Split into stems". That is one undo step.
2. **Groove capture.** Menu items on an audio block:
   - **"Drums to Drum Kit":** the notes become a new MIDI pattern of the block's length, at the block's start, on a Drum Kit track.
     - Use the song's first Drum Kit track, or add one with the existing `addtrack` helpers.
     - Map GM pitches to that kit's pads by pad name (kick, snare or clap, hat), falling back to the GM pad order.
   - **"Bass line to Psy Bass":** the same, on a Psy Bass track.
   - Each capture is one envelope ("Capture groove"), so it undoes in one step.
   - Pure helpers in `groove.ts` (notes to pattern and commands) with unit tests.
3. **The GPU chip.** A status-bar slot in `apps/web/src/desk/gpu/`.
   - It shows the loaded model (or "GPU idle"), "paused", and the queue count.
   - Clicking it opens a small panel: the queue with a cancel per job, "Unload now", and pause/resume.
   - It polls `GET /api/gpu/status` every 2 s only while the panel is open, and every 10 s otherwise. No polling when the page is hidden.
4. **SAG ids** on every new control, through `sagIds` (never hand-made strings).
5. **The phone page** gets the same block actions through its existing block sheet, if `menuItems` is shared. Don't build phone-only UI.

## Rules
- **Files you own:**
  - `apps/web/src/pages/Synth/{stems,stemsApi,groove,gpuApi}.ts` and their tests;
  - `apps/web/src/pages/Synth/parts/StemsSheet.tsx`;
  - `apps/web/src/pages/Synth/parts/PlaylistView.tsx` (the menu items and opening the sheet only);
  - `apps/web/src/desk/gpu/**`;
  - one slot in `apps/web/src/desk/StatusBar.tsx`;
  - `docs/workers/reports/oracle-c1-web.md`.
- **Not yours:** the schema, `commands.ts`, `validate.ts`, server code. Ask the coordinator if a command is missing.
- **Code style:** zustand selectors return primitives or are memoised. Desk windows reach the engine only through `session.ts`. Follow the existing sheet, menu and token styles. Every edit goes through command envelopes.
- No browser (the coordinator does Chrome), no network, no spend.

## Gates
- `npm run typecheck`.
- Focused vitest suites for your files, plus `apps/web/src/desk/sag` and `test/boundaries.test.ts`.
- `npm run build`.
- Then regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`), then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), in that order, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/oracle-c1-web.md`: Done or Blocked per part, the commits, gate numbers, and what the coordinator should check in Chrome.
