# Task: Wavetable W5, warm banks (no cold-switch stall). Sol `high`, clone `../cs-wt-w5`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-wt-w5` (branch `codex/wt-w5`). Codex cannot commit: leave the work uncommitted and list the commits
you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why (`improvements-gaps.md` G03, verified by the coordinator)
W4 recorded a 487 ms first-use bank build (LABS §117, line ~1580). `Wavetable.setParam()` calls `prepareWarp` synchronously when
`osc1_warp`/`osc2_warp` changes (`engine/wavetable.ts:442`), and `WtVoice` builds a bank on a mode change (`engine/wt.ts:315`). Inside the
render Worker that stops audio: choosing an unused warp mode, or automation reaching one, can drop out for half a second. The user approved the fix (2026-10-14).

## Read first
- CLAUDE.md (note "Faust first": this lane is host preparation, not sound math), HANDOFF.md, `improvements-gaps.md` §G03, LABS §72 and §117, `docs/workers/reports/wt-w4.md`.
- `engine/wt.ts` (`prepareWarp`, the bank cache, `WtVoice` warp fade), `engine/wavetable.ts` (`setParam`, tables, `WT_WARPS`), `engine/compile.ts` (how the unit is built), `host/render-ahead.ts` (load/compile, the step loop budget).

## The task
1. **Warm at load:** when a program is built or a song loads, prepare the banks for every warp mode the song can reach: each Wavetable node's saved `osc*_warp` values, automation shapes targeting them, and Sounds applied. A cable or macro driving a warp parameter makes every mode reachable: prepare those lazily (part 2), never all modes up front (a bank can be 22–176 MiB).
2. **Never build on the audio path:** a cold mode requested during playback keeps the current bank sounding, schedules the build **sliced across steps** (bounded work per render-ahead step, e.g. per mip level or frame range, sized so a step's budget holds) or off-thread if you find a clean way, then switches with the existing warp fade at the next block once ready. Deterministic offline: the offline render may build synchronously (no deadline) and must stay bit-identical to today for songs whose modes were warm.
3. **Bounded cache:** keep a byte budget (document the number and why); evict least-recently-used banks no voice holds.
4. **Visible state:** expose "preparing warp" through the unit's existing readback so the face can show it later (no face work in this lane beyond a minimal indicator if the face already has a status slot).
5. **Measure** on the PC: cold switch during playback, worst step time before vs after (report the numbers in LABS; tests never pin them).

## Tests (`packages/synth/test/`)
- A mode change during playback does not call the full synchronous build in that step (spy or a step-cost counter), and the new mode sounds within N steps.
- Load-time warm-up covers saved values and automation targets.
- Cache eviction never drops a bank a voice holds.
- Offline renders bit-identical to a fixture rendered before your edit (warm modes).

## Rules
- **Files you own:** `engine/wt.ts`, `engine/wavetable.ts`, `engine/wtmod.ts`, the Wavetable lines of `engine/compile.ts` and `host/render-ahead.ts` (a warm-up hook and the slice budget only), the Wavetable face's status slot if one exists, tests, a LABS section, `docs/workers/reports/wt-w5.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `engine/stretch.ts`, `engine/audioplayer.ts` (another lane), `node/export.ts`. No new parameters (if you think one is needed, report it).
- No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; `npx vitest run packages/synth/test/wavetable* packages/synth/test/wt* packages/plugin-ui test/boundaries.test.ts`; `npm run bundle -w @creation-studio/synth`; regenerate SAG then the surface graph, last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/wt-w5.md`: Done or Blocked per part, the commits, before/after numbers, gate numbers.
