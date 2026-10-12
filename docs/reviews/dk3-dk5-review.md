# DK3, DK4 and DK5 review, with improvements for the engine tracks (2026-10-12)

*A concise stage review by the coordinator. DK3 to DK5 ran as overlapping waves over two days, so one review covers them.*

## What was built

| Stage | Built | By |
|---|---|---|
| **DK3: faces** | **The studio bridge** (`pluginbridge.ts`, which passes `bridgeContract`): gestures as one undo, audition, a read-only pattern context with note actions, the Drum Kit's pad actions, presets and Sounds. **The PF3 kit, the state matrix and AutoFace.** Pro EQ and Pro Filter as hand-made faces. The full Mixer. The editor windows. The CLI and MCP catching up (lane M). The listening report (AL0). Factory presets for every module, plus user presets (lane P) | Sol `high`/`medium`, Sonnet, the coordinator |
| **IF: instrument faces** | The coordinator's designs (Psy Bass, Acid, FM, approved by the user). Six faces built in parallel: Psy Bass, Acid, FM, Lite Synth, Kick, Drum Kit. The kit gained `EnvelopeGraph`, `StepLane`, `KeyStrip`, `RatioDrum` and `WaveGlyph` | Sonnet, Terra `xhigh`, Sol `high`, the coordinator |
| **DK4: routing and windows** | The Routing view (port drags, wire inserts, branches, keys). The panel windows (Modulators, Macros, Shape, Cables). The tool windows (Sounds, Samples and kits, Magic, Export, the Dev lamps). Forge and the Lyria designer. **The cable layer across the desk, and the parameter menu on every control** (Modulate with, Connect to macro, Automate, Remove cables) | Sol `high`/`medium`, Terra `xhigh`, the coordinator |
| **DK5: finish** | The token pass. Detach (a window in its own browser window). History (the spectrum over time in 3D). **The desk is the desktop's Synth tab.** The state-matrix not-yet list is empty, and dead code removed | Sol `medium`, Sonnet, the coordinator |
| **Alongside** | The psychedelic Sound pack (36 Sounds; 87 factory Sounds in all). Sounds carry modulators. AL1 (the musical listener). L1 and L2 (the local model and the Copilot). WT0 (the wavetable spike). FX0 (the effects library and four effects) | Sonnet, Sol, Terra |

## The honest count

| Gate | Now |
|---|---|
| Desk windows | **22 of 22 built**, 0 placeholders (`~/pw/desk-reach.mjs` at 1920 and 2560) |
| State matrix | Empty: every face passes |
| Presets | Only the four FX0 effects are below 4 (their lane is running) |
| Unplaced face parameters | 0 (the layout tests enforce it) |
| Full suite on the merge | **Not yet run since these merges**. Focused runs are green: desk, Synth page and plugin-ui pass 1,904 tests. The full run waits for a quiet machine (below) |

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major | **The PC froze** while a local model loaded beside a worker. llama.cpp silently loaded it on the CPU, because the CUDA library path was missing, and the PC has no swap. One worker's run and `/tmp` were lost | Fixed: models load with CUDA (`common.sh`), only with no workers running (memory `local-models-ram`, LABS §71). **For the user:** a zram/swap setup in `../setup-sudo.sh` would turn the next mistake into a slowdown instead of a freeze |
| 2 | Major | Leftover test processes from finished lanes (4 to 9 hours old) and about 480 test data folders in RAM-backed `/tmp` (3.8 GB) were eating the machine | Cleaned. **Improvement:** after merging a lane, kill its clone's processes and remove its `/tmp` leftovers (CLAUDE.md already says the first; add the second to `clones.md`) |
| 3 | Major | Grok's DK4 review found 4 real Major bugs (gesture nesting, open gestures on dispose, Drum Kit media identity, minimised frames) that worker tests had missed | All fixed. **Grok reviews after each merge wave are now a rule** (CLAUDE.md) |
| 4 | Minor | Workers keep reintroducing the family's banned separators (middle dots, " — " in UI text) and hard-coded colours (History, Copilot, the cable menu) | Fixed at merge each time. **Improvement:** a gate test that scans `apps/web/src/desk/**` and `packages/plugin-ui/src/**` string literals for `·` and for `#rrggbb` in inline styles |
| 5 | Minor | Two worker bugs reached the merge and only Chrome caught them: Ridges was unreadable (the newest ridge drawn on top and 12 spacings tall), and after the parameter menu closed, Ctrl+Z did nothing (focus was lost) | Fixed. **Improvement:** every window lane's brief lists its Chrome checks, and the coordinator runs them before merging (done this time; keep it) |
| 6 | Minor | The Copilot sent a model's own refusal ("Which bass?") back for repair instead of asking the user | Fixed (a refusal returns its question). A semantic check for sidechain direction is noted in LABS §71 |
| 7 | Info | Workers built faces fast once the bridge, kit interfaces and designs were frozen first (IF: six faces in about half a day) | Keep the order: contracts and designs first, then parallel lanes |

## Still open, carried forward

- **The user's look:** Pro EQ and Pro Filter faces; History's Surface (its light and grey were set blind); the cable layer in real use.
- **The ear gate:** the §1 track rendered to `~/Downloads/`.
- **The full suite under `flock`,** once the current wave is merged, so it runs on a quiet machine.
- **Docs:** HANDOFF, README (Copilot, listen diff and region), `architecture.mmd` (the Copilot, the local model, plugin-ui instruments, History), and how-it-works §4 (DK3–DK5 marked done).

## Improvements for the engine tracks (WT, FX, RV)

1. **The faces wait for the coordinator's designs and the user's look** (WT3, FX3, RV4), as IF did. Engines first.
2. **Every DSP lane ships soloed auditions with a measured table** (memory `audition-renders`), and its CPU in phone units.
3. **One heavy thing at a time:** local models, full suites and audio renders don't run beside three Codex workers.
4. **Merge in the order the plan sets.** Registration files (`addtrack.ts`, `layouts/instruments.ts`, `manifest.ts`, `gates.ts`) will conflict between WT1 and FX1; the coordinator resolves them on merge.
