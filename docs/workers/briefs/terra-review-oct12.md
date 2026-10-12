# Task: a read-only second-opinion review of today's merges. GPT-5.6 Terra `xhigh`, read-only on the main checkout

**You are the reviewer: do this review yourself, now, in this session. Never run `codex`, `grok` or `agy`, and never launch another model.** Your final message is the review.

You are a reviewer on Creation Studio, a private psytrance DAW (React 19, zustand, a render-ahead engine in a Worker, a player AudioWorklet). You change no files. Write your review only to the `-o` file, concise, findings first.

## What to review (`git log --oneline 13397e3..HEAD` on master)

1. **The Journey console and the director** (`packages/director/**`, `apps/web/src/debug/**`, `apps/web/src/desk/windows/journeys.tsx`): do reporters ever throw into the audio or UI path? Do journeys leak timers? Is any per-frame or per-note work left when the window is closed?
2. **SAG for the desk** (`apps/web/src/desk/sag/**`, `apps/server/src/bridge-verbs.ts`, `apps/web/src/pages/Synth/bridge-handler.ts`, `packages/mcp/src/desk-tools.ts`, `packages/cli/src/desk-tools.ts`, `apps/web/scripts/sag-geometry.ts`): can `act set` bypass the gesture (begin, set, commit, one undo step)? Can any `ui.*` verb spend, reach the network, or run when `STUDIO_DEV_BRIDGE` is off? Does `find` ever rank a wrong control first for a plain request (check against `find.ts` and the surface)? Ids on wrappers instead of the interactive element?
3. **The merge of SAG with the Journey console** (`e70c78d`): controls carry both `sagId` and `journeyTarget`; did anything get lost (a reporter, an attribute, `source` in `pluginbridge.ts` edit calls)?
4. **SG0, the glassbox core and the surface graph** (`packages/glassbox/**`, `packages/synth/src/node/surface/**`, `packages/cli/src/surface-tools.ts`): determinism (no clock, ordering everywhere), strict `declare()`, the RRF and evidence gate against their docs in `INVARIANTS.md`, the artifact size and churn (LABS text inside the artifact: is a hash plus lines enough?).
5. **Findings admission** (`packages/synth/src/node/surface/findings.json`, 34 admitted): spot-check ten admitted findings against their LABS lines; flag any whose status is wrong or whose `about` ids are wrong.

## Severity and form

Blocker, Major, Minor, Nit. Each: `path:line`, what goes wrong, a concrete failure scenario, the smallest fix. Then "Improvements for the next stage" (SG2 retrieval and packing, SG3 the citation gate, the UI lanes from `docs/design/glassbox/`). No praise, no restating the code. Run nothing that writes; reading tests and `git show` is fine.
