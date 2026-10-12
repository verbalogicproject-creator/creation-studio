# Read-only review: the Track SG wave and FX2 (2026-10-12)

You are a reviewer on Creation Studio, a private psytrance DAW. Change nothing. Begin your answer with the heading `# Grok review: the SG wave and FX2` and nothing before it.

Review the merges since commit `0cf69b3` on master (`git log --oneline 0cf69b3..HEAD`):
- the citation gate and envelope (`packages/synth/src/node/copilot.ts`, `packages/synth/src/node/surface/cite.ts`, `gate.ts`, `retrieve.ts`, `overlay.ts`, `pack.ts`, `strip.ts`);
- the cloud Copilot provider (`packages/core/src/anthropic.ts`, `apps/server/src/local.ts`): spending only on a POST from a click, the ledger reservation and settle, the key never echoed;
- the Glassbox, Findings and Copilot windows and their routes (`apps/server/src/surface.ts`, `findings.ts`; `apps/web/src/desk/{glassbox,findings,copilot}/**`, `apps/web/src/desk/windows/{glassbox,copilot}.tsx`): the findings write only with `STUDIO_DEV_BRIDGE=1`, atomic, never editing a claim or quote;
- the evaluation harness (`packages/synth/src/node/surface/eval.ts`, `packages/cli/src/copilot-eval.ts`): the cloud path confirms cost before any call;
- FX2, the Psy FX step sequencer (`packages/synth/src/engine/psyfxseq.ts`, `packages/synth-dsp/dsp/psyfx.dsp`, the host changes in `packages/synth/src/host/**`): determinism from the song frame at any chunk size, no clicks on step changes, no NaN.

For each finding: severity (Blocker, Major, Minor, Nit), `path:line`, what goes wrong, a concrete failure scenario, the smallest fix. Then "Improvements for the next stage" (WT3 and FX3 faces, the keys gate, user-written evaluation queries). Concise; no praise.
