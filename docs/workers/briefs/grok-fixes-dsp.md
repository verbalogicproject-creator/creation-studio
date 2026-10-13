# Brief: fix three DSP bugs from the Grok FX-wave review (2026-10-13)

The review is `docs/reviews/grok-fx-wave-2026-10-13.md`; the coordinator verified each finding in the code. Rules: `docs/workers/rules.txt` (non-negotiable). Leave your work uncommitted; end with the commits you would make.

## Files you own
`packages/synth-dsp/dsp/autopan.dsp`, `progate.dsp`, `psybass.dsp`, their tests in `packages/synth-dsp/test/` (autopan, progate, psybass), their built outputs under `apps/web/public/wam/{autopan,progate,psybass}/` (descriptor + wasm, from the build), and the LABS sections §106 (Auto-Pan), §104 (Pro Gate), §107 (Psy Bass) — a short "Review fix (2026-10-13)" paragraph each. Nothing else. If the build rewrites other modules' descriptors, restore them (`git checkout` those paths) before you finish.

## Fixes (each with a test that FAILS before the fix and passes after)
1. **Auto-Pan constant-power law is a half-turn (Major).** `autopan.dsp` ~line 97: `theta = (pan + 1) * 0.25` with `ap_sine` a full-cycle sine maps pan −1..+1 to 0..π, so pan 0 is hard right and pan +1 inverts the left channel; a mono fold at pan 0.5 cancels. Use a quarter turn (`(pan + 1) * 0.125`). Test: mode 1 (constant power), depth 0 / pan centred → a mono input comes out equal on both channels (−3 dB each, within 0.05 dB); at the extremes no channel is phase-inverted (correlation with the input ≥ 0); keep the existing constant-power test.
2. **Pro Gate comes up open, and again after every seek (Major).** `progate.dsp` `smoothGain`: the one-pole's state starts at 0 dB, so below threshold the gain releases from unity over the release time (default 120 ms); a seek builds a fresh engine, so each loop start leaks gated audio. Snap the smoother to its target on the first sample (the `ap_first`/`select2(first, …, x)` pattern used in autopan.dsp, or an equivalent init), so a quiet signal starts gated. Test: a signal below threshold from sample 0 is attenuated by the range from the start (e.g. the first 10 ms are ≥ range − 1 dB down), while a loud signal from sample 0 still opens with the attack time.
3. **Psy Bass `holdOff` tail never flushes (Minor).** `psybass.dsp` ~line 265: `ba.tau2pole(0.002) * y` decays into subnormals after super-saw or voice 2 is turned off. Wrap it the way `dyn.lib` does (`dyn_zero`, or the module's own flush helper if it does not import dyn.lib). Test: after turning the feature off, the state reaches exactly 0 within a bounded time (or the output path has no subnormal values) — whatever is testable through the existing harness.

## Constraints
- Bit-identity: where a fix does not touch a path, keep existing goldens; update a golden only on purpose (`UPDATE_GOLDENS=1`) and say which and why.
- No audio-rate JS math imports (the build's allow-list); `sq()` for squares.
- CPU: these are tiny changes; do not re-measure unless the build's cost check fails. Do not change `descriptor.cpu` numbers.
- Build: `npm run build -w packages/synth-dsp` (or the package's build script), then focused tests for the three modules, `npm run typecheck`. No browser, no full suite, never inside flock.

## Report
What changed per fix, the before/after test evidence, goldens touched, files restored, what is not verified, and the commit messages.
