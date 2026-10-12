// Generated from tools/proeq/src/equations.mjs; do not edit.
const { sin, cos, tan, exp, sqrt, abs, min, max, pow } = Math;
const PI = Math.PI, sq = (x: number) => x * x, select2 = (c: boolean, a: number, b: number) => c ? b : a;
export function design0(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const kind: number = 0;
  const damp = select2(kind == 0, r0, r0 / A);
  const v = sqrt(abs(1 - sq(damp))) * wm;
  const p = exp(-damp * wm);
  const a1 = select2(damp > 1, -2 * p * cos(v), 0 - exp(-damp * wm + v) - exp(-damp * wm - v));
  const a2 = sq(p);
  const D0 = sq(1 + a1 + a2);
  const D1 = sq(1 - a1 + a2);
  const D2 = -4 * a2;
  const p1 = sq(sin(wm / 2));
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const den = D0 * p0 + D1 * p1 + D2 * p2;
  const R1 = den * sq(G);
  const R2 = (-D0 + D1 + 4 * (p0 - p1) * D2) * sq(G);
  const B2 = (R1 - R2 * p1 - D0) / (4 * sq(p1));
  const B1 = R2 + D0 + 4 * (p1 - p0) * B2;
  const W = 0.5 * (sqrt(D0) + sqrt(max(0, B1)));
  const b0 = 0.5 * (W + sqrt(max(0, sq(W) + B2)));
  const b1 = 0.5 * (sqrt(D0) - sqrt(max(0, B1)));
  const b2 = -B2 / max(0.00000001, 4 * b0);
  const dm = max(0.00000001, 1 - a1 + a2);
  const dp = max(0.00000001, 1 + a1 + a2);
  const gm = sqrt(dp / dm);
  const rm = (1 - a2) / sqrt(dp * dm);
  const lm = (b0 + b1 + b2) / dp;
  const hm = (b0 - b1 + b2) / dm;
  const bm = 2 * (b0 - b2) / sqrt(dp * dm);
  return [g0 + blend * (gm - g0), r0 / A + blend * (rm - r0 / A), 1 + blend * (lm - 1), 2 * r0 * A + blend * (bm - 2 * r0 * A), 1 + blend * (hm - 1)];
}

export function design1(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const ratio = sqrt(sq(r0) + 1) - r0;
  const ct = tan(w * ratio / 2) / g0;
  const rs = max(0.001, 0.5 / ct - 0.5 * ct);
  return [g0 / sqrt(A), rs, G, 2 * rs * A, 1];
}

export function design2(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const ratio = sqrt(sq(r0) + 1) - r0;
  const ct = tan(w * ratio / 2) / g0;
  const rs = max(0.001, 0.5 / ct - 0.5 * ct);
  return [g0 * sqrt(A), rs, 1, 2 * rs * A, G];
}

export function design3(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const kind: number = 3;
  const damp = select2(kind == 0, r0, r0 / A);
  const v = sqrt(abs(1 - sq(damp))) * wm;
  const p = exp(-damp * wm);
  const a1 = select2(damp > 1, -2 * p * cos(v), 0 - exp(-damp * wm + v) - exp(-damp * wm - v));
  const a2 = sq(p);
  const D0 = sq(1 + a1 + a2);
  const D1 = sq(1 - a1 + a2);
  const D2 = -4 * a2;
  const p1 = sq(sin(wm / 2));
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const den = D0 * p0 + D1 * p1 + D2 * p2;
  const B1 = (den * sq(q) - D0 * p0) / p1;
  const b0 = 0.5 * (sqrt(D0) + sqrt(max(0, B1)));
  const b1 = sqrt(D0) - b0;
  const b2 = 0;
  const dm = max(0.00000001, 1 - a1 + a2);
  const dp = max(0.00000001, 1 + a1 + a2);
  const gm = sqrt(dp / dm);
  const rm = (1 - a2) / sqrt(dp * dm);
  const lm = (b0 + b1 + b2) / dp;
  const hm = (b0 - b1 + b2) / dm;
  const bm = 2 * (b0 - b2) / sqrt(dp * dm);
  return [g0 + blend * (gm - g0), r0 + blend * (rm - r0), 1 + blend * (lm - 1), 0 + blend * (bm - 0), 0 + blend * (hm - 0)];
}

export function design4(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const kind: number = 4;
  const damp = select2(kind == 0, r0, r0 / A);
  const v = sqrt(abs(1 - sq(damp))) * wm;
  const p = exp(-damp * wm);
  const a1 = select2(damp > 1, -2 * p * cos(v), 0 - exp(-damp * wm + v) - exp(-damp * wm - v));
  const a2 = sq(p);
  const D0 = sq(1 + a1 + a2);
  const D1 = sq(1 - a1 + a2);
  const D2 = -4 * a2;
  const p1 = sq(sin(wm / 2));
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const den = D0 * p0 + D1 * p1 + D2 * p2;
  const b0 = sqrt(max(0, den)) * q / (4 * p1);
  const b1 = -2 * b0;
  const b2 = b0;
  const dm = max(0.00000001, 1 - a1 + a2);
  const dp = max(0.00000001, 1 + a1 + a2);
  const gm = sqrt(dp / dm);
  const rm = (1 - a2) / sqrt(dp * dm);
  const lm = (b0 + b1 + b2) / dp;
  const hm = (b0 - b1 + b2) / dm;
  const bm = 2 * (b0 - b2) / sqrt(dp * dm);
  return [g0 + blend * (gm - g0), r0 + blend * (rm - r0), 0 + blend * (lm - 0), 0 + blend * (bm - 0), 1 + blend * (hm - 1)];
}

export function design5(frequency: number, quality: number, gain: number, sr: number): number[] {
  const f = min(22000, min(0.49 * sr, max(10, frequency)));
  const q = max(0.1, quality);
  const A = pow(10, gain / 40);
  const G = sq(A);
  const w = 2 * PI * f / sr;
  const g0 = tan(w / 2);
  const r0 = 0.5 / q;
  const fm = max(0.04 * sr, f);
  const wm = 2 * PI * fm / sr;
  const blend = min(1, max(0, (f / sr - 0.04) / 0.04));
  const ratio = sqrt(sq(r0) + 1) - r0;
  const ct = tan(w * ratio / 2) / g0;
  const rs = max(0.001, 0.5 / ct - 0.5 * ct);
  return [g0, rs, 1, 0, 1];
}
export const designs = [design0, design1, design2, design3, design4, design5];
