# Pro Gate (`progate`) 0.1.0 — worker report

## Status

- Done — original Faust gate/expander at `packages/synth-dsp/dsp/progate.dsp`; fixed 240-frame latency, moving detector lookahead, Schmitt threshold/hysteresis, hold, range/full mute, peak/RMS detector, filtered internal/external key, listen, stereo link, makeup/mix and three hidden meters.
- Done — custom pewter family face at `packages/plugin-ui/src/progate/`: scrolling input/threshold/gain strip, hysteresis band, transfer inset, reduction-driven lamp, Gate/Timing/Key/Output plates and kit controls carrying SAG identities.
- Done — eight factory presets in `apps/web/public/presets/progate/`; `packages/synth-dsp/scripts/audition-progate.ts` renders each soloed generated-source preset against bypass to ignored `auditions/progate/`.
- Done — focused raw-WASM and UI tests; full sellable licence audit.
- Blocked — `apps/web/public/presets/index.json` is deliberately not updated: `fx-common.md` reserves regeneration to the coordinator. Consequently the combined preset-index test fails only its exact-index assertion until that regeneration.
- Unverified — Chrome visual interaction and listening are coordinator/user checks; no browser was started, as instructed.

## Measurements

- Hysteresis: -60 → -10 → -60 dB slow ramp at threshold -30 / hysteresis 6 produced one open and one close transition (`packages/synth-dsp/test/progate.test.ts`).
- Hold: 80 ms set; audible at 70 ms after close threshold crossed; closing by 120 ms with 5 ms release.
- Lookahead: latency remains 240 frames for 0, 1.37 and 5 ms; 1 ms preserves a fast onset relative to 0 ms.
- CPU: Pro EQ 2.183% PC, Pro Gate 0.626% PC; converted phone estimate **1.243%**, within the 1–1.8% target. Full runs are in ignored `auditions/progate/cpu.json`.
- Auditions: `auditions/progate/measurements.json`; all eight wet/bypass pairs are in that directory. Generated 16th transient/noise source, 145 BPM. `sub-safe` measured -31.5 LUFS wet vs -29.5 bypass; the remaining pairs are logged in the JSON.

## Verification

- `npm -w packages/synth-dsp run build -- progate` — pass; 20 parameters, 240-frame latency, permissive STK-4.3 output.
- `npx vitest run packages/synth-dsp/test/progate.test.ts packages/plugin-ui/test/progate-face.test.tsx` — 10 passed.
- Combined focused preset run: 132/133 passed; the one intentional failure is only the unregenerated index described above.
- `npm run typecheck` — pass.
- `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` — pass.
- `npm run build`, SAG surface update and surface-graph update — pass.

## Integration notes

- The desk registration and package exports are present in `apps/web/src/desk/windows/plugins.tsx` and `packages/plugin-ui/package.json`; the custom face is therefore available in the desk once the built web assets are served.
- `reduction` is the patch-bay source; no gate-open source or schema work was added.
- Key implementation anchors: `packages/synth-dsp/dsp/progate.dsp:7`, `packages/plugin-ui/src/progate/ProGateFace.tsx:36`, `packages/synth-dsp/test/progate.test.ts:7`, `packages/synth-dsp/scripts/audition-progate.ts:1`.
- No commit could be made from this worker sandbox because `.git` is read-only. Coordinator commit trailer: `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`.
