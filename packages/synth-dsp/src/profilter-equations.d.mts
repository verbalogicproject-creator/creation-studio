export type FilterState = { character: number; type: number; slope: number; cutoff: number; reso: number; drive: number; spread: number; mix: number; level: number; stereo_mode: number; comb_polarity: number; vowel: number; vowel_a: number; vowel_b: number; morph: number };
export const DESIGN: Readonly<Record<string, number>>;
export const DEFAULTS: Readonly<FilterState>;
export function damping(reso: number): number;
export function stageDamping(d: number): number;
export function frequency(cutoff: number, spread: number, channel: number, sr: number): number;
export function transfer(state: Partial<FilterState>, hz: number, sr?: number, channel?: number): [number, number];
/** dB at `hz`. Clean is exact; Ladder is the small-signal model (its saturation is not linear). */
export function response(state: Partial<FilterState>, hz: number, sr?: number, channel?: number): number;
