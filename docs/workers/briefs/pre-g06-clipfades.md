# Task: pre-G06 wave, lane L1 (gain and fades on the playlist clip). Sol `high`, clone `../cs-clipfades`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-clipfades` (branch `codex/pre-g06-clipfades`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
Audio clips have no gain and no editable fade (G07 in `improvements-gaps.md`): a reverse cymbal into a drop, a faded texture, a tail pickup are impossible. The user chose **both** fast handles on the clip and an exact-value **properties popover** (design rule R9). The model is on master (`Block.gainDb`, `fadeIn`, `fadeOut`, the command `set_clip_fades`); lane L2 makes the engine play them.

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R8, R9), `docs/workers/briefs/pre-g06-common.md`, the plan's "Lane L1".

## The task
1. **Corner handles:** on an audio clip, the top-left and top-right corners are fade handles (new hit parts `fadeIn`, `fadeOut` in `pages/Synth/playlistgesture.ts`, next to `body`/`end`); dragging inward sets the fade (snapped to the playlist grid, Alt free); the fade curve is drawn over the waveform; one `set_clip_fades` envelope on pointer-up.
2. **The gain line:** a horizontal line on the clip (hit part `gain`): drag up/down sets `gainDb` (shown in dB while dragging; double-click resets to 0 dB, which removes the field); one envelope per drag.
3. **The waveform** of an audio clip shows the clip's own source window (`offset`, `srcIn`/`srcOut`, repeats), not the whole asset (`peaksMini`, `playlist.ts:164`), and is scaled by the gain.
4. **Crossfades:** two overlapping audio clips on one lane draw a crossfade where the left one's fade-out and the right one's fade-in meet; a right-click on the overlap offers "Crossfade" (sets both fades to the overlap length, equal power, one envelope).
5. **The properties popover** (`parts/ClipPopover.tsx`, new): from a double-click on an audio clip's title or right-click > Properties (`clip.properties`): Gain (dB), Fade in / Fade out (beats, with the curve), the source window, loop, stretch and Bake to tempo; Esc closes; one envelope per change. Replace the `clip.properties` and `clip.fades-reset` stubs in `desk/editors/verbs.ts` (those two lines only).
6. `diffBlocks` (`playlist.ts:189`) knows the new fields, so moves and copies keep gain and fades.

## Tests
- `apps/web/src/pages/Synth/clip-fades-ui.test.ts`: each gesture (fade-in handle, fade-out handle, gain line, crossfade, popover change, reset) sends one envelope with the expected fields; moving and copying a clip keeps its gain and fades.

## Files you own
`apps/web/src/pages/Synth/parts/PlaylistView.tsx` (audio clip rendering and pointer), `apps/web/src/pages/Synth/playlistgesture.ts`, `apps/web/src/pages/Synth/playlist.ts` (`diffBlocks`, `peaksMini`), new `apps/web/src/pages/Synth/parts/ClipPopover.tsx`, `apps/web/src/pages/Synth/playlist.css` (the clip's handles and popover), the two verb lines in `desk/editors/verbs.ts`, their tests, `docs/workers/reports/pre-g06-clipfades.md`.
**Never:** the engine (`packages/synth/src/engine/**`, `unroll.ts`), `node/export.ts`, the mixer, the coordinator files.

## Report
`docs/workers/reports/pre-g06-clipfades.md`: Done or Blocked per task, the commits you would make, gate numbers, what needs a browser check, any insight.
