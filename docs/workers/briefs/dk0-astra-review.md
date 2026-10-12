# Task: review the "how it works" plan before building starts (DK0)

You are reviewing the build plan for Creation Studio's new desktop frontend: a private web DAW for a psytrance producer who also uses FL Studio. Infer the scope from this brief and do the whole job without asking questions.

**Your sandbox:** read-only. Read files and run search commands freely. Do not build, run servers or edit files.

**Your output:** your final message IS the review, a Markdown document with nothing before or after it.

## Read first

- `CLAUDE.md` and `HANDOFF.md`.
- **The plan under review:** `docs/reviews/how-it-works-2026-10-11.md`.
- Its inputs:
  - `docs/reviews/implementation-plan-2026-10-11.md`;
  - `docs/design/workspace-spec.md`, `docs/design/plugin-spec.md`, `docs/design/coverage.md`;
  - `docs/workers/clones.md`, and `docs/workers/prompting-headless-codex.md` §4.
- The code the plan builds on:
  - the schema and commands: `packages/synth/src/schema/` (`song.ts`, `patch.ts`, `module.ts`, `bay.ts`), `commands.ts`, `validate.ts`;
  - the engine: `packages/synth/src/engine/` (`compile.ts` `chain()`, `core.ts`, `live.ts`, `bay.ts`, `sampler.ts`);
  - the page: `apps/web/src/pages/Synth/` (`parts/`, `fx.ts`, `hqfx.ts`, `tracks.ts`, `layouts.ts`, `fxlayouts.ts`, `mods.ts`, `audio.ts`, `applied.ts`, `store.ts`);
  - the module descriptors: `apps/web/public/wam/*/descriptor.json`.

## What to judge

1. **Completeness.** Does the plan give a home to every module, synth, panel, store and half-finished feature in the code? List anything in `apps/web/src/pages/Synth/` or `public/wam/` that the window registry table, the face plan or `retired.ts` does not cover. Check the other pages too.
2. **The routing graph (§2.2).**
   - Is it sound against the real `compile.ts`, `patch.ts` and `validate.ts`?
   - Check:
     - the migration from ordered nodes to edges, and whether old songs render bit-identically;
     - the implicit `in`/`out` nodes;
     - summing and splitting buffers, feedback through `delaySamples`, and latency alignment at merges;
     - the sidechain as a `role: "key"` port, and the migration from `Channel.sidechainFrom`;
     - `Bus.sends` cycles;
     - multi-out Drum Kit channels with `source`;
     - `mod` edges at block rate;
     - live-path parity in `live.ts`.
   - Name concrete failure cases and the missing rules or commands.
3. **The domain commands.** Are the commands listed enough for every UX gesture in §2.3? Do `remove_track` and `remove_bus` clean every reference (cables, shapes with note clocks, keys, sends, outputs, `duckFrom`, surface controls, macros)? What breaks in `apply_sound`, which overwrites `inserts`, once inserts are graphs with keys?
4. **ParamBridge and faces.** Can AutoFace really be built from `layouts.ts`, `fxlayouts.ts` and `MOD_ITEMS` for every descriptor? Name the descriptors whose layouts are missing or too thin. Is the bridge contract enough for:
   - instruments (per-pad Drum Kit parameters, Sample Synth's sample);
   - modulators;
   - the set-versus-applied readout?
5. **The order of work and the lanes (§4).** Look for:
   - hidden dependencies between lanes;
   - files two lanes would both touch;
   - things in DK2 that need something from DK3;
   - whether DK1 is too big for one coordinator step (if so, propose a split);
   - whether the lanes fit Sol at `high` effort in a sandbox with no network or browser.
6. **Risks the plan misses:** CPU, latency, migration, the 15 GB machine running three clones, test time, and the old phone page living beside the desk.
7. **Contradictions** that remain between the plan and the other docs.

## Report format

- Sections 1–7 as above.
- Each finding gives:
  - a severity: blocker, major or minor;
  - evidence as `path:line`;
  - a concrete fix (what to add or change in the plan).
- Then a final ranked list of the top 10 changes to make before DK1 starts.
- Mark anything you could not verify.
