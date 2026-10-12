# DK1b review, with improvements for DK1c (2026-10-11)

*A concise stage review by the coordinator.*

**What DK1b built:**
- `engine/graph.ts`: the graph planner (buffers per port, latency alignment, feedback rules).
- `engine/deps.ts`: the song-wide routing dependency graph.
- `engine/ringdelay.ts`: the exact feedback ring with a gain guard.
- `moduleInfoOf`: one module-facts builder that both loaders use, and that carries the spec.
- The live-monitoring spike: LABS §66, and three WAVs in `~/Downloads/`.
- The runtime bundle freshness test.

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major, fixed | The committed browser engine bundles were stale against the source (Astra K5 confirmed), so tests and the browser ran different engines | Rebuilt; `runtime-fresh.test.ts` now fails on drift |
| 2 | Major, decision pending | Options B and C both clip (+1.8 dBFS) because the line is summed after the master limiter. Only A, the shared graph, holds the ceiling. Option A's CPU on the PC is small: 4.5 % mean, 8.8 % p99 of a block | The user listens to the three WAVs and picks; the recommendation is A. DK2 C then measures the Worker at a short render-ahead in Chrome |
| 3 | Major | The planner covers audio only. Instrument roots (notes in, no audio in) and node keys from other owners (a key fed by another channel's tap) are not planned yet | DK1c: v2 adds `root` and the key source as planner inputs. A key from another owner becomes a planned input whose buffer comes from that owner's tap |
| 4 | Minor | `deps.ts` takes bus sends, node keys and pad sources only as `extra` edges, because the v1 schema lacks them | DK1c: the v2 schema produces those edges itself; `validate.ts` uses `songRouteOrder` |
| 5 | Minor | Bypass is planned as passthrough with latency kept, but `core.ts` has no unit for a bypassed node yet (today bypass removes the node and rebuilds) | DK2 C: a bypass unit that delays by the node's latency; it toggles without a rebuild |
| 6 | Minor | `spike-live.ts` runs on a copy of one real song only | Rerun it on the §1 song when DK3 can build it; add it to the whole-song benchmark |

## Improvements carried into DK1c

1. The v2 patch schema: explicit `root`, edges with `gain`, node `key` sources. The migration emits `chainEdges` with the deterministic ids.
2. `validate.ts` (v2) calls `planGraph` per patch and `songRouteOrder` per song; their problems become validation errors.
3. The reference walker learns the v2 fields (keys, bus sends, pad sources) in the same change, and the walker test grows with them.
4. Domain commands are written against the planner, so each has a test that the resulting plan has no problems.

## Gates

- 144 test files and 2,556 tests passed (25 skipped).
- Typecheck, build and the sellable audit passed.
