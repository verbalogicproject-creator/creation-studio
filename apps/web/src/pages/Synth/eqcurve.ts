// The frequency response of the three-band EQ, drawn small behind the Low/Mid/High knobs. Plain
// maths, no DOM.
//
// APPROXIMATION: the response is computed from RBJ "Audio EQ Cookbook" biquads at 48 kHz: a low shelf
// (slope S = 1) at low_freq, a peaking band (Q = 1) at mid_freq and a high shelf (S = 1) at high_freq.
// The module (eq3.dsp) is built from Faust filters, so its exact shapes differ a little; the gains at
// the band centres and the overall shape agree, which is what a picture behind three knobs needs.

export type EqParams = { low_gain: number; mid_gain: number; high_gain: number; low_freq: number; mid_freq: number; high_freq: number };
export const EQ_DEFAULTS: EqParams = { low_gain: 0, mid_gain: 0, high_gain: 0, low_freq: 120, mid_freq: 1000, high_freq: 7000 };
export const EQ_RANGE_DB = 15;
const FS = 48000;

type Biquad = { b0: number; b1: number; b2: number; a0: number; a1: number; a2: number };

function shelf(kind: "low" | "high", f: number, gainDb: number): Biquad {
  const A = 10 ** (gainDb / 40), w0 = (2 * Math.PI * f) / FS, cos = Math.cos(w0);
  const alpha = (Math.sin(w0) / 2) * Math.SQRT2; // S = 1
  const k = 2 * Math.sqrt(A) * alpha;
  if (kind === "low") {
    return { b0: A * (A + 1 - (A - 1) * cos + k), b1: 2 * A * (A - 1 - (A + 1) * cos), b2: A * (A + 1 - (A - 1) * cos - k), a0: A + 1 + (A - 1) * cos + k, a1: -2 * (A - 1 + (A + 1) * cos), a2: A + 1 + (A - 1) * cos - k };
  }
  return { b0: A * (A + 1 + (A - 1) * cos + k), b1: -2 * A * (A - 1 + (A + 1) * cos), b2: A * (A + 1 + (A - 1) * cos - k), a0: A + 1 - (A - 1) * cos + k, a1: 2 * (A - 1 - (A + 1) * cos), a2: A + 1 - (A - 1) * cos - k };
}

function peaking(f: number, gainDb: number, q = 1): Biquad {
  const A = 10 ** (gainDb / 40), w0 = (2 * Math.PI * f) / FS, cos = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
  return { b0: 1 + alpha * A, b1: -2 * cos, b2: 1 - alpha * A, a0: 1 + alpha / A, a1: -2 * cos, a2: 1 - alpha / A };
}

/** |H| of a biquad at a frequency, in dB. */
function magnitudeDb(q: Biquad, f: number): number {
  const w = (2 * Math.PI * f) / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = q.b0 + q.b1 * c1 + q.b2 * c2, ni = -(q.b1 * s1 + q.b2 * s2);
  const dr = q.a0 + q.a1 * c1 + q.a2 * c2, di = -(q.a1 * s1 + q.a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** The combined response of the three bands at one frequency, in dB. */
export function eqResponseDb(p: EqParams, hz: number): number {
  return magnitudeDb(shelf("low", p.low_freq, p.low_gain), hz) + magnitudeDb(peaking(p.mid_freq, p.mid_gain), hz) + magnitudeDb(shelf("high", p.high_freq, p.high_gain), hz);
}

/** The curve as `n` points, log-spaced from 20 Hz to 20 kHz: x in 0..1 across, db the response. */
export function eqCurve(p: EqParams, n = 48): { x: number; hz: number; db: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const x = i / (n - 1), hz = 20 * 1000 ** x;
    return { x, hz, db: eqResponseDb(p, hz) };
  });
}

/** An SVG path for the curve inside a width × height box: 0 dB in the middle, ±15 dB at the edges. */
export function eqPath(p: EqParams, width: number, height: number, n = 48): string {
  return eqCurve(p, n)
    .map((pt, i) => {
      const y = height / 2 - (Math.max(-EQ_RANGE_DB, Math.min(EQ_RANGE_DB, pt.db)) / EQ_RANGE_DB) * (height / 2);
      return `${i === 0 ? "M" : "L"}${(pt.x * width).toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}
