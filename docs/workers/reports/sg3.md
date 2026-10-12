SG3 implementation report — codex/sg3

Workspace: `/home/eyaln/Desktop/codex/my_project/cs-sg3`. No push.

- **1. Derived cites: Done.** [packages/synth/src/node/surface/cite.ts:13](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/src/node/surface/cite.ts:13) — Each command gets sorted, deduplicated ids for operations, modules, parameters, ports and song ownership. Sequential snapshots cover new buses/nodes and removed nodes; cable endpoints resolve through song identity.
- **2. Citation gate after validation: Done.** [packages/synth/src/node/copilot.ts:283](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/src/node/copilot.ts:283) — Uses admitted graph/overlay ids and the packing receipt. Only song tracks/nodes get the packing exception. Unknown identities get one repair with plain-word names, then a withheld preview; known unpacked contracts withhold immediately. A malformed repair retains the original rejected preview.
- **3. Noop envelope: Done.** [packages/synth/src/node/copilot.ts:31](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/src/node/copilot.ts:31) — The unchanged top-level anyOf grammar gains noop {code,reason}; all four fixed codes map to {problem,kind:"noop",code}. System rules explain those outcomes.
- **4. Finding-backed refusals: Done.** [packages/synth/src/node/copilot.ts:120](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/src/node/copilot.ts:120) — Maps all 11 admitted CONVENTION findings sourced from the host rules. Host rule errors carry findings; backwards sidechain results include finding::sidechain-backwards-passes-validator (LABS §71) and the direction convention.
- **5. Success citations: Done.** [packages/synth/src/node/copilot.ts:311](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/src/node/copilot.ts:311) — Every successful preview has required receipt and cites keyed by command index. A sidechain command cites port::comp/key and op::set_key. Model-authored cites are rejected by the strict envelope.
- **6. studio surface relocate: Done.** [packages/cli/src/surface-tools.ts:9](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/cli/src/surface-tools.ts:9) — Exact quotes already on their lines stay unchanged. Otherwise only a unique occurrence relocates the inclusive range. Missing/unreadable/ambiguous evidence is reported and left unchanged; CLI exits nonzero for problems. Fixture tests cover single/multiline, current, zero-match and repeated quotes.
- **7. Tests: Done.** [packages/synth/test/copilot-grounding.test.ts:24](/home/eyaln/Desktop/codex/my_project/cs-sg3/packages/synth/test/copilot-grounding.test.ts:24) — Injected chat tests cover invented parameters/modules/buses, unpacked installed facts, structural exceptions, noop codes, finding refusals and malformed repairs. Determinism/order/cable tests are in packages/synth/test/surface-cite.test.ts:22; grammar tests are in packages/synth/test/copilot.test.ts:110; relocation fixture is packages/cli/test/surface-tools.test.ts:9.

Validation: `npm run typecheck` passed. The exact requested Vitest gate passed: **24 files, 148 tests** (no skips). This includes `copilot.test.ts`, `copilot-grounding.test.ts`, server `local.test.ts` and `copilot-context.test.ts`, CLI tests, glassbox, surface/findings and Anthropic provider tests. `node --import tsx packages/cli/src/index.ts surface check` exited 0: current artifact and zero integrity errors; orphan warnings remain, including the new LABS §80 section. `git diff --check` passed. The new citation test uses a package-local Song fixture, with no web import; its final focused rerun passed both tests, and typecheck was rerun successfully.

Relocated the 11 Copilot evidence ranges after moving source lines. Subsequent relocation runs reported 0 moves/problems. Ran `UPDATE_SURFACE_GRAPH=1` on the graph test once (12 tests passed); refreshed the canonical artifact after final wording/range-finding adjustments. Final gate rebuilds and surface check prove the artifact bytes on disk match the current sources. Development-only artifact swaps were restored before the final regeneration.

The required regression found a packing gap: Pro Filter’s facts were present but its operation was absent. `packages/synth/src/node/surface/retrieve.ts:60` now follows admitted module-category/accepts joins to supply operation contracts. Synthetic song source nodes do not enter retrieval ranking. `packages/synth/test/surface-graph.test.ts:31` now tests the actual validator directly: static acceptance and grounded proposal acceptance have different contracts. No banned file was edited.

Updated [HANDOFF.md:9](/home/eyaln/Desktop/codex/my_project/cs-sg3/HANDOFF.md:9), [LABS.md:1063](/home/eyaln/Desktop/codex/my_project/cs-sg3/LABS.md:1063) and the glassbox invariant table.

Result examples below were produced with injected chat and fixture songs. The success receipt is shown in full. The optional receipt is omitted from the withheld example for readability. `findings` is an optional list of refusal evidence ids; `unpacked` lists existing identities whose contracts were absent from the prompt. Noop and clarify have no required receipt.

Success:

