// Pro Filter demo: the starter groove through node/export.ts with (1) a Clean 24 dB high-pass build-up on the master over bars 1 to 7, (2) a Ladder squelch on the
// Acid track in bars 9 to 12 (a cable from a one-1/16 shape), (3) a band-pass break on the master over bars 13 to 16 that opens at the end.
//   npx tsx apps/web/scripts/profilter-demo.ts [out.wav]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyCommands, Song } from "../../../packages/synth/src/index.ts";
import { exportSong } from "../../../packages/synth/src/node/export.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { psyTemplate } from "../src/pages/Synth/template.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? path.join(os.homedir(), "Downloads", "profilter-sweep.wav");
let song = psyTemplate();
song = applyCommands(song, addTrackCommands(song, "acid")!).song;
const acid = song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "acid")!;
const node = (id: string, params: Record<string, number>) => ({ id, module: { id: "profilter", version: "0.1.0" }, state: { params, data: {} }, bypass: false });
const raw = JSON.parse(JSON.stringify(song));
// The acid riff plays in bars 9 to 12 only (beats 32 to 48).
const riffLane = raw.lanes.find((l: { blocks: { pattern: string }[] }) => l.blocks.some((b) => b.pattern.startsWith("acid")));
riffLane.blocks[0].start = 32; riffLane.blocks[0].length = 16;
const limiterAt = raw.master.inserts.nodes.findIndex((n: { module: { id: string } }) => n.module.id === "limiter");
raw.master.inserts.nodes.splice(limiterAt < 0 ? raw.master.inserts.nodes.length : limiterAt, 0,
  node("hp", { character: 0, type: 1, slope: 1, cutoff: 20, reso: 0.35 }),
  node("bp", { character: 0, type: 2, slope: 1, cutoff: 1400, reso: 0.3, mix: 0 }));
const accent = raw.channels.find((c: { id: string }) => c.id === acid.id);
accent.inserts.nodes.push(node("squelch", { character: 1, type: 0, slope: 1, cutoff: 700, reso: 0.74, drive: 9, spread: 0.2 }));
raw.shapes = [
  { id: "buildup", lengthBeats: 28, clock: { kind: "blocks" }, layers: [{ id: "y", points: [{ beat: 0, value: 0 }, { beat: 28, value: 1 }] }] },
  { id: "step", lengthBeats: 0.25, clock: { kind: "song", mode: "loop", start: 0 }, layers: [{ id: "y", points: [{ beat: 0, value: 1 }, { beat: 0.25, value: 0.05 }] }] },
  { id: "tel", lengthBeats: 16, clock: { kind: "blocks" }, layers: [{ id: "y", points: [{ beat: 0, value: 1 }, { beat: 11, value: 1 }, { beat: 16, value: 0 }] }] },
];
raw.patterns.push({ id: "auto-up", kind: "automation", name: "Build-up", lengthBeats: 28, shape: "buildup" }, { id: "auto-tel", kind: "automation", name: "Telephone", lengthBeats: 16, shape: "tel" });
raw.lanes.push({ id: "auto", name: "Filter", blocks: [{ id: "up", pattern: "auto-up", start: 0, length: 28 }, { id: "tel", pattern: "auto-tel", start: 48, length: 16 }] });
raw.connections.push(
  { id: "c-hp", source: { kind: "shape", ref: "buildup", layer: "y", axis: "y" }, target: { kind: "insert", owner: "master", node: "hp", param: "cutoff" }, min: 20, max: 2500, curve: "exponential", mode: "set" },
  { id: "c-sq", source: { kind: "shape", ref: "step", layer: "y", axis: "y" }, target: { kind: "insert", owner: acid.id, node: "squelch", param: "cutoff" }, min: 250, max: 5200, curve: "exponential", mode: "set" },
  { id: "c-tel", source: { kind: "shape", ref: "tel", layer: "y", axis: "y" }, target: { kind: "insert", owner: "master", node: "bp", param: "mix" }, min: 0, max: 1, curve: "linear", mode: "set" },
);
raw.loop = { enabled: false, start: 0, end: 64 };
const demo = Song.parse(raw);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-demo-"));
const kit = path.join(here, "../public/kits/psy-starter");
const r = await exportSong(demo, { outDir: dir, name: "demo", wav: true, mp3: false, stems: false, midi: false, fromBar: 1, toBar: 16, tailSeconds: 1, resolveSample: (id) => (id.startsWith("kitwav-") ? fs.readFileSync(path.join(kit, `${id.slice(7)}.wav`)) : undefined) });
const wav = r.files.find((f) => f.kind === "wav")!.file;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync(path.isAbsolute(wav) ? wav : path.join(dir, wav), out);
console.log(`wrote ${out}: ${r.seconds.toFixed(1)} s, peak ${r.peakDb?.toFixed(1)} dBFS, true peak ${r.truePeakDb?.toFixed(1)} dBTP`, r.warnings);
