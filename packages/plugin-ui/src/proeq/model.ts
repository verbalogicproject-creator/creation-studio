import { maxSlope } from "./limits.ts";
export { maxSlope };
export const TYPES = ["Bell", "Low shelf", "High shelf", "Low-pass", "High-pass", "Notch"];
export const SLOPES = [6, 12, 18, 24, 36, 48];
export const MODES = ["Stereo", "Mid", "Side"];
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export type Band = { id: number; used: boolean; on: boolean; type: number; freq: number; gain: number; q: number; slope: number; stereo: number };
export type EqState = { output: number; bypass: boolean; bands: Band[] };
export type Section = { type: number; q: number; gain: number; firstOrder?: boolean };
export const defaults = (): EqState => ({ output: 0, bypass: false, bands: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, used: false, on: false, type: 0, freq: 1000, gain: 0, q: Math.SQRT1_2, slope: 1, stereo: 0 })) });
/** Slot identity is permanent; disabling a band preserves its settings and cable targets. */
export function fromParams(params: Record<string, number>, fallback: Record<string, number> = {}): EqState {
  const state = defaults();
  const value = (name: string, def: number) => params[name] ?? fallback[name] ?? def;
  state.output = value("output", 0); state.bypass = value("bypass", 0) >= 0.5;
  for (const b of state.bands) {
    b.on = value(`b${b.id}_on`, 0) >= 0.5;
    // A band is in use when it is on, or when any of its settings differs from the default (a band turned off keeps its
    // place); a band reset to its defaults (removeBand) is free again.
    const fresh = { ...b };
    for (const key of ["type", "freq", "gain", "q", "slope", "stereo"] as const) b[key] = value(`b${b.id}_${key}`, b[key]);
    b.used = b.on || (["type", "freq", "gain", "q", "slope", "stereo"] as const).some((key) => Math.abs(b[key] - (fallback[`b${b.id}_${key}`] ?? fresh[key])) > 1e-9);
    b.slope = Math.min(maxSlope(b.id), b.slope);
  }
  return state;
}
export function parameters(state: EqState): Record<string, number> {
  const p: Record<string, number> = { output: state.output, bypass: Number(state.bypass) };
  for (const b of state.bands) for (const field of ["on", "type", "freq", "gain", "q", "slope", "stereo"] as const) p[`b${b.id}_${field}`] = Number(field === "slope" ? Math.min(maxSlope(b.id), b[field]) : b[field]);
  return p;
}
export function bandParams(b: Band): Record<string, number> {
  return Object.fromEntries((["on", "type", "freq", "gain", "q", "slope", "stereo"] as const).map((key) => [`b${b.id}_${key}`, Number(b[key])]));
}
export function addBand(state: EqState, freq = 1000, gain = 0): number | null {
  const b = state.bands.find((b) => !b.used);
  if (!b) return null;
  Object.assign(b, { used: true, on: true, type: 0, freq, gain, q: Math.SQRT1_2, slope: 1, stereo: 0 });
  return b.id;
}
/** The parameters that free a band: off, with every setting back to its default (so its slot reads as unused). */
export function removeBand(id: number, fallback: Record<string, number> = {}): Record<string, number> {
  const fresh = defaults().bands[id - 1]!;
  return Object.fromEntries((["on", "type", "freq", "gain", "q", "slope", "stereo"] as const).map((key) => [`b${id}_${key}`, key === "on" ? 0 : fallback[`b${id}_${key}`] ?? Number(fresh[key])]));
}

export function sectionPlan(band: Band): Section[] {
  if (band.type !== 3 && band.type !== 4) return [{ type: band.type, q: band.q, gain: band.gain }];
  const order = [1, 2, 3, 4, 6, 8][Math.min(maxSlope(band.id), band.slope)];
  const result: Section[] = [];
  if (order % 2) result.push({ type: band.type, firstOrder: true, q: band.q, gain: 0 });
  for (let k = 0; k < Math.floor(order / 2); k++) {
    const q = 1 / (2 * Math.cos(Math.PI * (2 * k + 1) / (2 * order)));
    result.push({ type: band.type, q: q * band.q / Math.SQRT1_2, gain: 0 });
  }
  return result;
}
