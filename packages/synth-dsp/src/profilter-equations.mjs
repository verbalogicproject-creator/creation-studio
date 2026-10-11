// Original TPT equations shared by the Faust generator and the response display.
export const DESIGN = Object.freeze({ damping: Math.SQRT1_2, negativeDamping: .005, ampDamping: .12, outHeadroom: 1, feedback: 4.2, bassComp: .75, bpDip: .9, driveBack: .5, exactBelow: 1e-4, stateLimit: 4, ladderLimit: 8 });
export const DEFAULTS = Object.freeze({ character: 0, type: 0, slope: 1, cutoff: 1000, reso: .2, drive: 0, spread: 0, mix: 1, level: 0 });
export const damping = reso => DESIGN.damping * (1 - reso) ** 2 - DESIGN.negativeDamping * reso;
export const stageDamping = d => d > 0 ? Math.sqrt(DESIGN.damping * d) : d;
export const frequency = (cutoff, spread, channel, sr) => Math.min(.45 * sr, Math.max(20, cutoff * 2 ** ((channel ? 1 : -1) * spread / 2)));
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const scale = (a, n) => [a[0] * n, a[1] * n];
const div = (a, b) => { const d = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const one = [1, 0];
const pow = (a, n) => { let p = one; for (let i = 0; i < n; i++) p = mul(p, a); return p; };

/** Linearization at silence. Self-oscillation and driven saturation are nonlinear. */
export function transfer(state, hz, sr = 48000, channel = 0) {
  const s = { ...DEFAULTS, ...state }, type = s.character === 1 && s.type > 2 ? 0 : s.type;
  const g = Math.tan(Math.PI * frequency(s.cutoff, s.spread, channel, sr) / sr);
  const w = 2 * Math.PI * Math.max(1e-6, Math.min(hz, sr / 2 - 1e-6)) / sr;
  let wet;
  if (s.character === 0) {
    const r = s.slope ? stageDamping(damping(s.reso)) : damping(s.reso), t = g / Math.tan(w / 2), den = [1 - t * t, -2 * r * t];
    const hp = div(one, den), bp = div([0, -t], den), lp = div([-t * t, 0], den);
    wet = [lp, hp, scale(bp, Math.max(.05, 2 * r)), add(lp, hp), add(one, scale(bp, 1 - Math.min(1, 2 * r)))][type];
    if (s.slope) wet = mul(wet, wet);
  } else {
    const G = g / (1 + g), z = [Math.cos(w), -Math.sin(w)];
    const pole = div(scale(add(one, z), G), add(one, scale(z, -(1 - 2 * G))));
    const high = add(one, scale(pole, -1));
    const k = DESIGN.feedback * s.reso, comp = type === 0 ? 1 + DESIGN.bassComp * k : type === 2 ? 1 - DESIGN.bpDip * s.reso : 1;
    const feedback = div([comp, 0], add(one, scale(pow(pole, 4), k)));
    const mode = type === 0 ? pow(pole, s.slope ? 4 : 2) : type === 1 ? pow(high, s.slope ? 4 : 2)
      : scale(mul(pow(pole, s.slope ? 2 : 1), pow(high, s.slope ? 2 : 1)), s.slope ? 4 : 2);
    wet = mul(mode, feedback);
  }
  wet = scale(wet, 10 ** ((s.drive * (1 - DESIGN.driveBack) + s.level) / 20));
  return add([1 - s.mix, 0], scale(wet, s.mix));
}
export function response(state, hz, sr = 48000, channel = 0) {
  const h = transfer(state, hz, sr, channel);
  return 20 * Math.log10(Math.max(1e-8, Math.hypot(...h)));
}
