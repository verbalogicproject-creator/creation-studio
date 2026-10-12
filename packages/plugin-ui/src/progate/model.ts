// DOM-free display model. This mirrors Pro Gate's documented steady state:
// a Schmitt state reaches the selected range at ratio 20, while ratio 1 is dry.
export type GateState = { threshold: number; hysteresis: number; range: number; ratio: number; knee: number; makeup: number; mix: number; hold: number };
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const levelDb = (linear: number) => linear > 0 ? 20 * Math.log10(linear) : -Infinity;
export const reductionDb = (linear: number) => -20 * Math.log10(Math.max(1e-6, 1 - clamp(linear, 0, 1)));
export const xOf = (db: number) => clamp((db + 80) / 86, 0, 1);
export const yOf = (db: number) => 1 - xOf(db);

export function fromParams(p: Record<string, number>): GateState {
  return { threshold: p.threshold ?? -40, hysteresis: p.hysteresis ?? 4, range: p.range ?? -60, ratio: p.ratio ?? 20, knee: p.knee ?? 2, makeup: p.makeup ?? 0, mix: p.mix ?? 1, hold: p.hold ?? 40 };
}

/** Static gain below the close threshold. The live state is supplied by the DSP meter; this is the transfer inset. */
export function gainDb(input: number, s: GateState): number {
  if (input >= s.threshold) return 0;
  const depth = clamp((s.threshold - input + s.knee / 2) / Math.max(0.001, s.knee), 0, 1);
  return s.range * depth * (s.ratio - 1) / 19;
}
export function outputDb(input: number, s: GateState) {
  const wet = input + gainDb(input, s) + s.makeup;
  const wetGain = 10 ** ((wet - input) / 20);
  return input + 20 * Math.log10(1 - s.mix + s.mix * wetGain);
}
export function transferPath(s: GateState, width: number, height: number) {
  return Array.from({ length: 345 }, (_, i) => {
    const input = -80 + i / 4;
    return `${i ? "L" : "M"}${(xOf(input) * width).toFixed(2)},${(yOf(outputDb(input, s)) * height).toFixed(2)}`;
  }).join(" ");
}
export function tracePath(values: readonly number[], width: number, height: number, lo = -80, hi = 6, capacity = 100) {
  const visible = values.slice(-capacity);
  return visible.map((db, i) => {
    const x = (capacity - visible.length + i) * width / Math.max(1, capacity - 1);
    const y = (1 - clamp((db - lo) / (hi - lo), 0, 1)) * height;
    return `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}
