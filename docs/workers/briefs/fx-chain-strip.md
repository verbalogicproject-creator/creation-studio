# Task E: an effects strip inside every instrument window. Terra `high`, clone `../cs-fx-chain`

The user (2026-10-12): "an easy, intuitive way to link/chain FX to instruments." Today effects are added in the mixer's slots or
the Routing view, a detour from the sound you are shaping. Build the chain where the instrument is.

Read first: `CLAUDE.md` (the song is the bus: every edit is a command envelope, one undo step; only the coordinator edits the schema,
`commands.ts`, `validate.ts`), `docs/workers/rules.txt`, `apps/web/src/desk/plugin/PluginFrame.tsx` (the body of Plugin and
Instrument windows), `apps/web/src/desk/catalog.ts` (`MODULE_CATALOG`, descriptor-driven), `apps/web/src/desk/drag.ts` (drag kinds),
`apps/web/src/desk/workspace.ts` (`openPlugin`), the mixer's insert slots (`apps/web/src/desk/mixer/`, `windows/mixer.tsx`) for how
inserts are added today, and the routing commands in `packages/synth/src/routing.ts`: `add_insert`, `remove_insert`, `move_insert`,
`set_bypass` (use them as they are; no new command types).

## The task
1. **`apps/web/src/desk/plugin/FxStrip.tsx`**: under the face of an **Instrument** window (and a channel's instrument opened as a
   Plugin window), a compact strip of the channel's insert chain in signal order. Each effect is a chip: its name, a bypass latch
   (`set_bypass`), click to open its face (`openPlugin`), a remove action with an undo-able confirm-free removal (the undo restores it),
   drag a chip left/right to reorder (`move_insert`, one undo step). A **+** opens a short menu of effects from `MODULE_CATALOG`
   (category effect) grouped as in the browser; choosing one appends it (`add_insert` at the end of the chain) and opens its face.
2. **Drop to chain:** dragging an effect from the desk's browser onto an Instrument window appends it to that channel's chain (a
   drop target on the window body; reuse `drag.ts` kinds; highlight while dragging).
3. **The strip fits:** one row (scrolls horizontally when long), the window's fit-to-face sizing still works (the strip is part of
   the measured body: check `wantsFaceFit` in `PluginFrame.tsx`), keyboard reachable, every control through the kit or with
   `data-sag-id` from `kit/sag.ts`/`desk/sag/ids.ts` (new ids declared in the SAG surface so the drift test passes), wording follows
   `wording.test.ts`.
4. **Tests:** render tests (react-dom/server or the desk's existing test style) that the strip lists inserts in order, that +
   appends via `add_insert`, that bypass/remove/reorder send exactly one command envelope each, and that the drop target accepts only
   effect drags. Regenerate SAG then the surface graph at the end.

## Rules
Only your clone `../cs-fx-chain` (branch `codex/fx-chain`). Files you own: `FxStrip.tsx` (new), its CSS and tests, the minimal
wiring in `PluginFrame.tsx`, a new drag kind or drop handler in `drag.ts` if needed, SAG id declarations for the strip. Never the
schema, `commands.ts`, `validate.ts`, `engine/**`, DSP, other windows' internals. No browser (list what the coordinator should check in
Chrome), no network, no spend. Gates: typecheck, `npx vitest run apps/web/src/desk packages/plugin-ui`, `npm run build`. Never the
whole suite, never `flock`, nothing left running.

## Report
Done/Blocked per part; the commands each gesture sends; what needs a Chrome check; the commits you would make ("Co-Authored-By:
GPT-5.6 Terra via Codex <noreply@openai.com>").
