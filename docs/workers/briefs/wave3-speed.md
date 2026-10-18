# Task: DAW Wave 3, lane S (the GUI lag). Terra 5.6 `xhigh`, clone `../cs-speed`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-speed` (branch `codex/wave3-speed`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"; never push.

## Why
The user: "the DAW is suddenly lagging, going from window to window isn't smooth any more, playing is slow to react; sound is good, the GUI looks like it's struggling to keep up." Measured headless: 60 fps idle, **28 fps while playing**, ~40 React commits/s. Causes found in code (fix all four in your files; lane P fixes the playlist):
1. **The guard light writes the audio store 30×/s forever:** `packages/synth/src/host/browser/transport-player.ts:55–62` posts the guard reduction every `sampleRate/30` frames even when stopped; `apps/web/src/pages/Synth/audio.ts:331` sets `guardReduction` unconditionally, waking ~24 `useAudio` hooks, 7 subscribers and every `useSession` hook (`session.ts:120–146` rebuilds an object per read); `desk/windows/mixer.tsx:58` selects the raw float, so the mixer and every strip re-render 30×/s, even minimised. Fix: post only when the reduction crosses on/off (keep the export's guard numbers as they are); store a boolean (`guardActive`), written only on a change; GuardLight selects the boolean.
2. **`session.ts` `read()`** builds a new object on every call for every `useSession` hook: cache it and rebuild only when its inputs change.
3. **Ears on "track"** tears down and rebuilds its tap lease, SAB ring and two worklets on every selection change (`desk/ears/EarsBody.tsx:23–26`, `controller.ts:63–113`). Fix: debounce the selection (~150 ms) and swap only the tap lease and the tap player's ring, keeping the analysis worklet; never leak a lease (four slots).
4. **The step grid** filters the channel's notes twice per cell on every 90 ms playhead tick (`pages/Synth/parts/DrumRoll.tsx:68–71`, `droll.ts:51–58`): index each row's notes once per render (a step → notes map; the selection as a Set).

## Read first
CLAUDE.md, `docs/workers/briefs/wave3-common.md`, design rule R7 (two clocks), the plan's "Lane S".

## Tests
- `apps/web/src/pages/Synth/speed.test.ts` (or split by area): a guard message stream writes the store only on edges; `read()` returns the same object while nothing changed; Ears changing track re-leases without new worklet nodes and never holds two leases; the step grid's notes are indexed once per render (a call counter).

## Files you own
`packages/synth/src/host/browser/transport-player.ts`, `packages/synth/src/host/browser/transport.ts` (the guard handler only), `apps/web/src/pages/Synth/audio.ts` (the guard write), `apps/web/src/desk/windows/mixer.tsx` (GuardLight's selector), `apps/web/src/desk/ears/**`, `apps/web/src/pages/Synth/session.ts` (`read()`), `apps/web/src/pages/Synth/parts/DrumRoll.tsx`, `apps/web/src/pages/Synth/droll.ts`, their tests, `docs/workers/reports/wave3-speed.md`. Rebuild the runtime bundle after engine/host changes.
**Never:** the playlist files (lane P), the Oracle face (lane O), `desk/menu/files.ts` (lane F), the coordinator files.

## Report
`docs/workers/reports/wave3-speed.md`: Done or Blocked per cause, the commits you would make, gate numbers, what needs the browser frame budget, any insight.
