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
type Example = { name: string; params: Record<string, number>; tables?: WavetableData & Record<string, unknown>; pitches: number[]; chord?: boolean };
const examples: Example[] = [
  { name: "01-saw-lead", params: { filter_cutoff: 6500, amp_attack: 0.006, amp_decay: 0.25, amp_sustain: 0.65, level: -7 }, pitches: [69, 72, 76, 74, 72, 69, 67, 69] },
  { name: "02-moving-pad", params: { osc1_pos: 0.5, osc1_unison: 4, osc1_detune: 10, amp_attack: 0.8, amp_release: 1.2, amp_sustain: 0.8, lfo1_sync: 1, lfo1_beats: 8, ...matrix("lfo1", "osc1_pos", 0.45), level: -16 }, pitches: [60, 64, 67], chord: true },
  { name: "03-formant-bend-growl", tables: { osc1Table: table("formant-tenor"), osc2Table: table("growl-2") }, params: { osc1_warp: 1, osc1_warp_amt: 0.65, osc1_pos: 0.4, osc2_level: 0.15, lfo1_rate: 1.3, ...matrix("lfo1", "osc1_pos", 0.35), filter_mode: 4, filter_cutoff: 7000, filter_drive: 0.12, level: -9 }, pitches: [48, 48, 55, 51, 48, 60, 55, 48] },
  { name: "04-sync-lead", params: { osc1_warp: 2, osc1_warp_amt: 0.22, filter_cutoff: 7000, filter_resonance: 0.3, mod_attack: 0.01, mod_decay: 0.4, mod_sustain: 0, ...matrix("env2", "osc1_warp_amt", 0.18), level: -8 }, pitches: [69, 69, 72, 76, 74, 72, 67, 69] },
  { name: "05-sub-bass", params: { osc1_level: 0, sub_level: 0.8, sub_shape: 0, sub_octave: -1, filter_cutoff: 500, amp_attack: 0.005, amp_decay: 0.2, amp_sustain: 0.55, level: -11 }, pitches: [48, 48, 48, 55, 48, 48, 51, 48] },
  { name: "06-supersaw-chord", params: { osc1_unison: 8, osc1_detune: 23, osc1_spread: 1, osc2_level: 0.2, osc2_unison: 4, osc2_fine: 7, filter_cutoff: 11000, amp_attack: 0.15, amp_release: 0.8, amp_sustain: 0.8, level: -15 }, pitches: [60, 64, 67, 72], chord: true },
  { name: "07-w1-rolling-env3", params: { osc1_octave: -1, osc2_level: .16, osc2_octave: -1, sub_level: .38, filter_cutoff: 310, filter_resonance: .32, amp_attack: .002, amp_decay: .08, amp_sustain: .18, amp_release: .035, env3_attack: .001, env3_decay: .07, env3_sustain: 0, env3_release: .04, ...matrix("env3", "filter_cutoff", .42), mono: 1, level: -7 }, pitches: [45, 45, 45, 45, 48, 45, 43, 45] },
  { name: "08-w1-dive-env4", params: { osc1_pos: .32, osc1_warp: 2, osc1_warp_amt: .18, osc2_level: .11, filter_cutoff: 4400, amp_attack: .002, amp_decay: .23, amp_sustain: 0, amp_release: .18, env4_attack: .001, env4_decay: .11, env4_sustain: 0, env4_release: .08, env4_curve_d: -.35, ...matrix("env4", "osc1_semi", -.42), level: -10 }, pitches: [72, 76, 79, 84, 79, 76, 72, 67] },
  { name: "09-w1-serial-ladder", params: { osc1_pos: .48, osc1_unison: 3, osc1_detune: 13, osc1_spread: .72, osc2_level: .16, osc2_octave: -1, filter_mode: 0, filter_cutoff: 5200, filter_resonance: .23, filter2_mode: 5, filter2_cutoff: 3100, filter2_resonance: .48, filter2_drive: .16, filter_routing: 1, amp_attack: .008, amp_decay: .35, amp_sustain: .55, amp_release: .24, level: -11 }, pitches: [60, 64, 67, 72, 74, 72, 67, 64] },
  { name: "10-w2-drawn-wobble", tables: { osc1Table: table("growl-2"), osc2Table: table("analog"), lfo3Shape: { points: [{ beat: 0, value: .15, curve: "linear", tension: 0 }, { beat: .28, value: .95, curve: "equal-power", tension: .3 }, { beat: .52, value: .25, curve: "logarithmic", tension: -.2 }, { beat: 1, value: .15, curve: "linear", tension: 0 }] } }, params: { osc1_pos: .42, osc1_unison: 3, osc1_detune: 11, osc2_level: .14, filter_cutoff: 1200, filter_resonance: .34, amp_attack: .01, amp_release: .26, lfo3_shape: 5, lfo3_sync: 1, lfo3_beats: 2, lfo3_mode: 1, lfo3_smooth: 18, ...matrix("lfo3", "filter_cutoff", .55), level: -11 }, pitches: [45, 45, 48, 43, 45, 52, 48, 45] },
  { name: "11-w2-kick-drop", tables: { osc1Table: table("sine"), osc2Table: table("sine") }, params: { osc1_warp: 2, osc1_warp_amt: .08, osc2_level: 0, sub_level: .46, filter_cutoff: 3800, amp_attack: .001, amp_decay: .24, amp_sustain: 0, amp_release: .08, lfo4_shape: 2, lfo4_rate: 9, lfo4_mode: 2, lfo4_loop: 0, ...matrix("lfo4", "osc1_semi", -.42), level: -12 }, pitches: [45, 45, 45, 45, 45, 45, 45, 45] },
  { name: "12-w2-rise-pad", tables: { osc1Table: table("harmonic"), osc2Table: table("bell-partials") }, params: { osc1_pos: .58, osc1_unison: 5, osc1_detune: 14, osc1_spread: .82, osc2_level: .24, osc2_octave: 1, filter_cutoff: 2600, filter_resonance: .18, amp_attack: .55, amp_release: 1.4, amp_sustain: .78, lfo3_shape: 0, lfo3_sync: 1, lfo3_beats: 4, lfo3_mode: 1, lfo3_rise: 2.2, lfo3_delay: .4, ...matrix("lfo3", "filter_cutoff", .46), level: -17 }, pitches: [60, 64, 67], chord: true },
];
const facts: { name: string; peakDbFS: number; rmsDbFS: number; crestDb: number; seconds: number; frames: number }[] = [];
for (const example of examples) {
  const notes = example.pitches.map((pitch, i) => ({ id: `n${i}`, pitch, start: example.chord ? 0 : i, duration: example.chord ? 7.5 : 0.8, velocity: 0.85, slide: false }));
  const song = Song.parse({ schemaVersion: 1, id: "wt-audition", title: example.name, seed: 42, created: "2026-10-12", updated: "2026-10-12", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "wt", name: example.name, kind: "instrument", volDb: 0, instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.2.0" }, state: { params: example.params, data: example.tables ?? { osc1Table: table("analog"), osc2Table: table("analog") } } }] } }],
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
