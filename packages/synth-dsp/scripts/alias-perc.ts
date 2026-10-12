// Spectral residual outside legal odd-harmonic bins, actual compiled PolyBLEP
// against a naive square. Coherent bins + Hann windows; no CPU/level goldens.
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error untyped Faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { noteEvents, renderProgram, SR } from "./perc-render.ts";
import { powerSpectrum } from "./audition-lib.ts";
const dir = path.resolve(process.argv[2] ?? "artifacts/perc");
fs.mkdirSync(path.join(dir, "square-probe"), { recursive: true });
const source = fs.readFileSync(path.resolve(import.meta.dirname, "../dsp/perc.dsp"), "utf8").replace(/^process = .*;$/m, "process = square(freq) * gain * (1 + 1e-8 * gate) <: _, _;");
const file = path.join(dir, "square-probe/probe.dsp"); fs.writeFileSync(file, source);
await faust2wasmFiles(file, path.dirname(file), ["-ftz", "2"], true);
const code = { module: new WebAssembly.Module(fs.readFileSync(path.join(path.dirname(file), "dsp-module.wasm"))), meta: JSON.parse(fs.readFileSync(path.join(path.dirname(file), "dsp-meta.json"), "utf8")) };
const N = 16384, hzPerBin = SR / N;
function residual(x: Float32Array, fundamental: number) {
  const power = powerSpectrum(x, N);
  const allowed = new Set<number>([0, 1, 2, 3]);
  for (let k = fundamental; k < N / 2; k += 2 * fundamental) for (let d = -3; d <= 3; d++) allowed.add(k + d);
  let total = 0, outside = 0;
  for (let k = 1; k < power.length; k++) { total += power[k]!; if (!allowed.has(k)) outside += power[k]!; }
  return 10 * Math.log10(Math.max(1e-30, outside / total));
}
const results = [];
// Covers the bank's 51..3700 Hz range and a higher-frequency stress probe.
for (const bin of [19, 71, 173, 349, 683, 1259, 2389]) {
  const hz = bin * hzPerBin;
  const audio = renderProgram({ modules: { probe: code }, buffers: 1, output: 0,
    units: [{ kind: "instrument", key: "i", type: "probe", voices: 1, out: 0 }] }, 2 + N / SR,
    [...noteEvents([{ start: 0, duration: 10, velocity: 1 }]), { frame: 0, key: "i", param: "freq", value: hz }])[0]!.subarray(2 * SR);
  const naive = Float32Array.from({ length: N }, (_, i) => (i * bin / N) % 1 < 0.5 ? 1 : -1);
  const polyblepDb = residual(audio, bin), naiveDb = residual(naive, bin);
  const result = { hz, polyblepDb, naiveDb, reductionDb: naiveDb - polyblepDb };
  if (!Number.isFinite(result.reductionDb) || result.reductionDb < 10) throw new Error(`PolyBLEP suppression failed at ${hz} Hz`);
  results.push(result); console.log(JSON.stringify(result));
}
fs.writeFileSync(path.join(dir, "alias.json"), JSON.stringify({ method: "Actual compiled square(freq); 16384-point Hann, coherent frequencies; power outside ±3 bins around legal odd harmonics / total. After 2 s settling. Residual includes f32 phase error and window leakage. Whole-bank nonlinear intermodulation is absent because the six oscillators sum linearly.", results }, null, 2) + "\n");
