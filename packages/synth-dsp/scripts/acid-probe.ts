// Measurements of the Acid filter for tuning (task A14): the resonance peak position, the level against resonance, the slope, low notes at
// full resonance. A tool for the person tuning by ear, not a test (the tests live in packages/synth/test/acid.test.ts).
//   node --import tsx packages/synth-dsp/scripts/acid-probe.ts
import { EngineCore, type Program } from "../../synth/src/engine/core.ts";
import { loadModules } from "../../synth/src/node/faust.ts";

const SR = 48000;
const midiHz = (n: number) => 440 * 2 ** ((n - 69) / 12);
export function render(events: { frame: number; midi?: number[]; param?: string; value?: number }[], frames: number, params: Record<string, number>) {
  const p: Program = { modules: loadModules(["acid"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "acid", voices: 1, out: 0 }], params: { i: params } };
  const core = new EngineCore(p, SR);
  core.push(events.map((e) => ({ ...e, key: "i" })));
  const out = [new Float32Array(512), new Float32Array(512)], all = new Float32Array(frames);
  for (let at = 0; at < frames; ) { const n = Math.min(512, frames - at); core.render(at, n, out); all.set(out[0]!.subarray(0, n), at); at += n; }
  return all;
}
const mag = (x: Float32Array, hz: number, from: number, len: number) => {
  let re = 0, im = 0;
  for (let k = 0; k < len; k++) { const ph = (2 * Math.PI * hz * k) / SR; re += x[from + k]! * Math.cos(ph); im -= x[from + k]! * Math.sin(ph); }
  return (2 * Math.hypot(re, im)) / len;
};
const rms = (x: Float32Array, a: number, b: number) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
export const base = { env_mod: 0, accent: 0, drive: 0, wave: 0, level: 0 };

if (process.argv[1]?.endsWith("acid-probe.ts")) {
  const cutoff = Number(process.argv[2] ?? 500);
  // where the resonance peak sits: a saw at 27.5 Hz (A0) has a harmonic every 27.5 Hz; the loudest harmonic near the cutoff at full resonance
  for (const reso of [0, 0.5, 0.8, 1]) {
    const x = render([{ frame: 0, midi: [0x90, 21, 100] }], SR * 3, { ...base, cutoff, reso });
    const f0 = midiHz(21), len = Math.round((SR * 20) / f0);
    let best = 0, at = 0;
    for (let m = 2; m <= 120; m++) { const a = mag(x, m * f0, SR, len) * m; if (a > best) { best = a; at = m * f0; } }
    console.log(`cutoff ${cutoff} reso ${reso}: loudest harmonic (x m) at ${at.toFixed(0)} Hz, ${db(best).toFixed(1)} dB; rms ${db(rms(x, SR, 2 * SR)).toFixed(1)} dB`);
  }
  // level against resonance on a 220 Hz saw at several cutoffs: the passband gain compensation
  for (const c of [300, 800, 2000]) {
    const line = [0, 0.25, 0.5, 0.75, 1].map((reso) => db(rms(render([{ frame: 0, midi: [0x90, 57, 100] }], SR, { ...base, cutoff: c, reso }), SR / 4, SR)).toFixed(1));
    console.log(`rms (dB) of a 220 Hz saw, cutoff ${c}, reso 0 / .25 / .5 / .75 / 1: ${line.join("  ")}`);
  }
  // low notes at full resonance stay clean: peak and rms of A1 and A2 at a low cutoff, resonance 1
  for (const n of [33, 45]) {
    const x = render([{ frame: 0, midi: [0x90, n, 100] }], SR, { ...base, cutoff: 300, reso: 1 });
    let pk = 0;
    for (let k = SR / 4; k < SR; k++) pk = Math.max(pk, Math.abs(x[k]!));
    console.log(`note ${n} at cutoff 300, reso 1: peak ${pk.toFixed(2)}, rms ${db(rms(x, SR / 4, SR)).toFixed(1)} dB`);
  }
}
