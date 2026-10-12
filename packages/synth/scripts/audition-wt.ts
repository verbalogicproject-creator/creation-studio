// Six solo engine renders, no post-render normalization. Level facts come from
// the float32 WAVs, so the coordinator can compare and listen to the same audio.
// node --import tsx packages/synth/scripts/audition-wt.ts auditions/
import fs from "node:fs";
import path from "node:path";
import { decodeWav, Song } from "../src/index.ts";
import { renderSongToFile } from "../src/node/render.ts";
import { WT_MOD_SOURCES, WT_MOD_TARGETS, type WavetableData } from "../src/engine/wavetable.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Give an output folder: node --import tsx packages/synth/scripts/audition-wt.ts auditions/");
fs.mkdirSync(dir, { recursive: true });
const table = (id: string) => ({ kind: "factory" as const, id });
const matrix = (source: typeof WT_MOD_SOURCES[number], target: string, depth: number) => ({ mod1_source: WT_MOD_SOURCES.indexOf(source), mod1_target: WT_MOD_TARGETS.indexOf(target), mod1_depth: depth });
type Example = { name: string; params: Record<string, number>; tables?: WavetableData; pitches: number[]; chord?: boolean };
const examples: Example[] = [
  { name: "01-saw-lead", params: { filter_cutoff: 6500, amp_attack: 0.006, amp_decay: 0.25, amp_sustain: 0.65, level: -7 }, pitches: [69, 72, 76, 74, 72, 69, 67, 69] },
  { name: "02-moving-pad", params: { osc1_pos: 0.5, osc1_unison: 4, osc1_detune: 10, amp_attack: 0.8, amp_release: 1.2, amp_sustain: 0.8, lfo1_sync: 1, lfo1_beats: 8, ...matrix("lfo1", "osc1_pos", 0.45), level: -16 }, pitches: [60, 64, 67], chord: true },
  { name: "03-formant-bend-growl", tables: { osc1Table: table("formant-tenor"), osc2Table: table("growl-2") }, params: { osc1_warp: 1, osc1_warp_amt: 0.65, osc1_pos: 0.4, osc2_level: 0.15, lfo1_rate: 1.3, ...matrix("lfo1", "osc1_pos", 0.35), filter_mode: 4, filter_cutoff: 7000, filter_drive: 0.12, level: -9 }, pitches: [48, 48, 55, 51, 48, 60, 55, 48] },
  { name: "04-sync-lead", params: { osc1_warp: 2, osc1_warp_amt: 0.22, filter_cutoff: 7000, filter_resonance: 0.3, mod_attack: 0.01, mod_decay: 0.4, mod_sustain: 0, ...matrix("env2", "osc1_warp_amt", 0.18), level: -8 }, pitches: [69, 69, 72, 76, 74, 72, 67, 69] },
  { name: "05-sub-bass", params: { osc1_level: 0, sub_level: 0.8, sub_shape: 0, sub_octave: -1, filter_cutoff: 500, amp_attack: 0.005, amp_decay: 0.2, amp_sustain: 0.55, level: -11 }, pitches: [48, 48, 48, 55, 48, 48, 51, 48] },
  { name: "06-supersaw-chord", params: { osc1_unison: 8, osc1_detune: 23, osc1_spread: 1, osc2_level: 0.2, osc2_unison: 4, osc2_fine: 7, filter_cutoff: 11000, amp_attack: 0.15, amp_release: 0.8, amp_sustain: 0.8, level: -15 }, pitches: [60, 64, 67, 72], chord: true },
];
const facts: { name: string; peakDbFS: number; rmsDbFS: number; crestDb: number; seconds: number; frames: number }[] = [];
for (const example of examples) {
  const notes = example.pitches.map((pitch, i) => ({ id: `n${i}`, pitch, start: example.chord ? 0 : i, duration: example.chord ? 7.5 : 0.8, velocity: 0.85, slide: false }));
  const song = Song.parse({ schemaVersion: 1, id: "wt-audition", title: example.name, seed: 42, created: "2026-10-12", updated: "2026-10-12", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "wt", name: example.name, kind: "instrument", volDb: 0, instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.1.0" }, state: { params: example.params, data: example.tables ?? { osc1Table: table("analog"), osc2Table: table("analog") } } }] } }],
    patterns: [{ id: "p", name: example.name, kind: "midi", lengthBeats: 8, notes: { wt: notes } }], lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 8 }] }] });
  const file = path.join(dir, example.name + ".wav");
  renderSongToFile(song, file, { sampleRate: 48000, tailSeconds: 1.5, format: "f32" });
  fs.writeFileSync(path.join(dir, example.name + ".song.json"), JSON.stringify(song, null, 2) + "\n");
  const audio = decodeWav(fs.readFileSync(file)); let peak = 0, sum = 0, count = 0;
  for (const channel of audio.channels) for (const x of channel) { if (!Number.isFinite(x)) throw new Error(`${example.name}: non-finite output`); peak = Math.max(peak, Math.abs(x)); sum += x * x; count++; }
  if (peak >= 1) throw new Error(`${example.name}: clips (${peak})`);
  const peakDbFS = 20 * Math.log10(peak), rmsDbFS = 10 * Math.log10(sum / count), frames = audio.channels[0].length;
  facts.push({ name: example.name, peakDbFS, rmsDbFS, crestDb: peakDbFS - rmsDbFS, seconds: frames / audio.rate, frames });
  console.log(`${example.name}: peak ${peakDbFS.toFixed(2)} dBFS, RMS ${rmsDbFS.toFixed(2)} dBFS`);
}
fs.writeFileSync(path.join(dir, "levels.json"), JSON.stringify(facts, null, 2) + "\n");
