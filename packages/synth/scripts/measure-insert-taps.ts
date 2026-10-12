// INV-013, local render load measurement. No devices, network, samples or descriptor writes.
import { performance } from "node:perf_hooks";
import { RenderAhead, createShared, views, RING, load, createTapRing, Song } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const sr = 48000, seconds = 30, trials = 7;
const infos = installedModules(), modules = loadModules(["psybass", "proeq"]);
const node = (id: string, module: string, params: Record<string, number>) => ({ id, module: { id: module, version: "0.1.0" }, state: { params } });
const song = Song.parse({ schemaVersion: 1, id: "tap-cost", title: "Tap cost", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
  channels: [{ id: "c", name: "Synth", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { sustain: 1, cutoff: 8000 })] },
    inserts: { nodes: [node("eq", "proeq", { b1_on: 1, b1_freq: 1000, b1_gain: -12 })] } }],
  patterns: [{ id: "p", name: "P", kind: "midi", lengthBeats: 128, notes: { c: [{ id: "n", pitch: 45, start: 0, duration: 128, velocity: 1 }] } }],
  lanes: [{ id: "l", name: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 128 }] }] });
function run(taps: number) {
  const v = views(createShared(65536));
  const ra = new RenderAhead(v, { song, modules, infos, sampleRate: sr, chunk: 512 });
  if (taps) { ra.tap(0, "c/eq", "pre", createTapRing(v.cap * 2)); ra.tap(1, "c/eq", "post", createTapRing(v.cap * 2)); }
  // Accumulate the same chunk timing that P3.6 consumes, excluding waiting/UI/player and warming 2 s.
  let renderMs = 0, frames = 0;
  const record = ra.telemetry.record.bind(ra.telemetry);
  ra.telemetry.record = (now, ms, audioMs) => {
    record(now, ms, audioMs);
    if (load(v, RING.WRITTEN) > 2 * sr) { renderMs += ms; frames += audioMs * sr / 1000; }
  };
  while (load(v, RING.WRITTEN) < seconds * sr) {
    Atomics.store(v.counters, RING.READ, BigInt(load(v, RING.WRITTEN)));
    ra.step();
  }
  ra.tap(0, null, "pre"); ra.tap(1, null, "post");
  return renderMs / (frames * 1000 / sr) * 100;
}
run(0); run(2);
const pairs: { nonePercent: number; twoPercent: number; deltaPoints: number }[] = [];
const started = performance.now();
for (let i = 0; i < trials; i++) {
  let nonePercent: number, twoPercent: number;
  if (i % 2) { twoPercent = run(2); nonePercent = run(0); }
  else { nonePercent = run(0); twoPercent = run(2); }
  pairs.push({ nonePercent, twoPercent, deltaPoints: twoPercent - nonePercent });
}
const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
console.log(JSON.stringify({ node: process.version, sr, chunk: 512, seconds, warmupSeconds: 2, trials, wallSeconds: (performance.now() - started) / 1000,
  nonePercent: median(pairs.map((p) => p.nonePercent)), twoPercent: median(pairs.map((p) => p.twoPercent)), addedPercentagePoints: median(pairs.map((p) => p.deltaPoints)),
  scope: "P3.6 chunk render ms / audio ms: schedule + DSP + raw ring copy + meters + output ring; FFT is page-side and excluded. Local Node measurement, not a Chrome/phone result.", pairs }, null, 2));
