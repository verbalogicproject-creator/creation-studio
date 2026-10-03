import { readFile, writeFile, mkdir } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { cpus, arch, platform } from "node:os";
import { WasmEQ } from "../src/wasm.mjs";
import { defaults, parameters } from "../src/model.mjs";
import { spectrum, testSignal } from "../src/analysis.mjs";
const root = new URL("../", import.meta.url);
const module = new WebAssembly.Module(await readFile(new URL("dist/proeq/dsp-module-shared.wasm", root)));
const meta = JSON.parse(await readFile(new URL("dist/proeq/dsp-meta.json", root)));
const sr = 48000, seconds = Number(process.env.PROEQ_BENCH_SECONDS ?? 3), total = Math.round(sr * seconds);
const [left, right] = testSignal("stereo", sr, 1), inputL = left.subarray(0, 128), inputR = right.subarray(0, 128);
const configs = {
  neutral: defaults(),
  eightBells: { ...defaults(), bands: defaults().bands.map((b, i) => ({ ...b, used: true, on: true, freq: 80 * 1.9 ** i, gain: i % 2 ? -3 : 3 })) },
  eightCuts: { ...defaults(), bands: defaults().bands.map((b, i) => ({ ...b, used: true, on: true, type: i % 2 ? 3 : 4, freq: 1000, slope: 5 })) },
};
const results = {};
for (const [name, state] of Object.entries(configs)) {
  const eq = new WasmEQ(module, meta, sr, 128); eq.set(parameters(state));
  for (let i = 0; i < 1000; i++) eq.compute(inputL, inputR);
  const runs = [];
  for (let run = 0; run < 5; run++) {
    const start = performance.now(); for (let at = 0; at < total; at += 128) eq.compute(inputL, inputR);
    runs.push((performance.now() - start) / (total / sr * 1000) * 100);
  }
  results[name] = { percentOfCore: [...runs].sort((a, b) => a - b)[2], runs };
  console.log(`${name}: ${results[name].percentOfCore.toFixed(2)}% of one core; ${runs.map(n => n.toFixed(2)).join(", ")}`);
}
const samples = Float32Array.from({ length: 4096 }, (_, i) => .2 * Math.sin(i));
const start = performance.now(); for (let i = 0; i < 100; i++) spectrum(samples, samples, 0);
results.analyzer = { millisecondsPerStereoFFT: (performance.now() - start) / 100, fftSize: 4096 };
const report = { measuredAt: new Date().toISOString(), platform: platform(), arch: arch(), cpu: cpus()[0]?.model, sourceHash: JSON.parse(await readFile(new URL("dist/proeq/descriptor.json", root))).sourceHash, sampleRate: sr, block: 128, audioSecondsPerRun: seconds, results };
await mkdir(new URL("artifacts/", root), { recursive: true });
await writeFile(new URL("artifacts/benchmark.json", root), JSON.stringify(report, null, 2));
const descPath = new URL("dist/proeq/descriptor.json", root), desc = JSON.parse(await readFile(descPath));
desc.cpu = { ...results.eightBells, per: "stereo eight-band instance", sampleRate: sr, block: 128, environment: report.cpu };
await writeFile(descPath, JSON.stringify(desc, null, 2));
