// Measure the actual Vite-built worklet in Node with inert Web Audio globals. Never opens a device.
import fs from "node:fs";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
const assets = new URL("../../../apps/web/dist/assets/", import.meta.url);
const file = fs.readdirSync(assets).find((file) => /^worklet-.*\.js$/.test(file));
if (!file) throw new Error("Run npm run build first");
let Processor: any, readings = 0;
const globals = {
  sampleRate: 48000,
  AudioWorkletProcessor: class { port = { onmessage: undefined, postMessage: (message: { type: string }) => { if (message.type === "readings") readings++; } }; },
  registerProcessor: (name: string, implementation: unknown) => { if (name !== "al3-ears") throw new Error("Unexpected processor"); Processor = implementation; },
};
vm.runInNewContext(fs.readFileSync(new URL(file, assets), "utf8"), globals);
const processor = new Processor(), sr = 48000, block = 128, count = Math.ceil(sr * 30 / block);
const left = new Float32Array(block), right = new Float32Array(block), output = [[new Float32Array(block)]], input = [[left, right]], times: number[] = [];
for (let b = 0; b < count + 4000; b++) {
  for (let i = 0; i < block; i++) { const n = b * block + i; const click = n % Math.round(sr * 60 / 145) < 100 ? 0.5 : 0; left[i] = 0.15 * Math.sin(2 * Math.PI * 220 * n / sr) + click; right[i] = left[i]!; }
  const start = performance.now(); processor.process(input, output); const ms = performance.now() - start;
  if (b >= 4000) times.push(ms);
}
const sorted = [...times].sort((a, b) => a - b), mean = times.reduce((s, ms) => s + ms, 0) / times.length;
console.log(JSON.stringify({ bundle: file, sampleRate: sr, framesPerBlock: block, blocks: times.length, meanMs: mean, p99Ms: sorted[Math.floor(times.length * 0.99)], maxMs: sorted.at(-1), meanQuantumPercent: 100 * mean / (1000 * block / sr), readings, note: "Actual built process() in Node; wall-clock proxy on this PC, includes DSP and reporting code but not Chrome port serialization or scheduling. No phone-core conversion." }, null, 2));
