// Drawing maths, independent of the DOM. Phase warps follow engine/wt.ts, including position quantisation.
import { bendPhase } from "@creation-studio/synth";
import type { ParamBridge } from "../../bridge.ts";
import { startDrag } from "../../kit/gestures.ts";
import { rangeOf } from "../../kit/values.ts";

export const WARPS = ["None", "Bend", "Sync", "PWM", "Mirror", "FM", "Quantise"];
export const SOURCES = ["Off", "Mod envelope", "LFO 1", "LFO 2", "Velocity", "Key", "Mod wheel", "Macro 1", "Macro 2", "Macro 3", "Macro 4", "Envelope 3", "Envelope 4", "LFO 3", "LFO 4", "Macro 5", "Macro 6", "Macro 7", "Macro 8", "Random per note", "Aftertouch", "Pitch bend"];
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const setValue = (bridge: ParamBridge, param: string) => { const v = bridge.get(param); return v.gesture ?? v.base; };
export const liveValue = (bridge: ParamBridge, param: string) => { const v = bridge.get(param); return v.applied ?? v.gesture ?? v.base; };
export function routesOn(bridge: ParamBridge): number {
  return Array.from({ length: 16 }, (_, i) => i + 1).filter((i) => setValue(bridge, `mod${i}_source`) > 0 && setValue(bridge, `mod${i}_target`) > 0).length;
}
export function beginStackDrag(bridge: ParamBridge, osc: 1 | 2) {
  const param = `osc${osc}_pos`;
  return startDrag(bridge, param, rangeOf(bridge.spec.params.find((p) => p.name === param)!));
}
export const pickTable = (bridge: ParamBridge, osc: 1 | 2, ref: string) => bridge.action("table", { osc, ref });

/** Cubic periodic read, as in the oscillator; interpolation is across adjacent frames. */
export function readFrame(frame: Float32Array, phase: number): number {
  const x = ((phase % 1 + 1) % 1) * frame.length, i = Math.floor(x), t = x - i;
  const at = (k: number) => frame[(k + frame.length) % frame.length]!;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  return ((0.5 * (d - a) + 1.5 * (b - c)) * t + a - 2.5 * b + 2 * c - 0.5 * d) * t * t + 0.5 * (c - a) * t + b;
}
export function frameAt(frames: Float32Array[], position: number, points = 256): Float32Array {
  const x = clamp(position) * (frames.length - 1), a = Math.floor(x), b = Math.min(a + 1, frames.length - 1), t = x - a;
  return Float32Array.from({ length: points }, (_, i) => readFrame(frames[a]!, i / points) * (1 - t) + readFrame(frames[b]!, i / points) * t);
}

/** Static single-cycle preview; FM depends on a played note and both voices, so its cycle cannot be inferred here. */
export function warpedFrame(frames: Float32Array[], position: number, kind: number, amount: number): Float32Array {
  let pos = clamp(position);
  if (kind === 6 && frames.length > 1) {
    const snapped = Math.round(pos * (frames.length - 1)) / (frames.length - 1);
    pos += (snapped - pos) * Math.abs(amount);
  }
  const frame = frameAt(frames, pos, frames[0]!.length);
  return Float32Array.from({ length: 256 }, (_, i) => {
    let ph = i / 256;
    if (kind === 1) ph = bendPhase(ph, amount);
    else if (kind === 2) ph *= 1 + Math.abs(amount) * 15;
    else if (kind === 3) { const duty = 0.5 + amount * 0.45; ph = ph < duty ? ph * 0.5 / duty : 0.5 + (ph - duty) * 0.5 / (1 - duty); }
    else if (kind === 4) ph += ((ph < 0.5 ? 2 * ph : 2 - 2 * ph) - ph) * Math.abs(amount);
    return readFrame(frame, ph);
  });
}

export function trace(frame: Float32Array, x: number, y: number, width: number, amplitude: number): string {
  return Array.from({ length: frame.length + 1 }, (_, i) => `${i ? "L" : "M"}${(x + i / frame.length * width).toFixed(1)} ${(y - frame[i % frame.length]! * amplitude).toFixed(1)}`).join(" ");
}
export function stackTrace(frame: Float32Array, position: number) {
  return trace(frame, 28 + position * 130, 228 - position * 115, 398, 42);
}

/** Display-only logarithmic cutoff band for the filter face; DSP remains native. */
export function filterBand(cutoff: number, applied: number | undefined, width = 320): { base: number; live: number } {
  const toX = (hz: number) => clamp(Math.log(Math.max(20, hz) / 20) / Math.log(20000 / 20)) * width;
  return { base: toX(cutoff), live: toX(applied ?? cutoff) };
}
