# Task: DAW Wave 2b, lane D (Ears on the selected track). Terra 5.6 `xhigh`, clone `../cs-ears-track`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. Make reasonable assumptions; end with a finished edit or a named blocker. If a command is denied, try one other approach, then stop and report. Today is 2026-10-16. Work only in `../cs-ears-track` (branch `codex/wave2b-ears-track`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"; never push.

## Why
The Ears window (live pitch, loudness, onsets, tempo, identify; `apps/web/src/desk/ears/`) hears only the master: `masterAnalysisSource()` (`pages/Synth/audio.ts:71`) feeds the `al3-ears` AudioWorklet. It ignores the selection although design rule R3 lists Ears (`followSelection.ts:2` even says it follows). The user picked: **Ears follows the selected track (post-fader), with a Master toggle**; agents get the same through MCP `listen_live`.
The engine already has the parts: insert taps carry **raw stereo PCM** in SharedArrayBuffer rings (`packages/synth/src/host/audio-tap.ts`, LABS §98; 4 leases, `TAP_LIMIT`), but `core.tapAudio` accepts effect units only (`engine/core.ts:460–466`) and `audioTapKeys` lists effects only (`host/render-ahead.ts:135`); post-strip audio exists in the worker (`tapStrips`, `core.ts:428`, written at `:964–990`).

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R3, R7 two clocks), `docs/workers/briefs/wave2b-common.md`, LABS §98, §101, §69, the plan's "Lane D".

## The task
1. **A strip tap:** `tapAudio` accepts a channel's strip key (post-fader, pan, mute, duck) and fills the same SAB ring; `audioTapKeys` includes it. Note the silent-strip skip (`core.ts:942`) is off while a strip tap is open; measure the CPU cost with the existing measure path and report it (do not pin it in a test).
2. **Play the ring into Ears:** a small AudioWorklet that reads the tap ring at the **heard** frame (R7; pass the shared buffer through `processorOptions` as `studio-player` does) and outputs stereo into the Ears worklet; handle ring resets on an engine rebuild.
3. **Follow the selection:** Ears's source becomes `track | master | microphone` (`desk/ears/state.ts:5`); on `track` it follows `useSelectedChannel` (re-lease on change; release on close); a Master button switches back. When all 4 tap leases are in use, say so in words and stay on the master.
4. **Agents:** `packages/mcp/src/live-listen-tools.ts` source enum gains `track` (the selected track), with the status messages updated; Ears's registry commands (`apps/web/src/desk/registry.ts`, the `ears.*` entries only) gain "Listen to the selected track" and "Listen to the master".

## Tests (one per done-when)
- `packages/synth/test/strip-tap.test.ts` (engine, offline): a strip tap carries the strip's post-fader PCM, silent when the channel is muted, and releases cleanly.
- `apps/web/src/desk/ears/ears-track.test.ts`: the source follows the selection, re-leases on change, Master restores the master, a full lease table refuses in words.

## Files you own
`packages/synth/src/engine/core.ts` (tapAudio and the strip tap only), `packages/synth/src/host/render-ahead.ts` (`audioTapKeys`), `packages/synth/src/host/audio-tap.ts`, `packages/synth/src/host/browser/transport.ts` (the tap lease only), `apps/web/src/desk/ears/**`, `apps/web/src/pages/Synth/audio.ts` (the Ears source only), `apps/web/src/desk/registry.ts` (the `ears.*` entries only), `packages/mcp/src/live-listen-tools.ts`, their tests, `docs/workers/reports/wave2b-ears-track.md`.
**Never:** the playlist, roll and steps files, `desk/editors/**`, `desk/workspace.ts`, the coordinator files. Rebuild the runtime bundle (`npm run -w packages/synth bundle`) after engine changes and before the gates.

## Report
`docs/workers/reports/wave2b-ears-track.md`: Done or Blocked per numbered task, the commits you would make, gate numbers (and the measured CPU of a strip tap), what needs a browser check, and any insight.
