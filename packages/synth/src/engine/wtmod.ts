// W1 modulation primitives. This is our own AHDSR implementation: segment
// shapes are tables so the voice loop never calls Math.pow.
export type Ahdsr = { value: number; stage: 0 | 1 | 2 | 3 | 4; elapsed: number; releaseStart: number };

const CURVES = 65;
const POINTS = 257;
const curveTable = Array.from({ length: CURVES }, (_, c) => {
  const amount = c / (CURVES - 1) * 2 - 1;
  // A compact, symmetric power family. pow is only used once at module load.
  const exponent = 2 ** (amount * 2);
  return Float64Array.from({ length: POINTS }, (_, i) => (i / (POINTS - 1)) ** exponent);
});

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function curveAt(progress: number, amount: number): number {
  const table = curveTable[Math.round(clamp(amount, -1, 1) * (CURVES - 1) * .5 + (CURVES - 1) * .5)]!;
  const x = clamp(progress, 0, 1) * (POINTS - 1), i = Math.floor(x), t = x - i;
  return table[i]! + (table[Math.min(i + 1, POINTS - 1)]! - table[i]!) * t;
}

/** Advance one AHDSR sample. Curve zero is a linear segment, matching WT1's ADSR. */
export function advanceAhdsr(e: Ahdsr, gate: boolean, attack: number, hold: number, decay: number, sustain: number, release: number, curveA: number, curveD: number, curveR: number, sampleRate: number): number {
  if (!gate && e.stage !== 4) { e.stage = 4; e.elapsed = 0; e.releaseStart = e.value; }
  const duration = (seconds: number) => Math.max(1, Math.round(seconds * sampleRate));
  if (e.stage === 0) {
    const n = duration(attack); e.value = curveAt(++e.elapsed / n, curveA);
    if (e.elapsed >= n) { e.value = 1; e.stage = 1; e.elapsed = 0; }
  } else if (e.stage === 1) {
    if (++e.elapsed >= duration(hold)) { e.stage = 2; e.elapsed = 0; }
  } else if (e.stage === 2) {
    const n = duration(decay), t = curveAt(++e.elapsed / n, curveD);
    e.value = 1 + (sustain - 1) * t;
    if (e.elapsed >= n) { e.value = sustain; e.stage = 3; e.elapsed = 0; }
  } else if (e.stage === 3) e.value = sustain;
  else {
    const n = duration(release), from = e.value, t = curveAt(++e.elapsed / n, curveR);
    // Keep the release origin stable rather than recalculating from a changing value.
    e.value = e.releaseStart * (1 - t);
    if (e.elapsed >= n) { e.value = 0; e.elapsed = n; }
  }
  return e.value;
}

/** Matrix transfer. Bipolar preserves native polarity; zero curve returns the exact old operand.
 * Unipolar maps signed sources to 0..1. Nonzero curves shape magnitude symmetrically using the AHDSR lookup.
 * Aux multiplication belongs to the route, after this transfer.
 */
export function matrixValue(value: number, curve: number, bipolar: boolean, signed: boolean): number {
  const input = !bipolar && signed ? (value + 1) * .5 : value;
  if (curve === 0) return input;
  return input < 0 ? -curveAt(-input, curve) : curveAt(input, curve);
}
