// Measurements for the Acid distortion (task A14 step 6): the level against drive for each type (the level compensation constants) and the
// aliasing (the energy that is not on a harmonic of the note) at high resonance on high notes.
//   node --import tsx packages/synth-dsp/scripts/acid-dist-probe.ts
import { render } from "./acid-probe.ts";
import { fft } from "../../analysis/src/dsp.ts";
import { cpuPerVoice } from "./audition-lib.ts";

const SR = 48000;
const rms = (x: Float32Array, a: number, b: number) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
const TYPES = ["off", "overdrive", "distortion", "fuzz"];
const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.4, accent: 0.7, wave: 0, level: 0 };
// a short phrase: four notes, the third accented
const phrase = (params: Record<string, number>) => render([
  { frame: 0, midi: [0x90, 45, 100] }, { frame: 7000, midi: [0x80, 45, 0] },
  { frame: 12000, midi: [0x90, 52, 100] }, { frame: 19000, midi: [0x80, 52, 0] },
  { frame: 24000, midi: [0x90, 57, 127] }, { frame: 31000, midi: [0x80, 57, 0] },
  { frame: 36000, midi: [0x90, 48, 100] }, { frame: 43000, midi: [0x80, 48, 0] },
], SR * 1, params);
for (let t = 1; t <= 3; t++) {
  const ref = rms(phrase({ ...base, dist_type: t, drive: 0 }), 0, SR);
  const row = [0.1, 0.25, 0.5, 0.75, 1].map((d) => db(rms(phrase({ ...base, dist_type: t, drive: d }), 0, SR) / ref).toFixed(1));
  console.log(`level vs drive (dB re drive 0), ${TYPES[t]}, drive .1/.25/.5/.75/1: ${row.join("  ")}`);
}
// aliasing: a high note at high resonance, hard driven; the share of the energy that is not near a harmonic of the note
function aliasing(note: number, type: number, drive: number) {
  const f0 = 440 * 2 ** ((note - 69) / 12), N = 65536;
  const x = render([{ frame: 0, midi: [0x90, note, 127] }], SR * 3, { ...base, cutoff: 2400, reso: 0.9, dist_type: type, drive });
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = x[SR + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im);
  let harm = 0, other = 0;
  for (let k = Math.round((200 * N) / SR); k < N / 2; k++) {
    const f = (k * SR) / N, m = Math.round(f / f0), near = Math.abs(f - m * f0) < Math.max(25, 0.01 * f0);
    const e = re[k]! ** 2 + im[k]! ** 2;
    if (near && m >= 1) harm += e; else other += e;
  }
  return 10 * Math.log10(other / harm);
}
for (const note of [69, 81, 93]) {
  console.log(`non-harmonic energy re harmonic energy (dB), note ${note} (${(440 * 2 ** ((note - 69) / 12)).toFixed(0)} Hz), reso 0.9, drive 1: off ${aliasing(note, 0, 0).toFixed(1)}, overdrive ${aliasing(note, 1, 1).toFixed(1)}, distortion ${aliasing(note, 2, 1).toFixed(1)}, fuzz ${aliasing(note, 3, 1).toFixed(1)}`);
}

// cost per type: one voice held, in Node, as a share of one core (all types are computed whatever the selector says; the selector only picks)
for (const [name, params] of [["off", { dist_type: 0 }], ["overdrive", { dist_type: 1, drive: 0.5 }], ["distortion", { dist_type: 2, drive: 0.5 }], ["fuzz", { dist_type: 3, drive: 0.5 }]] as const) {
  const runs = [await cpuPerVoice("acid", params, 1, 6), await cpuPerVoice("acid", params, 1, 6), await cpuPerVoice("acid", params, 1, 6)].sort((a, b) => a - b);
  console.log(`cost, ${name}: ${runs[1]!.toFixed(2)} % of a core (median of 3)`);
}
