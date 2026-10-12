# Follow-up: a compact 3D Delay face (`delay3d`). Sol `high`, clone `../cs-fx-delay3d`

The user (2026-10-12), after seeing the face: "3D delay could use a better, more compact GUI." Read `fx-common.md` (still binding),
your `fx-delay3d.md`, your current face `packages/plugin-ui/src/delay3d/`, and the compact precedent: the Wavetable face
(`packages/plugin-ui/src/instruments/wavetable/`, WT3: a small glass on top, tabs below, every control in a tab, one fixed size).

## The task
1. **Redesign the face to fit a 960 x ~600 window with no scrolling** (the desk now sizes a window to its face; aim for the smallest
   face that stays readable). A compact glass: the top-down listener drawn smaller (the four taps still draggable, the orbit live),
   beside or above a **tap strip**: one compact row per tap (time on the grid, level, azimuth, distance) instead of separate plates.
2. **Tabs** for the rest (as WT3): Taps, Loop (feedback, route, LP/HP, drive, tone, diffusion), Space (spread, orbit depth/rate/sync,
   width, headphones/speakers with its one-line caption), Output (duck and its key note, mix, level). The beat ruler stays, slimmer.
3. Keep every control through the kit (SAG ids, one undo step per gesture), every parameter placed, only real controls; no DSP or
   parameter changes. Update the face tests; regenerate SAG and the surface graph at the end.
4. **Report** with the face's measured size (render it with react-dom/server or a jsdom layout estimate; the coordinator checks it in
   Chrome) and a before/after note.

## Gates and report
As `fx-common.md`. Commits: list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push.
