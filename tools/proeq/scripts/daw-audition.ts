// Deterministic engine export: starter groove with a painted master low-pass sweep.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Song } from "../../../packages/synth/src/index.ts";
import { exportSong } from "../../../packages/synth/src/node/export.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";

const s = psyTemplate(() => "2026-10-03T00:00:00Z");
s.id = "proeq-daw-audition";
s.title = "Pro EQ DAW sweep";
s.master.inserts.nodes.push({ id: "proeq", module: { id: "proeq", version: "0.1.0" }, state: { params: { b1_on: 1, b1_type: 3, b1_slope: 1, b1_freq: 18000, b1_q: Math.SQRT1_2 }, data: {} }, bypass: false });
s.shapes.push({ id: "sweep", lengthBeats: 16, clock: { kind: "blocks" }, layers: [{ id: "filter", points: [{ beat: 0, value: 0, curve: "linear" }, { beat: 16, value: 1, curve: "linear" }] }] });
s.patterns.push({ id: "filter", kind: "automation", name: "Filter opens", lengthBeats: 16, shape: "sweep" });
s.lanes.push({ id: "filter", name: "Pro EQ sweep", muted: false, blocks: [{ id: "sweep", pattern: "filter", start: 4, length: 16 }] });
s.connections.push({ id: "filter", source: { kind: "shape", ref: "sweep", layer: "filter", axis: "y" }, target: { kind: "insert", owner: "master", node: "proeq", param: "b1_freq" }, min: 300, max: 18000, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true });
const song = Song.parse(s);
const outDir = fileURLToPath(new URL("../artifacts/daw-audition/", import.meta.url));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(`${outDir}/song.json`, JSON.stringify(song, null, 2));
const result = await exportSong(song, { outDir, name: "proeq-daw-sweep", wav: true, to: 24, tailSeconds: .5 });
console.log(JSON.stringify({ files: result.files, seconds: result.seconds, warnings: result.warnings }, null, 2));
