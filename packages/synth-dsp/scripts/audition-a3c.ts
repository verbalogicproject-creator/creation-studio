// Audition files for task A3c (the Lite Synth): a 4-bar psytrance chord stab pattern (off-beat stabs, saw + pulse), a lead line with
// the tempo-locked envelope and an LFO to pitch (vibrato), and a pad with a slow LFO to cutoff; each dry and through the delay send.
//   npx tsx packages/synth-dsp/scripts/audition-a3c.ts      writes packages/synth-dsp/auditions/a3c/*.wav (stereo)
// Rendered through the real graph compiler and engine, like audition-a3b.ts. The WAV files are not committed.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145, BARS = 4;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a3c");
mkdirSync(out, { recursive: true });

type Note = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean };
const n = (id: string, pitch: number, start: number, duration: number, velocity = 0.9, slide = false): Note => ({ id, pitch, start, duration, velocity, slide });

// Chords per bar (Am, F, C, G, as roots of the bass line's key area).
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
/** Off-beat stabs: the "and" of every beat, a sixteenth long. */
const stabs = (): Note[] => CHORDS.flatMap((c, bar) => [0, 1, 2, 3].flatMap((beat) => c.map((p, i) => n(`s${bar}${beat}${i}`, p, bar * 4 + beat + 0.5, 0.22))));
/** A 16th-note lead line, slides on some notes. */
const lead = (): Note[] => {
  const line = [69, 72, 76, 72, 69, 72, 79, 76];
  return Array.from({ length: BARS * 8 }, (_, i) => n(`l${i}`, line[i % 8]! + (Math.floor(i / 16) % 2 === 1 ? -2 : 0), i * 0.5, 0.45, 0.9, i % 8 === 6));
};
/** Four whole-bar chords. */
const pad = (): Note[] => CHORDS.flatMap((c, bar) => c.map((p, i) => n(`p${bar}${i}`, p - 12, bar * 4, 3.9, 0.8)));

const STAB = { osc1_wave: 0, osc2_wave: 1, pulse_width: 0.35, osc2_detune: 9, osc_mix: 0.5, cutoff: 900, reso: 0.35, env_amount: 4200, fenv_decay: 0.12, fenv_sustain: 0, attack: 0.002, decay: 0.16, sustain: 0, release: 0.06, key_track: 0.4, pan_spread: 0.5, level: -8 };
const LEAD = { osc1_wave: 0, osc2_wave: 0, osc2_detune: 12, osc_mix: 0.5, sub: 0.3, cutoff: 2400, reso: 0.3, env_amount: 2500, fenv_decay: 0.14, fenv_sustain: 0.2, sync: 1, sync_decay: 0.6, sync_release: 0.2, lfo_target: 1, lfo_shape: 0, lfo_rate: 5.5, lfo_amount: 0.25, lfo_retrig: 1, glide: 0.07, pan_spread: 0.2, level: -9 };
const PAD = { osc1_wave: 0, osc2_wave: 2, osc2_detune: 14, osc_mix: 0.5, cutoff: 500, reso: 0.25, env_amount: 0, key_track: 0.5, attack: 0.8, decay: 1, sustain: 0.85, release: 1.2, lfo_target: 0, lfo_shape: 1, lfo_rate: 0.25, lfo_amount: 0.6, lfo_retrig: 0, pan_spread: 0.9, level: -10 };

function build(notes: Note[], params: Record<string, number>, delay: boolean) {
  const p = psyPattern({ idPrefix: "p", bars: BARS });
  return Song.parse({
    schemaVersion: 1, id: "a3c", title: "A3c", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.2.0" } }] }, volDb: -2 },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.2.0" } }] }, volDb: -5, duckFrom: { channel: "kick", depthDb: 3 } },
      { id: "lite", name: "Lite", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "litesynth", version: "0.1.0" }, state: { params } }] }, volDb: -3, sends: delay ? [{ bus: "echo", levelDb: -5 }] : [] },
    ],
    buses: delay ? [{ id: "echo", name: "Delay", kind: "return", inserts: { nodes: [{ id: "d", module: { id: "delay", version: "0.1.0" }, state: { params: { sync: 4, feedback: 0.5, pingpong: 1, fb_lowpass: 5000, fb_highpass: 200 } } }] } }] : [],
    master: { inserts: { nodes: [] } },
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: BARS * 4, notes: { kick: p.kick, bass: p.bass, lite: notes } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: BARS * 4 }] }],
  });
}

function render(song: Song, tail: number): Float32Array[] {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  const beats = BARS * 4;
  for (let w = 0; w < beats + Math.ceil((tail * BPM) / 60); w++) core.push(songEvents(song, compiled, w, w + 1, SR));
  const skip = compiled.latency, frames = Math.round((beats * 60 / BPM + tail) * SR);
  const o = [new Float32Array(frames + skip), new Float32Array(frames + skip)];
  for (let at = 0; at < frames + skip; at += 512) core.render(at, Math.min(512, frames + skip - at), o, at);
  return o.map((c) => c.subarray(skip));
}

const files: string[] = [];
for (const [name, notes, params] of [["stab", stabs(), STAB], ["lead", lead(), LEAD], ["pad", pad(), PAD]] as const) {
  for (const delay of [false, true]) {
    const ch = render(build([...notes], params, delay), delay ? 2 : 0.5);
    const pk = Math.max(peak(ch[0]!), peak(ch[1]!)), g = pk > 0.9 ? 0.9 / pk : 1;
    const file = `${name}-${delay ? "delay" : "dry"}.wav`;
    writeWav(join(out, file), ch.map((c) => c.map((v) => v * g)), "s16");
    files.push(file);
  }
}
console.log(`written to ${out}:\n${files.join("\n")}`);
