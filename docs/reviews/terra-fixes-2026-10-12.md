# Terra review implementation — 2026-10-12

Worker checkout: `../cs-tfix`, branch `codex/tfix`. No coordinator-owned source files changed. No browser/server was started, no generation/model request was run, and nothing was pushed.

| Fix | Status | Result and source |
|---|---|---|
| 1. Agent mounts | Done | Explicit safe set and purposeful refusal table: `apps/web/src/desk/sag/windows.ts:6`. Guard before mount and before window commands: `apps/web/src/desk/sag/live.ts:102`, `:107`, `:123`. The exhaustive built-window policy test: `apps/web/src/desk/sag/windows.test.ts:5`. Designer refusal also tested through its command in `apps/web/src/desk/sag/live.test.ts:80`. |
| 2. Word ambiguity | Done | Named-track mixer precedence: `apps/web/src/desk/sag/find.ts:31`; explicit tied top candidates: `:50`. Word actions refuse before opening or editing: `apps/web/src/desk/sag/live.ts:158`. Bridge accepts exactly one of id/words: `apps/server/src/bridge-verbs.ts:53`; MCP forwards it and flags refusal: `packages/mcp/src/desk-tools.ts:18`. Exact Bass level fixture, two additional ties, duplicate-name mixer tie and module-specific level covered in `apps/web/src/desk/sag/surface.test.ts:74`. |
| 3. Strict runtime shapes | Done | Node/edge shape guards before field use: `packages/glassbox/src/graph.ts:9`, `:25`, `:32`. Parsed malformed strings/tags/extras/admissions/numbers and nonplain objects tested in `packages/glassbox/test/graph.test.ts:77`. Contract added to `packages/glassbox/INVARIANTS.md:9`. |
| 4. Lazy LABS evidence | Done | Section/title metadata only: `packages/synth/src/node/surface/extract.ts:35`. Fresh range reads and hash verification: `packages/synth/src/node/surface/evidence.ts:8`. Findings verify their enclosing section/file and exact quote range: `packages/synth/src/node/surface/findings.ts:56`. Packing rejects stale evidence before creating optional units: `packages/synth/src/node/surface/pack.ts:91`. LABS excerpts use the same verifier at `:92`. Artifact regenerated once with `UPDATE_SURFACE_GRAPH=1`. |
| 5. Director cap/timers | Done | Positive safe integer cap: `packages/director/src/index.ts:57`. Retained and open check before scheduling: `:80`. Includes a synchronous subscriber that removes the journey: `packages/director/test/director.test.ts:54`. |

The findings admission fixture was already corrected in the starting checkout (`packages/synth/test/findings.test.ts:19`); it retains the full admission enum and its intended admission policy assertions.

## Mount audit

“Network on mount?” below distinguishes local fetches from remote calls. The agent bridge's existing contract permits local studio/static reads and loopback helper health checks; it prohibits leaving the device. Allowed windows do not invoke remote discovery, generation, token counting or Freesound search on mount. Audit includes registry bodies and mounted descendants, with the requested `realApi`, `/api/models`, `/api/labs`, `generate`, `freesound`, `count` search and follow-up of mount effects. Generation/proposal/export actions remain behind their existing user/agent action checks; this table describes mounting only.

