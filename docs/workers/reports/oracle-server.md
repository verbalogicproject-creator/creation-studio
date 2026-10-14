# Oracle C2, lane F: server pipeline (2026-10-14)

Implementation is uncommitted on `codex/oracle-server` in `cs-oracle-server`. No push, GPU, browser, network, spend, user-library access or server start. Schema, commands, validation, engine, Python and web source files were not changed. Package export entries expose the new helpers without crossing package boundaries; no dependency was added.

## Parts

| Part | State | Result |
|---|---|---|
| 1. Routes | **Done for ACE turbo, MiniMax and own; Blocked for ACE base** | Mounted `POST /api/oracle/:song/cells` and read-only `GET /api/oracle/jobs/:id`. Lyria returns 422 naming `/api/estimate` → confirmed `/api/generate` → `generateSmart`. The whole batch validates before work. Server writes assets and pipeline job records, never songs. |
| 2. Pure prompt | **Done** | `packages/prompt/src/oracle.ts`, available as `@creation-studio/prompt/oracle`: row role/brief, current song BPM/key, all three knobs, N+1 bars and strict no-vocals rules on instrument rows. Only the free brief is shortened for the broker's 512-character caption limit. Voice-only wording is also available. |
| 3. Gate | **Done** | `packages/analysis/src/gate.ts`, also available as the browser-safe `@creation-studio/analysis/gate`; production measurement uses existing `analyseTempo`/`analyseKey` on decoded mono PCM at its actual sample rate. Tests inject measurements. Speech skips measurement; drums/fx ignore key. One rejected ACE retry with a different seed, then failure. No MiniMax/own retry and no Lyria call. |
| 4. Conform/staleness | **Done** | `packages/synth/src/node/conform.ts`, exported through `@creation-studio/synth/node`: Signalsmith for corrections, matching AudioPlayer latency warm-up, explicit failure if unavailable. Tape-rate assets record `gate.conformedAt`; pure `oracleConformStale` compares song tempo/key. Page stale-state handling belongs to G2 and was not changed here. |
| 5. Loops | **Done** | Request N+1 bars using the song's first meter; bake then crop exactly N bars. Crossfade 20 ms of continuation after bar N into the crop's head, preserving loop length. Return `srcIn`, `srcOut`, `lengthBeats`. Insufficient continuation fails explicitly instead of padding an allegedly seamless loop. |
| 6. Stems | **Done** | Submit four-stem Demucs immediately after admission, using raw audio. Bake full and all four stems against the same gate and seam; require matching durations. Pre-sum bass + other + vocals into float-WAV `nodrums`. Return all five schema stem references. |
| 7. Provenance | **Done, with evidence limits below** | Raw, conform, stem and summed assets carry engine/version/weights/licence/terms date/seed/recipe; MiniMax release checks survive on every child. `parentIds` preserve library licence inheritance and sidecars. Raw generations and Demucs outputs have $0 ledger rows; Demucs GPU seconds are divided across its four outputs once. |

## Coordinator blocker

`packages/gpu/src/protocol.ts:modelFor` fixes `text2music`, `cover` and `repaint` to `ace-turbo`; the public `GpuBroker.submit` options have priority/tag but no model selection. `ace-base` is selected only by `continue`. `packages/gpu/python/ace_server.py` does initialize base when the broker selects it, but the route cannot request base text/cover honestly through the current interface. Those recipes return 422 rather than quietly using turbo. `continue` stays reserved for C3: the helper passes it to ACE's `complete` task, and its continuation slicing contract was not found. No forbidden file was changed to work around this.

**Targeted question:** Will the coordinator add an explicit ACE model option to `GpuBroker.submit` for text2music/cover so this lane can enable `ace-base`?

No schema change is needed for the implemented pipeline. A GPU smoke run and any Python changes remain coordinator work.

## Web lane contract

Submit an existing saved song/grid. The server resolves the row role and uses the song's tempo/key snapshot; it does not accept caller-supplied song JSON. Unsaved grid/row edits must reach the normal song persistence path before a request.

```json
POST /api/oracle/<song-id>/cells
{
  "oracle": "oracle-channel-id",
  "priority": "interactive",
  "cells": [{
    "id": "cell-id",
    "row": "existing-row-id",
    "col": 0,
    "oneShot": false,
    "recipe": {
      "engine": "ace-turbo",
      "task": "text2music",
      "prompt": "Acid melody",
      "bars": 8,
      "knobs": { "energy": 0.8, "darkness": 0.6, "density": 0.4 },
      "seed": 7
    }
  }]
}
```

202 response: `{"jobs":[{"id":"oracle-<uuid>","cell":"cell-id"}]}`. One pipeline ID covers generation, optional retry, stems, conform and ingestion. Its underlying broker IDs appear in `gpuJobs`; these are different IDs. Poll `GET /api/oracle/jobs/<pipeline-id>`.

The answer includes `id`, `song`, `oracle`, `cell`, `status`, `stage`, `attempt` (0, or 1 after a reject retry), `gpuJobs`, creation/update timestamps and optional `reason`/`error`/`result`. Status is queued/waiting/loading/running/done/failed/cancelled. Stage names are queued/generating/gate/stems/conform/ready/rejected/failed. A terminal successful `result` is an `OracleCell` with ready status, recipe snapshot, full asset, raw asset, all five stems, gate, source window, beat length, one-shot flag and a root for pitched material. Its `job` is the Oracle pipeline ID. Failed cells have no playable `asset`; a saved raw reference and gate may be present.

