# Polish face and prototype chain (Sonnet, 2026-10-13)

Clone `../cs-polish-face`, branch `sonnet/polish-face`. Nothing pushed.

## Status per part
| Part | Status |
|---|---|
| 1. Face `packages/plugin-ui/src/polish/` | Done |
| 2. Registration (manifest `custom("polish", ...)` + tint, layout, `registerFace`, package exports) | Done; 4 tests fail until the DSP lane's descriptor is merged (below) |
| 3. Chain "Polish (prototype)" + index row | Done |

## Commits (each ends with the Sonnet 5.5 co-author line)
1. Polish face: face, model, css, layout (`layouts/polish.ts`), tint, fixture descriptor, `polish-face.test.tsx`.
2. Polish registration: the `FACES` line, plugin-ui `./polish` and `./polish.css` exports, `registerFace("polish", PolishFace)` in `apps/web/src/desk/windows/plugins.tsx`.
3. Chain Canvas factory chain `polish-prototype.json`, its `presets/index.json` row, `polish-chain.test.ts`.
4. Surface graph regenerated (one preset node).
5. (last) `chaincanvas-face.test.tsx` file list now includes the new chain.

## What the face draws
- Main tab: one big Amount knob (scaled L knob, readout "Off, a clean bypass" at 0), four character keys (Tight, Warm, Dense, Clean) with a one-line note per character, an output section (Auto gain latch with the caption "Matches the loudness of the input, so comparing is fair", Ceiling knob, True peak lamp, Reduction meter), and a three-column band view (Low, Mid, High) with live gain-reduction columns.
- Advanced tab: every other layout parameter on plates (input, bands, three band plates, stereo, glue, quality). Any writable parameter the layout does not know is shown on an "Other" plate, so none is ever unreachable.
- Meters, lamp and band view are drawn only when the module has the hidden meters (real controls only). All controls use the kit; SAG ids and ports come from the kit. Tabs keep hidden panels mounted.

## Parameter names I assumed (the DSP brief names only some; the descriptor decides)
Named in `polish-dsp.md`: `amount`, `character` (0..3), `auto_gain`, `ceiling`, `low_mono_hz`, `mid_width`, `oversample` (0 Eco / 1 HQ), `reduction`.
Assumed by me (reconcile on merge):
- `in_gain` (input trim), `low_cut` (20 Hz low cut switch), `xover1`, `xover2` (as promb)
- per band n = 1..3: `b{n}_thr`, `b{n}_ratio`, `b{n}_up_ratio`, `b{n}_attack`, `b{n}_release`, `b{n}_drive`, `b{n}_drive_type` (0..4, the five types of promb)
- `glue_ratio`
- hidden meters: `gr_low`, `gr_mid`, `gr_high` (dB, positive = reduced, as promb); `reduction` read as promb's 0..1 loss fraction; `tp_over` (>= 0.5 when the true peak reaches the ceiling) for the lamp
The fixture `packages/plugin-ui/test/fixtures/polish-descriptor.json` holds these. If a name differs, edit `layouts/polish.ts` (and `BAND_NAMES`/`MAIN_PARAMS` in `polish/model.ts`); if the DSP has no `tp_over`, the lamp simply disappears. If the DSP has more parameters than listed, they land on the Other plate until placed.

## Chain "Polish (prototype)" (`apps/web/public/presets/chaincanvas/polish-prototype.json`)
in -> `trim` (utility) -> `ott` (promb 0.2.0, OTT view) -> `drv` (drive, Eco, soft, auto gain) -> `xo` (crossover 120 / 2500) -> low to `mono` (utility width 0), mid to `wide` (utility width 1.15), high direct -> `rejoin` (mix) -> `lim` (limiter, ceiling -1) -> out.
Macros: 1 Amount (ott.mix 0..0.8, ott.depth 0..0.7, drv.mix 0..0.5, drv.drive 0..6), 2 Lift (ott.upward), 3 Warmth (drv.tone, inverted), 4 Width (wide.width), 5 Mono below (xo.low_freq, log), 6 Release feel (ott.time, log), 7 Ceiling (lim.ceiling).
Note: a macro can only target an inner node, so Amount cannot move the canvas's own `mix`; the canvas Mix stays a separate whole-chain dry blend (default 1). Starting node values sit near Amount 0.5. The limiter here is 0.2.0 without true peak (the DSP lane's true-peak mode is not assumed). Unverified by ear.

## Gates
- `npm run typecheck`: clean. `npm run build`: clean.
- Focused vitest (plugin-ui, desk/plugin, desk/sag, wording, preset tests, boundaries): 725 tests, 720 pass; the 5 failures were: 4 expected (below) and 1 chain-list test, fixed afterwards (`chaincanvas-face.test.tsx` 36/36). New tests: `polish-face.test.tsx` 8, `polish-chain.test.ts` 4.
- Expected failures until the DSP lane's `apps/web/public/wam/polish/` descriptor is merged: `faces.test.tsx` x2 (module list vs FACES), `gates.test.ts` gate 1, `desk/sag/faces-check.test.ts`. They compare `FACES` with the shipped descriptors. On the merge: add `polish` to the `CUSTOM` table in `faces.test.tsx` (state matrix; my test already runs the same checks on the fixture), remove the DSP lane's AutoFace `polish` line (mine is `custom`), and re-point `polish-face.test.tsx` at the shipped descriptor. Then regenerate SAG and the surface graph last (`UPDATE_SAG_SURFACE=1`, `UPDATE_SURFACE_GRAPH=1`); I regenerated them only for the new preset, since no polish descriptor exists in this clone.
- Not run: the whole suite, flock, any browser, network. Nothing left running.

## Chrome checks for the coordinator
1. Open Polish on a master insert: Main tab shows the big Amount, four character keys, output section, band columns; switch to Advanced and back; reload keeps the tab.
2. Drag Amount to 0: readout says "Off, a clean bypass"; click each character key and read its note.
3. Play audio: band columns move, Reduction meter moves, True peak lamp lights on a hot signal (needs `tp_over`).
4. Auto gain latch: toggle, confirm the caption and that the A/B sounds equally loud.
5. Cable a LFO to Amount and a character: ports show on the knob and keys; tab dots show cabled panels.
6. Phone width and light/dark: the three-column main grid wraps without overflow; the scaled hero knob (CSS transform 1.9) keeps its hit area and focus ring.
7. Load "Polish (prototype)" in a Chain Canvas on a master: hear Amount at 0 and 1, then each macro; compare against bypass, loudness-matched by ear.
8. Keyboard: Tab through the keys and knobs; Escape cancels a drag.

## Needs from the coordinator
- The merge steps above (descriptor names, CUSTOM table, AutoFace line, regenerate SAG and surface graph).
- Decide whether Amount should be able to drive the canvas `mix` (would need a canvas-schema change, not mine).
