# Task: DAW Wave 3, lane P (the playlist draws what plays, and stops re-rendering per tick). Sol `high`, clone `../cs-playlist3`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-playlist3` (branch `codex/wave3-playlist`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
1. The user's screenshot: after Split by track, each track is one 16-bar clip of a 1-bar pattern, and its note miniature is the pattern **stretched** across the whole clip (`notesMini`, `apps/web/src/pages/Synth/playlist.ts:132–140`, ignores the block's length and offset; `PlaylistView.tsx:910` passes no block). FL draws the notes in every repeat. Audio (`peaksMini`) and automation (`modMini`) clips already wrap per repeat. Seams are faint dotted lines (`playlist.css:46`). Overlapping note clips on one lane hide each other.
2. The lag: the playlist re-renders every block on each 90 ms playhead tick (`PlaylistView.tsx:200–206`), and each block got heavier in the last waves: uncached `peaksMini` (a `Math.max(...peaks)` per block), the fade SVG and handles, an un-memoised `<AutoClip>` with new prop objects each render (`AutoClip.tsx:51–54, 118–119` rebuild a 1024-point polyline), and the open `ClipPopover` doing `querySelectorAll` + `getBoundingClientRect` per render (`PlaylistView.tsx:1063–1064`, `ClipPopover.tsx:84`). Measured: 28 fps while playing.

## Read first
CLAUDE.md, `docs/workers/briefs/wave3-common.md` (the contracts: `split_into_repeats`, `clip.split-repeats`), design rules R7, R8, R9, the plan's "Lane P".

## The task
1. **Notes drawn per repeat:** `notesMini` takes the block span (offset, length, pattern length) like `peaksMini` and draws each repeat; a block starting mid-pattern starts mid-pattern. Seams solid and clear.
2. **A memoised block:** pull a clip's body into a `memo`'d `PlaylistBlock` whose props are stable (memo keys include the pattern's identity/revision so edits redraw); the playhead moves on its own layer (a CSS transform from a ref on the audible clock, R7) so a tick re-renders no block. Cache `peaksMini` per block, pattern, peaks and gain. Memoise `AutoClip` with stable props. The popover's anchor is looked up once into a ref.
3. **Overlaps:** two note clips overlapping on one lane draw a visible hatch on the overlap (audio already draws crossfades).
4. **Split into repeats:** the clip menu offers it for a clip longer than its pattern; replace the `clip.split-repeats` stub in `desk/editors/verbs.ts` (that line only) with `split_into_repeats` (`idPrefix` `repeats-<uuid>`).

## Tests
- `apps/web/src/pages/Synth/playlist-draw.test.ts`: dashes per repeat and with an offset; a playhead tick renders no `PlaylistBlock` (a render counter); a pattern edit redraws its blocks; the overlap hatch; Split into repeats sends one envelope.

## Files you own
`apps/web/src/pages/Synth/parts/PlaylistView.tsx`, `apps/web/src/pages/Synth/playlist.ts`, `apps/web/src/pages/Synth/playlist.css`, `apps/web/src/pages/Synth/parts/AutoClip.tsx` (memo only), `apps/web/src/pages/Synth/parts/ClipPopover.tsx` (anchor only), a new `parts/PlaylistBlock.tsx`, the `clip.split-repeats` line in `desk/editors/verbs.ts`, their tests, `docs/workers/reports/wave3-playlist.md`.
**Never:** the step grid and Ears (lane S), the Oracle face (lane O), `desk/menu/files.ts` (lane F), the coordinator files.

## Report
`docs/workers/reports/wave3-playlist.md`: Done or Blocked per task, the commits you would make, gate numbers, what needs a browser check, any insight.
