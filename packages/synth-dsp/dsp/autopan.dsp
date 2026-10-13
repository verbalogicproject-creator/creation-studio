// Auto-Pan: an audio-rate, Haas-free panner.  The phase clock deliberately
// starts from the host's last `beat` write, rather than from instance birth.
declare name "Auto Pan";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");

// These are local copies of the FX0 LFO primitives. `modfx.lib` remains
// untouched because this module adds S&H and beat-position clocking.
ap_sq(x) = x * min(1e30, max(-1e30, x));
ap_unit(x) = min(1, max(0, x));
ap_first = 1 - 1';
ap_glide(tau, x) = loop ~ _ with { p = ba.tau2pole(tau) * (1 - ap_first); loop(y) = x + p * (y - x); };
// Unlike an asymptotic glide, this reaches its target exactly after 10 ms.
// That lets the M/S mode retain an exact mono sum once its law is selected.
ap_modeFade(x) = loop ~ _ with {
  step = 1 / (0.010 * ma.SR);
  loop(y) = select2(ap_first, y + min(step, max(-step, x - y)), x);
};
ap_sine(phase) = 0 - (0.225 * (b * abs(b) - b) + b)
with { x = ma.frac(phase); xs = 2 * x - 1; b = 4 * xs * (1 - abs(xs)); };
ap_triangle(phase) = 1 - 4 * abs(ma.frac(phase) - 0.5);
ap_beats(sync) = (sync == 1) * 1 + (sync == 2) * 1.5 + (sync == 3) * 0.5 + (sync == 4) * 0.75 + (sync == 5) * 0.25
  + (sync == 6) * 0.375 + (sync == 7) * (1 / 3) + (sync == 8) * (2 / 3) + (sync == 9) * 2 + (sync == 10) * (1 / 6)
  + (sync == 11) * 0.125 + (sync == 12) * 4 + (sync == 13) * 8 + (sync == 14) * 16;

// A one-pole only participates when smooth is non-zero, so a zero setting is
// an intentionally hard, single-sample edge. At its maximum it is 40 ms.
ap_smooth(smooth, x) = x * (smooth == 0) + ap_glide(max(0.0001, smooth * 0.040), x) * (smooth > 0);

