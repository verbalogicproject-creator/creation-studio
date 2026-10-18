# Task: pre-G06 wave, lane L3 (stem modes for the FL handoff). Sol `medium`, clone `../cs-stems`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-stems` (branch `codex/pre-g06-stems`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
Stems are the handoff to FL Studio, and today they leave out group buses and their inserts (`node/export.ts:289`): a compressed drum group arrives in FL uncompressed (G04 in `improvements-gaps.md`). The engine can already tap any bus's output (`compiled.buses[id].strip`, `tapStrips`, `render.ts:131–134`). The user chose three modes: **editable tracks + a routing manifest**, **mix-preserving stem groups** with a sum check, and a **reference master**. A current bug: a channel or return whose output is a return bus is printed in two stems.

## Read first
CLAUDE.md, `docs/workers/briefs/pre-g06-common.md`, LABS §100 (latency), the plan's "Lane L3"; `node/export.ts` (stems, `stemsReadme`, the sidecar), `node/render.ts` (`tapStrips`, `stripLatencies`), `engine/compile.ts:668–721` (routing order, buses, sends, keys).

## The task
1. **`stemMode: "tracks" | "groups" | "reference"`** in `ExportOptions`, through the web body (`apps/web/src/pages/Synth/exportApi.ts`), the export sheet (`parts/ExportSheet.tsx`: a mode choice with a one-line explanation each), the server route schema (`apps/server/src/synth.ts`), the CLI (`studio song export --stems=tracks|groups|reference`) and MCP `export_song`.
2. **tracks:** today's per-track stems plus `routing.json` and an updated README: each track's output (group or master), its sends (bus, level, pre/post, on), its key sources; each group bus's inserts (module id, params), fader and pan; what FL must rebuild.
3. **groups:** one stem per input of the master: each group bus with its inserts and fader, each track routed straight to the master, each return as an "FX" stem; all in the **same** render pass (keys stay live); summed in float during the pass and compared with the master's input; the residual peak goes in the sidecar, with a warning above −90 dBFS. Group stems align like the others (`stripLatencies`).
4. **reference:** the mix WAV with the master chain described (inserts, the output guard) and the revision, marked as the approved reference.
5. **The double-count:** an export with a channel or return whose output is a return bus warns in words (and the README says which stems hold the same signal).
6. Print lane L2's guard numbers when they are on the render result (`guard: {peaks, maxDb}` → "the guard reduced N peaks, max X dB" in the report).

## Tests
- `packages/synth/test/stem-modes.test.ts`: on a song with a compressed group, a delay→reverb return and a keyed compressor, `groups` stems sum to the master input within tolerance; `tracks` writes a valid `routing.json` naming every send and key; a channel routed into a return is reported; `reference` writes the described master.

## Files you own
`packages/synth/src/node/export.ts`, `packages/synth/src/node/render.ts` (the tap set and the sum only; lane L2 owns `ENGINE_VERSION` and the guard numbers), `apps/server/src/synth.ts` (the export schema), `apps/web/src/pages/Synth/exportApi.ts`, `apps/web/src/pages/Synth/parts/ExportSheet.tsx`, the CLI export command, the MCP `export_song` field, their tests, `docs/workers/reports/pre-g06-stems.md`.
**Never:** the engine's `audioplayer.ts`, `events.ts`, `output.ts`, `compile.ts`; the playlist; the coordinator files.

## Report
`docs/workers/reports/pre-g06-stems.md`: Done or Blocked per task, the commits you would make, gate numbers, the measured sum residual on the test song, what needs a check in FL Studio, any insight.
