# Grok review: FX wave (2026-10-13)

## Auto-Pan constant-power law is a half-turn, not a quarter-turn

**Major.** `packages/synth-dsp/dsp/autopan.dsp:97-99`. Mode 1 is the default (`autopan.dsp:68`). `theta = (pan + 1) * 0.25` runs from 0 to 0.5 cycles, and `ap_sine` is `sin(2π·)`. At pan 0 the mono component is hard right (`cpL = sin(π) = 0`, `cpR = 1`). At pan 0.5, `cpL = -√2/2` and `cpR = +√2/2`, so a mono fold sums to silence. At pan +1 the left channel is inverted. Balance, rotate and M/S are fine.

The power test still passes: `sin²+cos²` stays 1, and `packages/synth-dsp/test/autopan.test.ts:43-48` only checks that chunk power varies by under 0.1 dB. It never checks where the image sits.

**Fix:** use `(pan + 1) * 0.125` so pan −1..+1 maps to 0..π/2. Assert a centered mono input is equal on both channels and that pan +1 does not invert.

## Wavetable sub-block ramp restarts from the unmodulated value

**Major.** `packages/synth/src/engine/wavetable.ts:447-465`. Any matrix slot whose source is envelope 3 or 4, or whose target is `filter2_cutoff`, takes the new path for every slot. Every 8 samples `q.set(p)` copies the dry parameters, then `subblockFrom` is taken from that copy. The heard value then saws from the dry value up to the modulated value at 6 kHz. A held envelope 3 on filter cutoff, or a macro on level while filter 2 is a target, buzzes for the whole note. Old sounds that never use those sources stay on the per-sample path.

**Fix:** set `subblockFrom` from the previous `subblockTo` (the value just heard) before overwriting `q`, and copy `p` only into slots that are not in `v.modulated`.

## Effects-strip reorder targets a wire the node is already on

**Major.** `apps/web/src/desk/plugin/FxStrip.tsx:43-45` and `:109-110`. `before` is the edge into this chip. `after` is the edge into the next chip, which is the edge leaving this chip. `move_insert` rejects both (`packages/synth/src/routing.ts:177`: "already on that wire"). On a serial insert chain both arrows throw, and dropping on the near half of a neighbour throws the same way. A drop that does land is labelled with the target's name (`FxStrip.tsx:93`), so the undo step names the wrong effect. Each gesture is still a single command.

**Fix:** move earlier onto the edge into the previous node, and move later onto the edge leaving the next node, as `moveHqFx` does in `apps/web/src/pages/Synth/hqfx.ts:55`. Label the step with the dragged node.

## Pro Gate comes up open, including after every seek

**Major.** `packages/synth-dsp/dsp/progate.dsp:66-67` and `:77`. `smoothGain` is a one-pole whose delay starts at 0 dB. Below threshold the target is about −60 dB, so the gain releases from unity over the release time (default 120 ms). A seek builds a fresh engine (`render-ahead.ts:493-496`) and does not restore this state, so each loop start lets gated audio through for that release.

**Fix:** on the first sample, snap the smoother to `targetReduction` of the current detector, or initialise the delay at the range floor.

## Minor

`packages/synth-dsp/dsp/psybass.dsp:265`. `holdOff` decays with `ba.tau2pole(0.002) * y` and never flushes. After super-saw or voice 2 is turned off, the tail falls through the subnormal range and the recursion keeps running for the rest of a sustaining note. Wrap the product in `dyn_zero`, as `dyn.lib` does.

## Nothing found

Limiter `gain` starts at exactly 1 when the slider is 0 dB (`limiter.dsp:30-38`), so the 0.1.0 path stays bit-identical. `planLoudness` returns one `set_params` command and the CLI applies it with `applyToSong` (`loudness.ts:89-92`, `packages/cli/src/index.ts:331`). The beat write is a zero-ramp `beat` beside `bpm` only for `delay3d` and `autopan` (`events.ts:22-27`, `:249-251`); offline render refreshes it every 4 beats, so the delay3d integer counter does not stall. `COMP_TYPES` only adds the two new reduction meters (`compile.ts:104-105`). Delay3d feedback is capped at 0.95 and the saturator is bounded (`delay3d.dsp:18`, `:62-63`); orbit motion does not modulate delay time. SADIE coefficients are Apache-2.0 and recorded in `binaural.lib`. Pro Multiband's drive gate, all-pass dry blend and polynomial crossover are consistent; xover.lib itself is unused at audio rate. Face drags commit one gesture. No new parameter is missing from its layout.