| Window | Network on mount? | Agent-openable? | Mount evidence |
|---|---|---|---|
| journeys | No | Yes | `apps/web/src/desk/windows/journeys.tsx:29` (local clock/store) |
| copilot | Local only: studio health, loopback helper | Yes | `apps/web/src/desk/copilot/localModel.ts:26`; loopback and redirect enforcement `packages/core/src/local.ts:10`, `:32` |
| playlist | Local only: audio-block peaks when present | Yes | `apps/web/src/pages/Synth/parts/PlaylistView.tsx:47` |
| roll | No | Yes | `apps/web/src/desk/windows/editors.tsx:43`, `apps/web/src/pages/Synth/parts/RollView.tsx:178` |
| steps | No | Yes | `apps/web/src/desk/windows/editors.tsx:49`, `apps/web/src/pages/Synth/parts/DrumRoll.tsx:181` |
| rack | Local only: shipped module descriptors | Yes | `apps/web/src/pages/Synth/parts/RackView.tsx:144` |
| mixer | No | Yes | `apps/web/src/desk/windows/mixer.tsx:31` |
| routing | No | Yes | `apps/web/src/desk/routing/RoutingContent.tsx:44` |
| plugin | Local only: module presets/Sounds for bound node | Yes | `apps/web/src/desk/plugin/PluginFrame.tsx:93`, `apps/web/src/desk/plugin/presets.ts:23`; server `apps/server/src/module-presets.ts:22` |
| instrument | Local only: same PluginFrame preset/Sound reads | Yes | `apps/web/src/desk/plugin/PluginFrame.tsx:93` |
| modulators | Local only: descriptor for selected modulator | Yes | `apps/web/src/pages/Synth/parts/ModulatorPanel.tsx:119` |
| macros | No | Yes | `apps/web/src/desk/windows/panels.tsx:69` |
| shape | No | Yes | `apps/web/src/desk/windows/panels.tsx:75` |
| cables | No | Yes | `apps/web/src/desk/windows/panels.tsx:84` |
| sounds | Local only: factory/user Sounds | Yes | `apps/web/src/desk/windows/tools.tsx:27` |
| samples | Local only: kits, kit media, wavetable lists/frames, library | Yes | `apps/web/src/pages/Synth/parts/SamplePicker.tsx:298`, `:303`; `apps/web/src/desk/tools/Wavetables.tsx:81`. Freesound tab disabled at `SamplePicker.tsx:173` |
| magic | No | Yes | `apps/web/src/pages/Synth/parts/MagicSheet.tsx:124` |
| forge | Local only: existing asset list | Yes | `apps/web/src/pages/Synth/parts/ForgeView.tsx:291` |
| designer | **Remote: Google model discovery**; debounced local price estimate | **No** | `apps/web/src/pages/Synth/parts/PromptDesigner.tsx:146`; `apps/server/src/app.ts:58`; `packages/core/src/discover.ts:14` |
| export | No | Yes | `apps/web/src/desk/windows/tools.tsx:49` (render begins on action) |
| midi | No (device API only) | Yes | `apps/web/src/desk/performance/MidiSection.tsx:1` |
| history | Local static chunk may load for 3D surface; no remote API | Yes | `apps/web/src/desk/history/HistoryBody.tsx:2`, `:32` |
| project | Local only: saved-song versions by default | Yes | `apps/web/src/desk/windows/ProjectWindow.tsx:60` |
| dev | No | Yes | `apps/web/src/pages/Synth/parts/DevPanel.tsx:91` |

Sing is hidden, not a built window, and is refused as unaudited. A new built window fails the policy test until explicitly allowed or assigned a reason. The remote window's `w:designer`, targeted variant and `c:window.designer` are rejected before mounting/dispatch. Mount audit is source-based; no browser or real remote services were exercised.

## Validation

All required gates pass on the final sources:

- `npm run typecheck` — pass.
- `npx tsc -p apps/web --noEmit` — pass.
- `npx vitest run packages/glassbox packages/director packages/synth/test/surface-*.test.ts packages/synth/test/findings.test.ts packages/synth/test/copilot*.test.ts apps/web/src/desk/sag apps/server/test/bridge.test.ts packages/mcp/test packages/cli/test` — **33 files, 175 tests passed**.
- `node --import tsx packages/cli/src/index.ts surface check` — current artifact, integrity passed. Orphan warnings remain allowed by the existing graph contract, including the new LABS §80 node.
- `git diff --check` — pass. Protected coordinator files are absent from the changed-file list.

The first focused regression exposed an incorrect new test assumption that MCP's advertised field schema enforces a cross-field refinement; that assertion now checks the strict bridge schema used by the handler. The full specified regression passed after correction. No full repository suite was run. All worker test/typecheck processes completed; nothing was left running.

Artifact: starting checkout 1,655,772 bytes, regenerated 1,512,423 bytes. LABS prose in node extras: 147,725 bytes → **0**. Eighty section nodes retain hashes/ranges/title metadata, including the appended hardening finding in LABS §80. Existing finding quote ranges did not move.

## Commits and delivery gaps

Commits: **none**. The sandbox mounts `.git` read-only. The first completed-step `git add`/`git commit` attempt failed with `Unable to create .../.git/index.lock: Read-only file system`; work continued in the authorized checkout. No permission escalation or alternate Git directory was attempted. Coordinator must stage/review and commit the changes.

Use this requested trailer on the coordinator's delivery commit:

```
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

No `-o` pathname was supplied in the task message, so delivery gaps are recorded only in this report file. Browser/hand verification remains unverified as required by the worker scope. The coordinator can build and start their server before announcing safe hand testing; this worker has no running server or browser.
