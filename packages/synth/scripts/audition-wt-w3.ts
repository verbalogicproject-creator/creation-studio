// Solo W3 engine auditions, measured before listening; no normalization.
// node --import tsx packages/synth/scripts/audition-wt-w3.ts /tmp/wt-w3-audition
// Coordinator delivery: use ~/Downloads/wt-w3 after review (worker cannot write there).
import fs from "node:fs";
import path from "node:path";
import { decodeWav, Song, WT_MOD_SOURCES, WT_MOD_TARGETS } from "../src/index.ts";
import { renderSongToFile } from "../src/node/render.ts";
const dir = process.argv[2];
if (!dir) throw new Error("Give an output directory.");
fs.mkdirSync(dir, { recursive: true });
const table = { kind: "factory", id: "analog" };
const route = (slot: number, source: typeof WT_MOD_SOURCES[number], target: string, depth: number, curve = 0) => ({ [`mod${slot}_source`]: WT_MOD_SOURCES.indexOf(source), [`mod${slot}_target`]: WT_MOD_TARGETS.indexOf(target), [`mod${slot}_depth`]: depth, [`mod${slot}_curve`]: curve, [`mod${slot}_bipolar`]: 0 });
const sounds = ["wt-w3-macro-bright", "wt-w3-velocity-curve"].map((id) => JSON.parse(fs.readFileSync(path.join("apps/web/public/sounds/wavetable", id + ".json"), "utf8")));
const examples = [
  ...sounds.map((sound) => ({ name: sound.id, params: sound.params as Record<string, number>, data: sound.data, macro: sound.id.includes("macro") })),
  ...[0, .6].map((curve) => ({ name: `wt-w3-velocity-level-${curve}`, params: { level: -32, velocity: 0, amp_attack: .005, amp_release: .06, amp_sustain: .8, filter_cutoff: 14000, ...route(1, "velocity", "level", .32, curve) }, data: { osc1Table: table, osc2Table: table }, macro: false })),
];
const facts: { name: string; peakDbFS: number; rmsDbFS: number; finite: boolean; frames: number }[] = [];
const decoded: Float32Array[][] = [];
for (const example of examples) {
  const notes = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, pitch: [60, 64, 67, 72][i % 4]!, start: i, duration: .72, velocity: [.2, .4, .65, 1][i % 4]!, slide: false }));
  const song = Song.parse({ schemaVersion: 1, id: "wt-w3-audition", title: example.name, seed: 42, created: "2026-10-13", updated: "2026-10-13", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "wt", name: example.name, kind: "instrument", volDb: 0, instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.4.0" }, state: { params: example.params, data: example.data } }] } }],
    patterns: [{ id: "p", name: example.name, kind: "midi", lengthBeats: 8, notes: { wt: notes } }], lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: 8 }] }],
    ...(example.macro ? { surface: { controls: [{ id: "brightness", type: "slider", x: 0, y: 0, value: 0 }] }, shapes: [{ id: "ride", name: "Brightness ride", lengthBeats: 8, mode: "once", clock: { kind: "song" }, layers: [{ id: "curve", name: "Ride", points: [{ beat: 0, value: 0 }, { beat: 8, value: 1 }] }] }], connections: [{ id: "macro-ride", source: { kind: "shape", ref: "ride", layer: "curve" }, target: { kind: "instrument", channel: "wt", param: "macro5" }, mode: "set", min: 0, max: 1 }] } : {}) });
  const file = path.join(dir, example.name + ".wav"); renderSongToFile(song, file, { sampleRate: 48000, tailSeconds: .5, format: "f32" });
  fs.writeFileSync(path.join(dir, example.name + ".song.json"), JSON.stringify(song, null, 2) + "\n");
  const wav = decodeWav(fs.readFileSync(file)); decoded.push(wav.channels);
  let peak = 0, sum = 0, n = 0;
  for (const channel of wav.channels) for (const x of channel) { if (!Number.isFinite(x)) throw new Error(`Nonfinite ${example.name}`); peak = Math.max(peak, Math.abs(x)); sum += x * x; n++; }
  if (peak >= 1) throw new Error(`Clipping ${example.name}`);
  const fact = { name: example.name, peakDbFS: 20 * Math.log10(peak), rmsDbFS: 10 * Math.log10(sum / n), finite: true, frames: wav.channels[0]!.length }; facts.push(fact); console.log(fact);
}
const a = decoded[2]!, b = decoded[3]!; let difference = 0, samples = 0;
for (let channel = 0; channel < a.length; channel++) for (let i = 0; i < a[channel]!.length; i++) { const d = a[channel]![i]! - b[channel]![i]!; difference += d * d; samples++; }
const comparison = { curve0vs06: { differenceRmsDbFS: 10 * Math.log10(difference / samples), rmsChangeDb: facts[3]!.rmsDbFS - facts[2]!.rmsDbFS, peakChangeDb: facts[3]!.peakDbFS - facts[2]!.peakDbFS } };
fs.writeFileSync(path.join(dir, "measurements.json"), JSON.stringify({ facts, comparison }, null, 2) + "\n"); console.log(comparison);
