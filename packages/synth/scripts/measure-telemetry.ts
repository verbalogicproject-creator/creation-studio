// CPU-only microbenchmark; no engine, network, audio device, or descriptor writes.
import { performance } from "node:perf_hooks";
import { RenderTelemetry } from "../src/host/telemetry.ts";
const iterations = 300_000;
const flags = new Int32Array(new SharedArrayBuffer(4));
const samples: number[] = [];
for (let trial = 0; trial < 8; trial++) {
  const telemetry = new RenderTelemetry();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    const before = performance.now();
    const after = performance.now();
    telemetry.record(after, after - before, 128 * 1000 / 48000);
    Atomics.store(flags, 0, Math.round(telemetry.load * 1_000_000));
  }
  if (trial) samples.push((performance.now() - start) * 1000 / iterations);
}
samples.sort((a, b) => a - b);
const us = samples[Math.floor(samples.length / 2)]!;
console.log(JSON.stringify({ node: process.version, iterations, trials: samples.length, medianMicrosecondsPerChunk: us, percentOfCoreAt128Frames48k: us * 375 / 10000, percentOfCoreAt512Frames48k: us * 93.75 / 10000, scope: "two clock reads, smoothing, peak deque, atomic load publication; excludes structured-clone posting and UI" }, null, 2));
