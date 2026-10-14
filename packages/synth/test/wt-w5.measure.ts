// Manual PC measurement, deliberately outside Vitest: node --import tsx .../wt-w5.measure.ts
import { Song } from "../src/schema/song.ts";
import { installedModules } from "../src/node/faust.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { createShared, views, load, store, RING, FLAG, writeParam } from "../src/host/ring.ts";
import { factoryFrames, WT_SIZE } from "../src/engine/wt.ts";

for (const frameCount of [32, 256]) {
  const source = factoryFrames("analog"), samples = { imported: { sampleRate: 48000, channels: [Float32Array.from({ length: frameCount * WT_SIZE }, (_, i) => source[Math.floor(i / WT_SIZE) % source.length]![i % WT_SIZE]!)] } };
  const song = Song.parse({ schemaVersion: 2, id: "w5", title: "W5", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }], channels: [{ id: "wt", name: "WT", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.5.0" }, state: { params: { amp_sustain: 1, osc1_warp_amt: .7 }, data: { osc1Table: { kind: "asset", id: "imported" } } } }] } }] });
  const v = views(createShared(2048));
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 128);
  const ahead = new RenderAhead(v, { song, modules: {}, infos: installedModules(), sampleRate: 48000, chunk: 128, samples, floor: { minMs: 0, maxMs: 0 } });
  ahead.bind(0, "wt/inst", "osc1_warp"); ahead.note("wt/inst", [0x90, 60, 100]);
  for (let i = 0; i < 100; i++) { store(v, RING.READ, load(v, RING.WRITTEN)); ahead.step(); }
  writeParam(v, 0, 14);
  const times: number[] = [];
  for (let i = 0; i < 4000; i++) {
    store(v, RING.READ, load(v, RING.WRITTEN));
    const at = performance.now(); ahead.step(); times.push(performance.now() - at);
    if (i > 0 && !ahead.appliedValue("wt/inst", "preparing_warp")) break;
  }
  console.log(JSON.stringify({ frameCount, firstStepMs: times[0], worstStepMs: Math.max(...times), steps: times.length, totalMs: times.reduce((a, b) => a + b, 0), preparing: ahead.appliedValue("wt/inst", "preparing_warp") ?? "not found" }));
}
