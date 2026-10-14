# Coordinator follow-up (2026-10-13): the canvas CPU fast path, approved by the user

Your hybrid is merged (master has it; this clone was reset to master at 6192fad). You reported about **8.8 % more effect CPU** than plain inserts, from the always-present controls (the canvas Blend, per-node mix wrappers, solo strips). The user approved your proposal: **you may edit `packages/synth/src/engine/core.ts`** for a neutral routing fast path.

**Goals:**
- **A wrapper at its neutral value costs (nearly) nothing:**
  - a mix of exactly 1 is a buffer copy or alias, not a Faust blend;
  - a solo strip at mute 1 with nothing soloed is skipped;
  - out_gain 0 dB is skipped.
- **Values still never rebuild** the program; the fast path switches at block edges.
- **No clicks:** moving a mix away from 1 must start the real blend click-free. Use the blend's own smoothing from the neutral state, so the first moved block equals what the wrapper would have produced.
- **Bit-exact:** the neutral fast path output equals the current output (test it).
- **Measured:** the same short CPU comparison as before (canvas vs plain inserts, same session). Report the new overhead; the target is under 2 %.

**Files:** `engine/core.ts` (the fast path only), plus `packages/synth/src/canvas/**`, `engine/compile.ts` (the canvas sections) and tests. Update your report's Hybrid section with a "CPU fast path" part and the numbers. Gates as before: typecheck, focused tests, `npm run bundle -w @creation-studio/synth`, `npm run build`.