Quiet add/update `result` into `oracle/<oracle-id>/cells`. The page owns all command envelopes and undo behavior. Before lighting a ready cell, compare `result.gate.conformedAt` with the current song using `oracleConformStale(result.gate, {bpm, key})`; a tempo/key edit during work leaves the returned bake stamped with the earlier snapshot. Job polling never starts/resumes generation, ingests audio, writes status files or edits the song. Terminal records survive a restart; interrupted records receive a read-only failed answer with an explicit resubmit message.

Accepted combinations: `ace-turbo` text2music/cover; `minimax` text2music (atmosphere) or quote; `own` import. Cover/import require a library WAV source reference. Convert other formats explicitly with existing `POST /api/samples/:id/wav` first. A quote needs nonempty text on a vox row; it skips the gate, plays the conformed vocal stem once and has no root. C2's quote preparation uses four-stem Demucs to preserve the complete cell shape; a C3 two-stem optimization is not implemented.

Priority defaults to interactive; refill/prefetch are accepted. Bars default to 8 and permit 1/2/4/8/16. Seed defaults to a random nonnegative 31-bit integer. Columns are 0–15 as the schema permits. Up to 128 requests per batch and 128 total grid cells; ids/places must be distinct. Replacements must preserve their existing id/row/column mapping. Missing song/grid/source returns 404; non-WAV source returns 415; malformed, unsupported, stale BPM/key, invalid row/place, overflow and Lyria recipes return 422. The broker-compatible target range is 30–300 BPM and at most 600 seconds including the extra bar.

## Policy and unverified limits

- Tempo correction accepts a relative difference of at most 10% after choosing measured BPM, half or double nearest the target. Unknown/invalid tempo rejects non-speech. Normalized BPM is stored separately in `sourceBpm`; measured BPM is preserved. Exact unchanged tempo/key yields ok; tempo correction/half-double yields stretched; nonzero accepted pitch correction yields transposed even when tempo also changes. Pitched material with a target key requires the same mode and at most ±2 semitones. Unknown key or mode mismatch rejects. Drums and fx are treated as unpitched.
- Conform uses the song's first tempo/meter, a fixed target for this bake. Tempo ramps inside a cell are not conformed. MIDI root uses octave 4 (`60 + pitchClass`), representing the conformed key tonic; measured register was not found in the key DSP contract.
- A source import needs enough continuation for a loop seam; `oneShot: true` retains its full duration. At the longest cell length, a measured slow tempo can require more source audio than the requested extra bar supplies after correction; that job fails explicitly. Only gate rejection triggers the automatic ACE retry.
- Engine version comes from completion metadata or is recorded as `not reported`. Weight names come from the checked-in helper/model setup; a checksum or loaded-weight attestation was not found. `termsCheckedOn` uses the repository's 2026-10-13 local-model trial/policy date, not a fresh online terms audit. Own input inherits its recorded licence and reports terms date `not found`; existing source provenance is retained when present. This is not release qualification.
- Real GPU adherence, Demucs/ACE duration accuracy, throughput, memory, perceptual seam/conform quality and live playback were not tested. MiniMax may lack measurable rhythm/key and therefore fail a loop gate; speech intentionally bypasses it. **Not announced safe for hand testing:** no worker server was started and no listening artifact was delivered. The coordinator must merge, start its server and run the GPU/browser/listening gates.

## Validation

| Gate | Final result |
|---|---|
| `npm run typecheck` | **Pass**, exit 0. |
| `npm run build` | **Pass**, exit 0; Vite built 692 modules. Existing large-chunk and ineffective dynamic-import warnings remain. |
| `npm test -- apps/server/test packages/analysis/test/gate.test.ts packages/prompt/test/oracle.test.ts packages/synth/test/conform.test.ts test/boundaries.test.ts` | **Pass: 32 files, 261 tests**, 44.67 s. This includes 37 new lane tests and the boundaries gate; no measured DSP values are pinned. |
| `git diff --check` | **Pass**. |
| Sellable licence audit | **Pass via direct Node invocation**, exit 0: 41 modules, 160 production dependencies, no GPL/AGPL failures. The `npm run studio -- licence-audit --profile sellable` launcher was denied (`listen EPERM` opening `/tmp/tsx-1000/15.pipe`). One alternative, `node --import tsx --input-type=module` calling the same `runAudit`/`formatReport` exports, passed without a socket, server or library access. |

An earlier combined run had one incorrect test expectation: after a build the app's SPA fallback serves HTML for an unknown GET instead of 404. The regression now checks that neither fallback shape starts work and separately verifies successful mounted same-origin POST/GET processing. The final combined run above passes. Probing and fingerprinting are mocked only in lane pipeline tests; SQL, library provenance, fake.ts WAV decoding, conform and Signalsmith run. The full repository suite is intentionally not run.

## Proposed commits (not made)

1. `Oracle C2: add pure recipe prompts and deterministic tempo/key gate — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `Oracle C2: bake Signalsmith conform, exact loop seams and stem sums — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `Oracle C2: queue free server cell pipelines with provenance and Origin tests — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
4. `Oracle C2: document lane F route contract, validation and ACE base blocker — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
