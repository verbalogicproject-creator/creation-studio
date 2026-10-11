// The Pro Filter's page model: state from the insert's params, the graph geometry, and the curve.
// The curve is drawn by the same equations the DSP source is generated from (packages/synth-dsp/src/profilter-equations.mjs).
import { DEFAULTS, response, type FilterState } from "../../../../../../packages/synth-dsp/src/profilter-equations.mjs";

export type { FilterState };
export const CHARACTERS = ["Clean", "Ladder"];
export const TYPES = ["Low-pass", "High-pass", "Band-pass", "Notch", "Peak"];
export const SLOPES = ["12 dB", "24 dB"];
export const FIELDS = ["character", "type", "slope", "cutoff", "reso", "drive", "spread", "mix", "level"] as const;
export const CUTOFF = { min: 20, max: 20000 };
export const DB = { min: -48, max: 24 };
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Notch and Peak belong to the Clean character only; Ladder offers LP, HP and BP. */
export const typeAllowed = (character: number, type: number) => character === 0 || type <= 2;

export function fromParams(params: Record<string, number>, fallback: Record<string, number> = {}): FilterState {
  const state: FilterState = { ...DEFAULTS };
  for (const f of FIELDS) state[f] = params[f] ?? fallback[f] ?? DEFAULTS[f];
  state.character = state.character >= 0.5 ? 1 : 0;
  state.type = clamp(Math.round(state.type), 0, 4);
  state.slope = state.slope >= 0.5 ? 1 : 0;
  return state;
}

export const xAt = (hz: number, width: number) => Math.log(clamp(hz, CUTOFF.min, CUTOFF.max) / CUTOFF.min) / Math.log(CUTOFF.max / CUTOFF.min) * width;
export const freqAt = (x: number, width: number) => CUTOFF.min * (CUTOFF.max / CUTOFF.min) ** clamp(x / width, 0, 1);
/** Resonance 0 at the bottom, 1 at the top (a margin keeps the dot inside the graph). */
export const yOfReso = (reso: number, height: number) => (1 - clamp(reso, 0, 1)) * height;
export const resoAt = (y: number, height: number) => clamp(1 - y / height, 0, 1);
export const yOfDb = (db: number, height: number) => (1 - (clamp(db, DB.min, DB.max) - DB.min) / (DB.max - DB.min)) * height;

/** The response in dB at `points` log-spaced frequencies for one channel (0 left, 1 right). */
export function curve(state: FilterState, sr: number, channel = 0, points = 181): { x: number; db: number }[] {
  return Array.from({ length: points }, (_, i) => {
    const t = i / (points - 1);
    return { x: t, db: response(state, CUTOFF.min * (Math.min(CUTOFF.max, sr * 0.49) / CUTOFF.min) ** t, sr, channel) };
  });
}
