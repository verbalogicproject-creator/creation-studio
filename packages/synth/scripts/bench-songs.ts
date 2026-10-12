// DK2 C: the whole-song benchmark. Renders every song in a folder (a read-only copy of the data folder's songs) through the graph engine in
// 128-frame blocks, as shared monitoring does, and prints the time per block against the 2.667 ms quantum: mean, p99 and max, per song and
// over all songs. Library samples that are not built-in kit sounds are left silent (their decoding is not engine cost).
//   node --import tsx packages/synth/scripts/bench-songs.ts <songs folder> [seconds per song]
import fs from "node:fs";
import path from "node:path";
import { compileSong, sampleAssets } from "../src/engine/compile.ts";
import { EngineCore } from "../src/engine/core.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules, loadModules, loadSamples } from "../src/node/faust.ts";
import { Song } from "../src/schema/song.ts";
import { unroll } from "../src/unroll.ts";

const [dir, secondsArg] = process.argv.slice(2);
if (!dir) throw new Error("usage: bench-songs.ts <songs folder> [seconds per song]");
const SR = 48000, Q = 128, quantumMs = (Q / SR) * 1000, seconds = Number(secondsArg ?? 30);
const infos = installedModules();
const stats = (t: number[]) => { const s = [...t].sort((a, b) => a - b); return { mean: t.reduce((a, b) => a + b, 0) / t.length, p99: s[Math.floor(s.length * 0.99)]!, max: s[s.length - 1]! }; };
const all: number[] = [], rows: string[] = [];
for (const f of fs.readdirSync(dir).filter((x) => /^song-[0-9a-f]+\.json$/.test(x)).sort()) {
  const song = Song.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  let compiled;
  try { compiled = compileSong(song, infos); } catch (e) { rows.push(`${f}  skipped: ${(e as Error).message}`); continue; }
  const kit = sampleAssets(song).filter((id) => id.startsWith("kit:"));
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(kit) }, SR);
  const unrolled = unroll(song), lengthBeats = Math.max(4, ...song.lanes.flatMap((l) => l.blocks.map((b) => b.start + b.length)));
  core.push(songEvents(song, compiled, 0, lengthBeats, SR, unrolled));
  const out = [new Float32Array(Q), new Float32Array(Q)], times: number[] = [];
  const blocks = Math.round((seconds * SR) / Q);
  for (let b = 0; b < blocks; b++) {
    const t0 = performance.now();
    core.render(b * Q, Q, out);
    if (b >= 200) times.push(performance.now() - t0); // after a warm-up
  }
  const s = stats(times);
  all.push(...times);
  rows.push(`${f}  ${song.channels.length} ch, ${song.buses.length} buses, ${compiled.program.units.length} units: mean ${s.mean.toFixed(3)} ms (${((s.mean / quantumMs) * 100).toFixed(1)} %), p99 ${s.p99.toFixed(3)} ms (${((s.p99 / quantumMs) * 100).toFixed(1)} %), max ${s.max.toFixed(3)} ms`);
}
const s = stats(all);
console.log(rows.join("\n"));
console.log(`\nAll songs, ${all.length} blocks: mean ${s.mean.toFixed(3)} ms (${((s.mean / quantumMs) * 100).toFixed(1)} % of the quantum), p99 ${s.p99.toFixed(3)} ms (${((s.p99 / quantumMs) * 100).toFixed(1)} %), max ${s.max.toFixed(3)} ms`);