```json
{
  "commands": [
    {
      "op": "add_bus",
      "bus": {
        "id": "space-new",
        "name": "Space",
        "kind": "return"
      }
    }
  ],
  "explanation": "Create the Space return.",
  "receipt": {
    "hits": [
      {
        "id": "op::add_bus",
        "name": "add_bus",
        "type": "op",
        "signals": {
          "exact": 1,
          "text": 1,
          "graph": 4
        },
        "rank": 0.056481,
        "admitted": true
      },
      {
        "id": "finding::copilot-sends-need-bus",
        "name": "copilot-sends-need-bus",
        "type": "finding",
        "signals": {
          "exact": 0,
          "text": 2,
          "graph": 2
        },
        "rank": 0.037634,
        "admitted": true
      },
      {
        "id": "op::add_send",
        "name": "add_send",
        "type": "op",
        "signals": {
          "exact": 0,
          "text": 4,
          "graph": 6
        },
        "rank": 0.035906,
        "admitted": true
      },
      {
        "id": "finding::copilot-output-null-master",
        "name": "copilot-output-null-master",
        "type": "finding",
        "signals": {
          "exact": 0,
          "text": 0,
          "graph": 1
        },
        "rank": 0.019126,
        "admitted": true
      },
      {
        "id": "module::comp",
        "name": "Comp",
        "type": "module",
        "signals": {
          "exact": 0,
          "text": 0,
          "graph": 3
        },
        "rank": 0.018519,
        "admitted": true
      },
      {
        "id": "op::set_output",
        "name": "set_output",
        "type": "op",
        "signals": {
          "exact": 0,
          "text": 3,
          "graph": 0
        },
        "rank": 0.018519,
        "admitted": true
      },
      {
        "id": "finding::copilot-sidechain-recipe",
        "name": "copilot-sidechain-recipe",
        "type": "finding",
        "signals": {
          "exact": 0,
          "text": 5,
          "graph": 0
        },
        "rank": 0.017949,
        "admitted": true
      },
      {
        "id": "op::add_insert",
        "name": "add_insert",
        "type": "op",
        "signals": {
          "exact": 0,
          "text": 0,
          "graph": 5
        },
        "rank": 0.017949,
        "admitted": true
      },
      {
        "id": "op::set_key",
        "name": "set_key",
        "type": "op",
        "signals": {
          "exact": 0,
          "text": 0,
          "graph": 7
        },
        "rank": 0.017413,
        "admitted": true
      }
    ],
    "parts": {
      "rules": 1187,
      "song": 40,
      "modules": 50.333333333333336,
      "findings": 164,
      "ops": 1364.6666666666667,
      "request": 7.666666666666667
    },
    "packedIds": [
      "finding::copilot-output-null-master",
      "finding::copilot-sends-need-bus",
      "finding::copilot-sidechain-recipe",
      "module::comp",
      "op::add_bus",
      "op::add_insert",
      "op::add_send",
      "op::set_key",
      "op::set_output"
    ],
    "dropped": []
  },
  "cites": {
    "0": [
      "op::add_bus",
      "track::bus:space-new"
    ]
  }
}
```

Withheld:

```json
{
  "problem": "I could not make a valid edit after one repair: Unknown graph identities: track bus:invented (track::bus:invented).",
  "kind": "withheld",
  "proposal": {
    "commands": [
      {
        "op": "add_send",
        "owner": {
          "kind": "channel",
          "id": "bass"
        },
        "bus": "invented",
        "levelDb": -12,
        "pre": false,
        "on": true
      }
    ],
    "explanation": "Send Bass to the invented bus."
  },
  "unresolved": [
    "track::bus:invented"
  ],
  "unpacked": [],
  "cites": {
    "0": [
      "op::add_send",
      "track::bus:invented",
      "track::channel:bass"
    ]
  },
  "findings": [
    "finding::copilot-sends-need-bus"
  ]
}
```

Noop:

```json
{
  "problem": "Space already exists.",
  "kind": "noop",
  "code": "already_done"
}
```

Clarify:

```json
{
  "problem": "Which track, module or parameter do you mean? Name one in this song or choose a candidate.",
  "kind": "clarify",
  "candidates": [
    {
      "id": "param::p:bus:delay/inserts/delay#fb_highpass",
      "name": "Delay Delay fb_highpass",
      "type": "param",
      "signals": {
        "exact": 0,
        "text": 0,
        "graph": 0
      },
      "rank": 0,
      "admitted": true
    },
    {
      "id": "param::p:bus:delay/inserts/delay#fb_lowpass",
      "name": "Delay Delay fb_lowpass",
      "type": "param",
      "signals": {
        "exact": 0,
        "text": 0,
        "graph": 0
      },
      "rank": 0,
      "admitted": true
    },
    {
      "id": "param::p:bus:delay/inserts/delay#feedback",
      "name": "Delay Delay feedback",
      "type": "param",
      "signals": {
        "exact": 0,
        "text": 0,
        "graph": 0
      },
      "rank": 0,
      "admitted": true
    }
  ]
}
```

**Commits: Blocked; none created.** The repository’s `.git` directory is mounted read-only. The authorized commit attempt failed at `git add` with `fatal: Unable to create .../.git/index.lock: Read-only file system`; the chained commit did not execute. No permission escalation or push was attempted. All implementation files remain available in this clone for coordinator review/commit.

Prepared commit subjects and the required trailer:

- `SG3: relocate finding evidence by unique source quote`
- `SG3: derive proposal citations and withhold ungrounded edits`
- Trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

**Coverage gaps, reported only here:** strip cable parameter contracts are absent from the graph (`param::strip#...`), so those proposals are withheld; saved-preset identities are not packed by the existing packer, so those edits are also withheld. The packer/extractor/schema lanes are excluded from this task. Source control/macro/shape/note/meter identities are ephemeral song nodes; they are structural exceptions, while all static module/parameter/port contracts still need packing. No live model quality or UI behavior was evaluated. The separate UI lane and coordinator integration remain.

No network, actual model, spending, browser, full suite, flock, real-library edits, audio generation or server startup. Nothing from this task is left running.
