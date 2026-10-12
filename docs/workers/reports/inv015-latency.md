# INV-015 latency worker report

Checkout: `/home/eyaln/Desktop/codex/my_project/cs-latency`; branch `codex/latency`.

| Part | Status | Result |
|---|---|---|
| 1. Verify first | Done | Eleven fake-insert impulse fixtures measured before changes. Existing bus PDC confirmed; external-key and stem skips exposed. |
| 2. Fix | Done | Absolute graph/key arrivals, destination compensation, per-strip stem/freeze skips, total transport latency. |
| 3. Tests | Done | 19 new latency tests; final focused run 69/69 including runtime freshness. Real-song zero-latency identity preserved; return send loops refused. |
| 4. LABS | Done | Before/after measurements and interpretation in LABS §96; handoff, inventory and EQ SOT corrected. |

Source impulse at sample 16; each fake insert adds 37 samples at 48 kHz. Master alignment error is zero in every row before and after. The corrected errors are sidechain-key arrival and exported strip timing.

| Fixture | Master before | Master after | Total latency before / after | Key error before → after | Earliest stem error before → after |
|---|---:|---:|---:|---:|---:|
| Channel insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Return, pre-fader send | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Return, post-fader send | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Group | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Master insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Groups of groups | 90 | 90 | 74 / 74 | 0 → 0 | −74 → 0 |
| Return-to-return send | 90 | 90 | 74 / 74 | 0 → 0 | −74 → 0 |
| Latent channel key | 53 | 53 | 37 / 37 | 37 → 0 | 0 → 0 |
| Key after latent insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Latent bus key | 53 | 53 | 37 / 37 | 37 → 0 | −37 → 0 |
| Master key | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |

Negative stem error means export's old shared skip starts too late relative to that strip. The nested-return fixture also had its first return 37 samples early. Every strip now exports at source sample 16 in the pure fixture. A real-limiter WAV test independently places an impulse at sample 512 and confirms channel, two return and master stems, mixdown and both channel freeze captures begin at 512.

Validation:

- `npm run typecheck`: passed.
- `npx vitest run packages/synth/test`: 83 passed files, 1,258 passed tests; five failures across two files, all `spawnSync ffprobe EPERM`: `core.test.ts:193` (three WAV-format checks), `render.test.ts:29`, `render.test.ts:37`. No engine/latency failure.
- Final focused run: six files, 69 tests passed, including the additional transport graph-edit test and runtime freshness. The new latency file contains 19 tests.
- `npm run bundle -w packages/synth`: passed; all four runtime bundles rebuilt.
- `npm run build`: passed; existing dynamic-import/chunk-size warnings only.
- `git diff --check`: passed.
- Whole-program identity: 23/23 available real songs identical with zero-latency descriptors; 1/1 actual zero-latency song identical with installed descriptors. Historical LABS §67 had 36 songs; this library has 23 current song files. Eleven fixture program fingerprints also pass. No user song contents were copied into git.

Implementation cites:

- `packages/synth/src/engine/graph.ts:48`: absolute input/external-key planner options; `:118`: latest arrival calculation.
- `packages/synth/src/engine/compile.ts:345`: external keys enter graph planning; `:390`: independent early-key buffer/delay; `:540`: acyclic owner arrival prepass; `:589`: channel strip latency; `:609`: bus strip latency; `:639`: total latency including master/output limiter.
- `packages/synth/src/node/render.ts:98`: freeze skip; `:128`: channel/return stem skips; `:18`: render identity bump.
- `packages/synth/src/host/render-ahead.ts:121`: total latency in transport keys; `packages/synth/src/host/browser/transport.ts:267` and `:529`: audible beat/frame clocks subtract graph latency. Host edits carry/use the latency figure only; output meters/spectrum still follow ring audio frames.
- `packages/synth/test/latency.test.ts:32`: independently rendered routes, key alignment and chunk identity; `:67`: send-loop rejection; `:89`: real-limiter export/capture; `:112`: transport latency after graph edits.
- `packages/synth/scripts/check-latency.ts:1`: repeatable measurement table; `packages/synth/scripts/check-latency-identity.ts:1`: real-song identity comparison. Supply a read-only songs directory and a reference compiler placed beside `compile.ts` for its relative imports; remove that temporary reference afterward. This run used the pre-change compiler at HEAD `d7d773f`, then removed the temporary file.
- `LABS.md:1267`: measurements/findings; `HANDOFF.md:155`: worker handover.

Scope and limits: no schema, commands, validator, DSP or plugin-UI edits; no network/spending/browser/push. Intentional edge delays and feedback rings keep their musical-delay semantics; routing cycles that require future audio remain refused. Latency compensation assumes the module descriptor reports its actual processing latency. The new pro compressor/Drive DSP lanes themselves were not changed or auditioned here. No server or persistent worker was started; every gate process completed.

Commits: none created. The checkout's `.git` is explicitly read-only in this sandbox; `git add` and `git commit` both failed with `Unable to create .../.git/index.lock: Read-only file system`. Changes and rebuilt bundles remain in the working tree for the coordinator to commit. Intended descriptive subjects:

1. `INV-015: measure impulse routing and sidechain timing before compensation fixes`
2. `INV-015: align external keys and export stems at their actual routing latency`

Required trailer for coordinator commits:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

The ffprobe gate and Git commits are blocked by the environment; parts 1–4 are implemented and verified to the limits above. Nothing was pushed.
