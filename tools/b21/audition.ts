// A modulation block drives an XY control, which drives Acid cutoff and a Pro EQ band.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { applyCommands, Song } from "../../packages/synth/src/index.ts";
import { exportSong } from "../../packages/synth/src/node/export.ts";
import { psyTemplate } from "../../apps/web/src/pages/Synth/template.ts";
import { addTrackCommands } from "../../apps/web/src/pages/Synth/addtrack.ts";

const starter = psyTemplate(() => "2026-10-08T00:00:00Z");
const added = applyCommands(starter, addTrackCommands(starter, "acid")!);
if (added.problems.length) throw Error(JSON.stringify(added.problems));
const s = added.song;
s.id = "b21-audition"; s.title = "B21 engine-owned XY sweep";
const acid = s.channels.find(c => c.instrument?.nodes[0]?.module.id === "acid")!;
s.surface.controls.push({ id: "xy", name: "Recorded sweep", type: "xy", x: 0, y: 0, w: 2, h: 2, value: .5, value2: .5 });
s.master.inserts.nodes.push({ id: "proeq", module: { id: "proeq", version: "0.1.0" }, state: { params: { b1_on: 1, b1_type: 0, b1_freq: 1000, b1_gain: 0, b1_q: .7 }, data: {} }, bypass: false });
s.shapes.push({ id: "ride", lengthBeats: 16, clock: { kind: "blocks" }, layers: [{ id: "x", name: "Sweep", colour: "yellow", muted: false, points: [{ beat: 0, value: 0, curve: "linear" }, { beat: 8, value: 1, curve: "linear" }, { beat: 16, value: 0, curve: "linear" }] }] });
s.patterns.push({ id: "ride", kind: "automation", name: "Control ride", lengthBeats: 16, shape: "ride" });
s.lanes.push({ id: "ride", name: "Modulation", muted: false, blocks: [{ id: "ride", pattern: "ride", start: 4, length: 16, offset: 0, muted: false }] });
const connection = (id: string, source: unknown, target: unknown, min: number, max: number) => ({ id, source, target, min, max, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true });
s.connections.push(...Song.shape.connections.parse([
  connection("ride-x", { kind: "shape", ref: "ride", layer: "x", axis: "y" }, { kind: "control", ref: "xy" }, 0, 1),
  connection("acid", { kind: "control", ref: "xy" }, { kind: "instrument", channel: acid.id, param: "cutoff" }, 300, 2400),
  connection("eq", { kind: "control", ref: "xy" }, { kind: "insert", owner: "master", node: "proeq", param: "b1_freq" }, 300, 5000),
  connection("gain", { kind: "control", ref: "xy", axis: "y" }, { kind: "insert", owner: "master", node: "proeq", param: "b1_gain" }, -3, 3),
]));
const song = Song.parse(s);
const outDir = fileURLToPath(new URL("./artifacts/audition/", import.meta.url));
fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(`${outDir}/song.json`, JSON.stringify(song, null, 2));
const result = await exportSong(song, { outDir, name: "b21-xy-sweep", wav: true, to: 24, tailSeconds: .5 });
console.log(JSON.stringify({ files: result.files, seconds: result.seconds, warnings: result.warnings }, null, 2));
