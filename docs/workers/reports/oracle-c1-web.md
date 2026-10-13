# Oracle C1 lane D (web): report

## Parts
1. Split stems: Done. "Split into stems" and "Vocals only" in `PlaylistView` `menuItems` (shared with the phone block sheet, so part 5 is Done too). `stemsApi.ts` (POST then poll 250 ms; reads `/api/gpu/jobs/:id` for progress), `stems.ts` (one `place_stems` command, `muteOriginal: true`, unused `stemsN` prefix, label "Split into stems"), `parts/StemsSheet.tsx` (status, progress bar, Cancel which also cancels the job, error in words).
2. Groove capture: Done. "Drums to Drum Kit" and "Bass line to Psy Bass", one envelope labelled "Capture groove": (a new track via `addTrackCommands` if the song has none), a MIDI pattern of the block's length, a new lane and a block at the block's start. `groove.ts` pure helpers + tests. Pad mapping: by pad name (kick; snare, then clap/rim; hat), else GM pad order (kick 1, snare 2, hat 3). The starter kit has no kick pad, so kick falls back to pad 1 (the Snare pad): the coordinator may prefer to send kicks to the song's Kick channel instead.
3. GPU chip: Done. `desk/gpu/GpuChip.tsx`, `useGpuStatus.ts`, slot in `StatusBar.tsx`. Poll 10 s, 2 s with the panel open, none when hidden. Queue with Cancel per job, Pause/Resume, Unload now.
4. SAG ids: Done for the chip, its panel keys and the StemsSheet keys (`sagIds.command`). The context-sheet items (`playlist.menu.item.*`) carry no SAG ids, like every existing item there (`CtxItem` has no sagId field; not mine).
5. Phone: Done through the shared `menuItems`.

## Open points for the coordinator / lane C
- The brief's route table has NO pause or unload route. I coded `POST /api/gpu/pause {on}` and `POST /api/gpu/unload` (both answering a GpuStatus). Lane C must provide them or tell me the real paths (`gpuApi.ts` only).
- `GET /api/gpu/stems/:job` is assumed to answer `{status, stems?, error?}`; progress comes from `GET /api/gpu/jobs/:id`.
- Groove request: `bpm` is the song tempo at the block's start, `startSeconds` is the block `offset` (beats) converted at that tempo, sent only when above 0. Note `beats` are taken as relative to that start.
- I added a small CSS block to `apps/web/src/desk/tools/tools.css` (the panel); outside the owned list, one append.

## Commits
See `git log sonnet/oracle-web` (helpers + tests; UI + chip + report).

## Gates
- typecheck: clean. build: ok.
- vitest: groove (8), stems (4), gpuApi (2), playlist*, desk/sag, test/boundaries, desk/wording: 17 files, 133 tests, all pass (after fixing a middle dot the wording gate caught).
- SAG surface and surface graph regenerated last (7 and 12 tests pass); they produced no file changes.

## Chrome checks
- Right-click or long-press an audio block: the four new items; run "Split into stems" with the server's GPU routes: sheet progress, Cancel, error text, then the stem tracks under the block and one undo.
- "Drums to Drum Kit" on a song with and without a Drum Kit; "Bass line to Psy Bass" likewise; one undo each.
- Status bar: the GPU chip text, panel open upward (CSS position/overflow at the right edge), Cancel, Pause/Resume, Unload; polling stops in a hidden tab.
- Phone page: the same block menu items.
