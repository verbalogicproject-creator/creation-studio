// Aliasing of Pro Multiband's per-band overdrive (first-order ADAA at 1x, no oversampling), measured as Drive's probe does:
// a 0.5 amplitude 5 kHz tone in the high band, +24 dB drive, a 1 s coherent window; folded partials are the 1 kHz lattice
// bins that are not 5/10/15/20 kHz. Reported relative to the fundamental.   node --import tsx packages/synth-dsp/scripts/probe-promb-drive.ts
import { NEUTRAL, promb } from "../test/promb-fixture.ts";
const SR = 48000, TYPES = ["Soft", "Tube", "Tape", "Hard", "Fold"];
const amp = (x: Float32Array, hz: number) => { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { const p = 2 * Math.PI * hz * i / SR; re += x[i]! * Math.cos(p); im -= x[i]! * Math.sin(p); } return 2 * Math.hypot(re, im) / x.length; };
const db = (v: number) => 20 * Math.log10(Math.max(1e-30, v));
for (const [dr, label] of [[24, "+24 dB"], [12, "+12 dB"]] as const) for (let t = 0; t < 5; t++) {
  const o = promb({ ...NEUTRAL, xover1: 40, xover2: 1000, b3_drive: dr, b3_drive_type: t }).run(2, (_c, n) => 0.5 * Math.sin(2 * Math.PI * 5000 * n / SR)).out[0]!.subarray(SR);
  const f = amp(o, 5000);
  const al = Array.from({ length: 23 }, (_, i) => (i + 1) * 1000).filter((hz) => hz % 5000 !== 0).map((hz) => ({ hz, a: amp(o, hz) }));
  const worst = al.reduce((a, b) => (a.a > b.a ? a : b));
  console.log(`${TYPES[t]!.padEnd(5)} ${label}: fundamental ${db(f).toFixed(1)} dBFS, peak alias ${db(worst.a / f).toFixed(1)} dBc at ${worst.hz} Hz, alias rms ${db(Math.sqrt(al.reduce((s, a) => s + a.a ** 2, 0)) / f).toFixed(1)} dBc`);
}
