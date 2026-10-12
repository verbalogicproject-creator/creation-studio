import { designs } from "./design.ts";
import { sectionPlan, type Band, type EqState, type Section } from "./model.ts";
type Complex = [number, number];
const mul = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c];
const div = ([a, b]: Complex, [c, d]: Complex): Complex => [(a * c + b * d) / (c * c + d * d), (b * c - a * d) / (c * c + d * d)];
export function sectionResponse(section: Section, freq: number, at: number, sr: number): Complex {
  const w = 2 * Math.PI * at / sr, z: Complex = [Math.cos(w), -Math.sin(w)];
  if (section.firstOrder) {
    const g = Math.tan(Math.PI * Math.min(freq, sr * 0.49) / sr);
    const low = div([g * (1 + z[0]), g * z[1]], [1 + g + (g - 1) * z[0], (g - 1) * z[1]]);
    return section.type === 3 ? low : [1 - low[0], -low[1]];
  }
  const [g, r, lp, bp, hp] = designs[section.type](freq, section.q, section.gain, sr);
  const z2 = mul(z, z);
  const p = (a: number, b: number, c: number): Complex => [a + b * z[0] + c * z2[0], b * z[1] + c * z2[1]];
  return div(p(lp * g * g + bp * g + hp, 2 * lp * g * g - 2 * hp, lp * g * g - bp * g + hp), p(1 + 2 * r * g + g * g, 2 * g * g - 2, 1 - 2 * r * g + g * g));
}
export function bandResponse(band: Band, at: number, sr: number): Complex {
  if (!band.on || (band.type < 3 && band.gain === 0)) return [1, 0];
  return sectionPlan(band).reduce<Complex>((h, s) => mul(h, sectionResponse(s, band.freq, at, sr)), [1, 0]);
}
export function response(state: EqState, at: number, sr: number, domain = 0): number {
  if (state.bypass) return 0;
  let h: Complex = [1, 0];
  for (const b of state.bands) if (b.stereo === 0 || b.stereo === domain) h = mul(h, bandResponse(b, at, sr));
  return 20 * Math.log10(Math.max(1e-8, Math.hypot(...h))) + state.output;
}