// A cheap deterministic S&H source. Its integer LCG advances only at a phase
// wrap, so it needs no imported random call and is held between wraps.
ap_sampleHold(phase) = 2 * float(state) / 2147483648.0 - 1
with {
  tick = (phase < phase') | ap_first;
  state = next ~ _ with { next(p) = select2(tick, int(p), int(p) * 1664525 + 1013904223); };
};

// `beat` is a zero-ramp hidden write at a window boundary, seek, loop and
// tempo point. Reset the elapsed accumulator there; otherwise integrate one
// audio frame. The initial zero beat needs no reset because elapsed is zero.
ap_beatClock(bpm, beat) = beat + elapsed
with {
  reset = abs(beat - beat') > 0.00000001;
  elapsed = loop ~ _ with { loop(y) = select2(reset, y + bpm / (60 * ma.SR), 0); };
};

// The sine is offset by a quarter-cycle so the default phase reaches an
// extremum on an integer beat. Triangle gets its own half-cycle offset.
ap_wave(shape, phase) = ap_sine(phase + 0.25) * (shape == 0)
  + ap_triangle(phase + 0.5) * (shape == 1)
  + (2 * ma.frac(phase) - 1) * (shape == 2)
  + (1 - 2 * ma.frac(phase)) * (shape == 3)
  + (2 * (ma.frac(phase) >= 0.5) - 1) * (shape == 4)
  + ap_sampleHold(phase) * (shape == 5);

bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
beat = hslider("beat[hidden:1]", 0, 0, 1000000, 0.0001);
rate = hslider("rate[unit:Hz][scale:log][plate:Motion][label:Rate]", 1, 0.02, 20, 0.01);
sync = hslider("sync[plate:Motion][label:Sync]", 5, 0, 14, 1);
shape = hslider("shape[plate:Motion][label:Shape]", 0, 0, 5, 1);
depth_raw = hslider("depth[plate:Motion][label:Depth]", 0.7, 0, 1, 0.001);
width = hslider("width[plate:Motion][label:Width]", 1, 0, 1, 0.001) : dyn_glide;
phase_offset = hslider("phase[plate:Motion][label:Phase]", 0, 0, 1, 0.001) : dyn_glide;
smooth = hslider("smooth[plate:Motion][label:Smooth]", 0.1, 0, 1, 0.001) : dyn_glide;
mode = hslider("mode[plate:Mode][label:Mode]", 1, 0, 3, 1);
mix_raw = hslider("mix[plate:Output][label:Mix]", 1, 0, 1, 0.001);
level_db = hslider("level[unit:dB][plate:Output][label:Level]", 0, -12, 12, 0.1);
level = level_db : ba.db2linear : dyn_glide;

process(l, r) = (yL, yR)
with {
  cycle = ap_beats(sync);
  // Free phase without a cap (a frame counter capped at 1e7 froze the pan after 208 s) and without f32 drift (a tiny
  // per-sample increment rounds the same way every step: 0.13 % slow at 0.1 Hz). A 16-frame integer counter `m` and an
  // accumulator stepped by 16 increments once per 16 frames, interpolated exactly in between: 16x less rounding, never
  // frozen; a rate change moves the phase by at most 16 frames' worth. Coordinator fix at review.
  inc = rate / ma.SR;
  m = (+(1) : %(16)) ~ _;
  acc = loop ~ _ with { loop(a) = ma.frac(a + 16 * inc * (m == 0)); };
  freePhase = ma.frac(acc + m * inc);
  lockedPhase = ma.frac(ap_beatClock(bpm, beat) / max(0.125, cycle));
  basePhase = freePhase * (sync == 0) + lockedPhase * (sync > 0);
  raw = ap_wave(shape, ma.frac(basePhase + phase_offset));
  // Depth and mix are glided for the audio (a knob turn or automation never steps the gain); the raw values only decide the
  // exact-dry bypasses below.
  pan = ap_smooth(smooth, raw) * (depth_raw : dyn_glide) * width;
  mix = mix_raw : dyn_glide;

  // Balance is the Utility law. Constant-power pans the mono component,
  // while rotate and M/S retain a stereo source's image/power.
  balL = l * min(1, 1 - pan);
  balR = r * min(1, 1 + pan);
  mono = (l + r) * 0.5;
  theta = (pan + 1) * 0.125;
  cpL = mono * ap_sine(theta + 0.25);
  cpR = mono * ap_sine(theta);
  angle = pan * 0.125;
  rotC = ap_sine(angle + 0.25);
  rotS = ap_sine(angle);
  rotL = rotC * l - rotS * r;
  rotR = rotS * l + rotC * r;
  mid = (l + r) * 0.5;
  side = (l - r) * 0.5 * (1 + pan);
  msL = mid + side;
  // Derive the right side from the original sum, rather than a second decode;
  // a mono check therefore sees the input sum through the same f32 operation.
  msR = l + r - msL;

  // Four glided indicator weights make stepped mode changes a 10 ms
  // crossfade, then normalise the overlap so an interrupted change is stable.
  w0 = (mode == 0) : ap_modeFade;
  w1 = (mode == 1) : ap_modeFade;
  w2 = (mode == 2) : ap_modeFade;
  w3 = (mode == 3) : ap_modeFade;
  total = max(0.000001, w0 + w1 + w2 + w3);
  wetL = (w0 * balL + w1 * cpL + w2 * rotL + w3 * msL) / total;
  wetR = (w0 * balR + w1 * cpR + w2 * rotR + w3 * msR) / total;

  // The raw endpoints are direct hard bypasses: depth or mix zero stays
  // bit-exact dry even with a non-unity level and in every pan law.
  active = (depth_raw > 0) * (mix_raw > 0);
  outL = l * (1 - active) + active * (l + mix * (wetL * level - l));
  outR = r * (1 - active) + active * (r + mix * (wetR * level - r));
  directWet = (depth_raw > 0) * (mix_raw == 1) * (level_db == 0);
  yL = select2(directWet, outL, wetL);
  yR = attach(select2(directWet, outR, wetR), pan : hbargraph("pan_out[hidden:1]", -1, 1));
};
