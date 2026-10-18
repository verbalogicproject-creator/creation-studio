# Pre-G06 L3: stems for the FL handoff

2026-10-18 · branch `codex/pre-g06-stems` · worker clone `../cs-stems`

Implementation complete; left uncommitted as requested. No push, spending, browser run, server restart, schema change or change to the engine compiler/output/events/audio player. `ENGINE_VERSION` is untouched.

## Tasks

| Task | Status | Delivered |
|---|---|---|
| 1. Mode selection | Done | Optional `stemMode: tracks | groups | reference` throughout Node export, web request, export sheet, server export schema, CLI and MCP `export_song`. Tracks remains the default. CLI accepts `--stems=tracks`, `--stems=groups`, `--stems=reference`; bare `--stems` still means tracks. Each UI choice has an explanation. |
| 2. Editable tracks | Done | Existing post-insert/post-fader channel and return taps plus master reference. `stems/routing.json` records song/revision, track and bus outputs, all sends including off/pre/post/levels, external node keys, note ducks, bus insert graphs/module ids/params/bypass, faders, pan, mute, master and modulation connections. README distinguishes printed processing from what FL must rebuild and warns against feeding printed returns again. |
| 3. Groups | Done | Only direct master inputs: final group buses with inserts/faders, tracks routed directly to master, final returns as `fx-*.wav`. Nested buses and returns routed onward belong in their downstream stem. All taps share one engine/pass with every source/key live. Files use each strip's own `stripLatencies`. A unity observation tap reads the actual master input before its chain; selected input contributions are summed in double-precision float after destination compensation. Sidecar/result `stemSum` records linear and dBFS residual peaks; warning above −90 dBFS. No master reference is mixed into this stem set. |
| 4. Reference | Done | A single protected master stem, byte-identical to a direct engine render with the same settings. README and sidecar describe the master insert graph/params/fader, actual compiled output-guard configuration, engine version and revision; sidecar marks `reference.approved: true`. This labels the user-selected reference mode; it is not a claim of human listening approval. |
| 5. Double-count warning | Done | Named channel/bus → return-output warnings appear in the result, sidecar and README, explaining the shared signal before/after return processing. Tracks retains editable intermediate stems; groups excludes those intermediate routes. The web client now reads sidecar warnings instead of returning an empty warning list for completed jobs. |
| 6. Guard report | Done | When L2 returns `guard: {peaks, maxDb}`, export preserves it and writes “the guard reduced N peaks, max X dB” to the sidecar/release report, CLI and web result. Integration is tested with an injected guard result; this checkout does not yet contain L2's real guard counters. |

## Gates and measured evidence

| Gate | Result |
|---|---|
| `npm run typecheck` | Pass, exit 0 |
| `npm run build` | Pass, exit 0; existing dynamic-import/chunk-size warnings |
| `npm run -w packages/synth bundle` | Pass, exit 0; generated runtime bundles produce no tracked diff |
| Focused Vitest command below, `--maxWorkers=2` | **97/97**, 8 files |
| `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts --maxWorkers=2` | **7/7**; no generated diff |
| `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts --maxWorkers=2` (last gate) | **12/12**; no generated diff |
| `git diff --check` | Pass |

Focused files: `packages/synth/test/{stem-modes,export,latency}.test.ts`, `packages/cli/test/export-report.test.ts`, `apps/web/src/pages/Synth/{exportsheet,export-flow}.test.tsx`, `apps/web/src/desk/wording.test.ts`, `test/boundaries.test.ts`. No full suite was run.

The test song has a compressed/panned drum group followed by a look-ahead limiter (unequal path latency), a delay whose output feeds a reverb return, a lead with an external keyed compressor listening to the kick, and both enabled pre-fader and disabled post-fader sends. Every emitted group stem has nonzero audio. At 48 kHz, f32, two beats plus 0.5 s tail:

- During-pass master-input residual: **1.3969838619232178e-8**, **−157.0961722172751 dBFS**.
- Independently decoded WAV-stem sum against the unprocessed master: **1.3969838619232178e-8**, **−157.0961722172751 dBFS**.
- Required tolerance: below **−90 dBFS**. Tests assert tolerance, never the measured number.

The latency regression tests also pass. Reference bytes match direct rendering. Guard-report tests cover sidecar/release-report persistence plus CLI/web presentation, without pretending injected numbers are real guard measurements.

## Integration and FL Studio checks still needed

The lane is ready for coordinator review/merge. No worker server was started, so this is **not an announced browser testing window**. After merging L2/L3, rebuild/restart the coordinator server before UI testing. Preserve L2's `ENGINE_VERSION` and guard collection while merging the shared `node/render.ts` return/tap changes. Re-run the focused tests on that merge; the current reference descriptor accurately reports whether the compiled guard exists rather than assuming L2 is present.

In FL Studio, import all groups at one timeline position with unity gain and neutral pan; check dry/FX timing and compressor key behavior, then rebuild the documented master chain and compare against the reference. Check the editable tracks workflow using the manifest, especially pre-fader sends and channel/return outputs routed into returns. Printed inserts, fader moves and keyed compression are already baked into tracks; duplicating those processors/sends on printed audio is not a faithful rebuild. Shared nonlinear returns cannot be separated into independent per-group wet stems. Repeat the import at 44.1 kHz/24 bit and inspect tail length, reference revision and guard report. Browser choice/click/download behavior and real FL listening remain unverified.

The sum check measures engine float audio before WAV quantisation/resampling and before master processing. It does not certify a post-master nonlinear null or a quantised/resampled file sum. The observer locates the master input using the compiler's initial bus-clear layout, validates that layout, and fails explicitly if it changes; no compiler-owned API was changed for this lane.

## Insight

A summable stem set is a cut at the master inputs, not a list of every return bus. A delay routed into reverb is one final FX input; a delay sending to reverb while also feeding the master is two final FX inputs. Keeping this distinction makes nested routing and live sidechain dependencies work in one pass without solo renders or nonlinear return subtraction. Separately, background jobs were hiding all export warnings in the web client; reading their existing sidecar restores both delivery warnings and guard reporting without changing the job schema.

## Proposed commits (not made)

1. `Add FL stem modes, routing manifests and same-pass master-input sum checks`

   Include `packages/synth/src/node/{export,render}.ts`, `packages/synth/test/{stem-modes,export}.test.ts`.

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

2. `Expose stem modes and delivery reports through web, CLI and MCP`

   Include the export schema, web API/sheet/tests, CLI export/report/tests, MCP field/description and this lane report.

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
