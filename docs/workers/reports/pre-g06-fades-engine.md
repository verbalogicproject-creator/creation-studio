# Pre-G06, lane L2: fades and true-peak output guard

*2026-10-18 — uncommitted result on `codex/pre-g06-fades-engine`.*

| Task | Status | Result |
| --- | --- | --- |
| 1. Region/event clip data | Done | `unroll()` carries each placement's outer block edges, gain and fades through every repeated audio region. `audioEvents()` converts dB gain to linear and sends the requested `fade: { inFrames, outFrames, inCurve, outCurve }`, plus absolute block frames. The minimum clip fade is the existing 5 ms edge interval. |
| 2. Player envelope/reconciliation | Done | `AudioPlayer` multiplies source by gain and the absolute block envelope, so a looping pattern has one fade rather than a fade per repeated region. Linear/equal-power/exponential curves are 4096-entry tables, interpolated without per-sample `pow` or `sin`. `samePlay` includes the fields; a gain-only reconciliation updates one current voice, with no cut/restart. |
| 3. Always-on true-peak guard | Done | Browser `OutputLimiter` sets `true_peak = 1`. Node render requests the compiler's final guard even without a master limiter insert and sends `{ ceiling: -1, true_peak: 1 }`. The guard retains its declared 96-frame latency: compiled total/master/master-strip are each 96 frames for a no-insert mix. |
| 4. Visible/reported guard | Done | The final browser worklet posts its maximum reduction at 30 Hz, after render-ahead and monitoring; transport/page state carries it to one master-strip Guard light. `renderSongToFile()` now returns `guard: { peaks, maxDb }` for L3. `peaks` is a contiguous guard-engagement count sampled at the 128-frame meter quantum; `maxDb` is the greatest positive dB reduction. L3 should render it as “the guard reduced N peaks, max X dB”. |
| 5. Identity/goldens | Done | `ENGINE_VERSION` is `2026-10-18.fades-truepeak`. A deliberate `UPDATE_GOLDENS=1` run changed `drumkit-song-export` from `c364c7d22b522590` to `1abf2eeea0850eab`: its export now passes the final true-peak guard. The ordinary `audio-2bars` golden did not move; a zero-control clip has the old samples. |

## Validation

- `npm run typecheck`: passed.
- Final focused gate: **8 files, 136 tests passed** (`audio-fades`, `output-guard`, output limiter, audio player, A3b, export, mixer markup and selection). This includes the master-only Guard light markup.
- Deliberate golden update: **2 files, 70 tests passed** (`audio-2bars`, Drum Kit export); one intentional golden changed above.
- `npm run build`: passed. It retained the existing ineffective dynamic-import and large-chunk warnings.
- `git diff --check`: clean.

The independent 8× Blackman-sinc integration test renders a hot, inter-sample source through an export with no master limiter insert and observes no peak above −1 dBTP (with the normal small numeric margin); it also observes a nonzero guard report.

## CPU

I ran the repository's phone-equivalent `measure-polish.ts` measurement through the permitted fallback `node --import tsx` (the initial `tsx` launcher was denied its IPC pipe). On this PC run the true-peak limiter measured **2.116 phone-core points** (PC 1.026%; runs 1.763–2.219); sample mode measured **0.233** (PC 0.113%), a **1.883-point** difference. The spread is materially noisier than the prior descriptor measurement, whose canonical true-peak value is 1.553 and +1.327 over sample mode, matching the brief's “about +1.3”. I restored both descriptors after measurement because they are outside this lane's owned files; the coordinator should repeat on a quiet machine before replacing the canonical CPU fact.

## Browser / ear check

No server was started, so this is **not yet safe for manual browser testing**. After the coordinator runs a freshly built server, test a hot master with and without a limiter insert: the master Guard lamp should pulse only while the final guard reduces, including live monitoring/auditions; the audible playhead must retain the existing 96-frame output delay. Export the same song and confirm L3 prints the new guard line; compare its audible ceiling and fades with playback. Listen to a looped audio clip with a long in/out fade, including a slice at the join: it should fade only at the clip's outer edges and have no one-beat seam dips.

## Insight

The guard meter cannot use render-ahead's ring-stamped meters: it protects sources added after that ring as well. Sending the final worklet's reduction at meter rate gives the light the actual audible-clock state. Offline accounting uses the same 128-frame quantum; it reports limiting engagements, not an invented per-sample peak count.

## Commits I would make

1. `feat(synth): apply clip gain and outer fades in audio playback Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
2. `feat(synth): protect every export with the true-peak output guard Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
3. `feat(desk): show final output guard reduction on master strip Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
