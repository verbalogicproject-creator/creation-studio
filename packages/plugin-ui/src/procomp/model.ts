// Original feed-forward quadratic knee, matching the compiled DSP. DOM-free display model.
export type CompressorState = { threshold: number; ratio: number; knee: number; limit: number; makeup: number; auto_gain: number; mix: number };
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export function fromParams(p: Record<string, number>): CompressorState {
  return { threshold: p.threshold ?? -18, ratio: p.ratio ?? 3, knee: p.knee ?? 6, limit: p.limit ?? 0, makeup: p.makeup ?? 0, auto_gain: p.auto_gain ?? 0, mix: p.mix ?? 1 };
}
export function gainReduction(db: number, s: CompressorState): number {
  const over = db - s.threshold, k = Math.max(0, s.knee);
  const slope = (1 - 1 / Math.max(1, s.ratio)) * (1 - s.limit) + s.limit;
  const t = clamp(over + k / 2, 0, k);
  return Math.min(120, slope * (t ** 2 / (2 * Math.max(0.001, k)) + Math.max(0, over - k / 2)));
}
export function outputDb(inputDb: number, s: CompressorState): number {
  const auto = Math.min(12, gainReduction(-12, s)) * s.auto_gain;
  const wet = 10 ** ((s.makeup + auto - gainReduction(inputDb, s)) / 20);
  return inputDb + 20 * Math.log10(1 - s.mix + s.mix * wet);
}
export const levelDb = (linear: number) => linear > 0 ? 20 * Math.log10(linear) : -Infinity;
export const meterReductionDb = (linear: number) => -20 * Math.log10(Math.max(1e-6, 1 - clamp(linear, 0, 1)));
export const xOf = (db: number) => clamp((db + 60) / 66, 0, 1);
export const yOf = (db: number) => 1 - xOf(db);
export function transferPath(s: CompressorState, width: number, height: number) {
  return Array.from({ length: 265 }, (_, i) => {
    const db = -60 + i / 4;
    return `${i ? "L" : "M"}${(xOf(db) * width).toFixed(2)},${(yOf(outputDb(db, s)) * height).toFixed(2)}`;
  }).join(" ");
}
export function historyPath(values: readonly number[], width: number, height: number, capacity = 100) {
  const visible = values.slice(-capacity);
  return visible.map((db, i) => `${i ? "L" : "M"}${((capacity - visible.length + i) * width / Math.max(1, capacity - 1)).toFixed(2)},${(clamp(db / 36, 0, 1) * height).toFixed(2)}`).join(" ");
}
