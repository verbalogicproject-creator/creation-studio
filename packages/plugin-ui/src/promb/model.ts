// Pro Multiband's display model: DOM-free. The glass shows 20 Hz to 20 kHz on a log axis with two crossover handles;
// each band has a live gain column (dB) that reads the module's hidden gr_* meters (positive = reduced, negative = boosted).
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export const F_MIN = 20, F_MAX = 20000;
/** The crossover parameters' ranges (the module's own: xover1 40 to 1000 Hz, xover2 1000 to 12000 Hz). */
export const XOVER = { xover1: { min: 40, max: 1000, def: 120 }, xover2: { min: 1000, max: 12000, def: 2500 } } as const;
export type XoverParam = keyof typeof XOVER;

export const xOfHz = (hz: number) => clamp(Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN), 0, 1);
export const hzOfX = (x: number) => F_MIN * (F_MAX / F_MIN) ** clamp(x, 0, 1);
/** A dragged handle's frequency, kept inside its parameter's range, rounded to whole hertz as the module stores it. */
export const xoverAt = (param: XoverParam, x: number) => Math.round(clamp(hzOfX(x), XOVER[param].min, XOVER[param].max));

/** The gain column spans +18 dB (boost, top) to -24 dB (reduction, bottom). */
export const GR_BOOST = 18, GR_CUT = 24;
export const GR_SPAN = GR_BOOST + GR_CUT;
/** Where the zero line sits, 0 (top) to 1 (bottom). */
export const GR_ZERO = GR_BOOST / GR_SPAN;
/** The filled part of the column for a gain change `grDb` (positive = reduced): top and height as fractions of the column. */
export function grFill(grDb: number): { top: number; height: number } {
  const g = clamp(-grDb, -GR_CUT, GR_BOOST); // gain in dB, up is positive
  const edge = (GR_BOOST - g) / GR_SPAN;
  return g >= 0 ? { top: edge, height: GR_ZERO - edge } : { top: GR_ZERO, height: edge - GR_ZERO };
}
export const fmtGr = (grDb: number) => Math.abs(grDb) < 0.05 ? "0.0 dB" : `${grDb > 0 ? "-" : "+"}${Math.abs(grDb).toFixed(1)} dB`;

export const levelDb = (linear: number) => linear > 0 ? 20 * Math.log10(linear) : -Infinity;
/** A meter's 0..1 height for a linear level, -60 to +6 dB. */
export const meterOf = (linear: number) => clamp((levelDb(linear) + 60) / 66, 0, 1);
export const meterReductionDb = (linear: number) => -20 * Math.log10(Math.max(1e-6, 1 - clamp(linear, 0, 1)));

export const BANDS = [
  { n: 1, name: "Low", meter: "gr_low", color: "#e8b967" },
  { n: 2, name: "Mid", meter: "gr_mid", color: "#75c0be" },
  { n: 3, name: "High", meter: "gr_high", color: "#a993db" },
] as const;

/** The three band spans in glass fractions (0..1), from the crossover frequencies. */
export const bandSpans = (x1: number, x2: number) => [[0, xOfHz(x1)], [xOfHz(x1), xOfHz(x2)], [xOfHz(x2), 1]] as const;
