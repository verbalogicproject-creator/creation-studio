// CPU of stretched audio blocks (INV-008), in the terms of the transport's readout (P3.6): load = time spent rendering / audio time
// rendered, with the engine asked for 128-frame chunks as the render-ahead Worker does. One and four stretched blocks, tape for contrast.
// Prints numbers; they change with the machine and every build, so no test pins them. Run: node --import tsx scripts/measure-stretch.ts
import { compileSong, EngineCore, Song, songEvents, type SampleData } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, SECONDS = 20;
const take: SampleData = { rate: SR, channels: [0, 1].map((c) => Float32Array.from({ length: 30 * SR }, (_, k) => 0.3 * Math.sin((2 * Math.PI * (220 + 110 * c) * k) / SR) + 0.1 * Math.sin(k * 0.37 + c))) };

function load(blocks: number, mode: "tape" | "stretch"): number {
  const song = Song.parse({
    schemaVersion: 1, id: "m", title: "m", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "take", name: "Take", kind: "audio" }],
    patterns: Array.from({ length: blocks }, (_, i) => ({ id: `a${i}`, kind: "audio", name: "t", lengthBeats: 64, asset: { id: "t", provider: "test" }, loop: false, stretch: { sourceBpm: 100 + i * 7, semitones: i % 3 }, channel: "take" })),
    lanes: Array.from({ length: blocks }, (_, i) => ({ id: `L${i}`, blocks: [{ id: `b${i}`, pattern: `a${i}`, start: 0, length: 64, offset: 0 }] })),
  });
  for (const p of song.patterns) if (p.kind === "audio") (p.stretch as { mode?: string }).mode = mode;
  const c = compileSong(song, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples: { t: take } }, SR);
  const beats = (SECONDS * 120) / 60;
  for (let w = 0; w < beats; w++) core.push(songEvents(song, c, w, w + 1, SR));
  const out = [new Float32Array(128), new Float32Array(128)], frames = SECONDS * SR;
  for (let at = 0; at < 20 * 128; at += 128) core.render(at, 128, out, 0); // warm the JIT and the stretchers
  const t0 = performance.now();
  for (let at = 20 * 128; at < frames; at += 128) core.render(at, 128, out, 0);
  return (performance.now() - t0) / 1000 / ((frames - 20 * 128) / SR);
}

for (const [blocks, mode] of [[1, "tape"], [1, "stretch"], [4, "tape"], [4, "stretch"]] as const) {
  const runs = [load(blocks, mode), load(blocks, mode), load(blocks, mode)].sort((a, b) => a - b);
  console.log(`${blocks} ${mode} block${blocks > 1 ? "s" : ""}: load ${(runs[1]! * 100).toFixed(2)} % of one core (median of 3; min ${(runs[0]! * 100).toFixed(2)}, max ${(runs[2]! * 100).toFixed(2)})`);
}
