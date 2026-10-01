// Audition files for task A12 (Acid): one classic 16-step acid line at 130 BPM (slides, accents, octave jumps) through the module with
// one thing changed at a time, and a knob ride (cutoff and resonance swept over 8 bars).
//   node --import tsx packages/synth-dsp/scripts/audition-a12.ts      writes packages/synth-dsp/auditions/a12/*.wav (not committed)
// Rendered through the real graph compiler and engine (compileSong, songEvents, EngineCore). Mono, 16 bit, 48 kHz; every file
// has the same gain (the loudest peaks at 0.9), so the levels compare as they would in a mix.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 130;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a12");
mkdirSync(out, { recursive: true });

// [pitch, accent, slide]; 16 sixteenths, played twice per file bar pair. A riff on A1 (33) with octave jumps to A2 (45).
const STEPS: [number, number, number][] = [
  [33, 1, 0], [33, 0, 0], [45, 0, 0], [33, 0, 0], [36, 0, 1], [33, 0, 0], [45, 1, 0], [33, 0, 0],
  [33, 0, 0], [40, 0, 1], [43, 0, 0], [45, 1, 0], [33, 0, 0], [31, 0, 1], [33, 0, 0], [28, 1, 0],
];
const BASE = { cutoff: 350, reso: 0.7, env_mod: 0.55, decay: 0.4, accent: 0.7, drive: 0.15, wave: 0, level: -3 };

const infos = installedModules();
function song(params: Record<string, number>, bars: number) {
  const notes = Array.from({ length: bars }, (_, rep) => STEPS.map(([pitch, accent, slide], i) => ({ id: `n${rep}-${i}`, pitch, start: rep * 4 + i * 0.25, duration: 0.2, velocity: 0.8, slide: !!slide, accent: !!accent }))).flat();
  return Song.parse({
    schemaVersion: 1, id: "a12", title: "A12", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [{ id: "acid", name: "Acid", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "acid", version: "0.1.0" }, state: { params } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4 * bars, notes: { acid: notes } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 * bars }] }],
  });
}
function render(params: Record<string, number>, bars: number, ride?: (frame: number, seconds: number) => Record<string, number>): Float32Array {
  const s = song({ ...BASE, ...params }, bars), c = compileSong(s, infos);
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const beats = 4 * bars, tail = 1.2, frames = Math.round(((beats * 60) / BPM + tail) * SR);
  for (let w = 0; w < beats + 3; w++) core.push(songEvents(s, c, w, w + 1, SR));
  if (ride) {
    const ev: EngineEvent[] = [];
    for (let f = 0; f < frames; f += 480) for (const [param, value] of Object.entries(ride(f, f / SR))) ev.push({ frame: f, key: "acid/inst", param, value });
    core.push(ev);
  }
  const buf = [new Float32Array(512), new Float32Array(512)], all = new Float32Array(frames);
  for (let at = 0; at < frames; ) { const n = Math.min(512, frames - at); core.render(at, n, buf); all.set(buf[0]!.subarray(0, n), at); at += n; }
  return all;
}

const files: { name: string; x: Float32Array }[] = [];
const add = (name: string, params: Record<string, number>, bars = 4, ride?: Parameters<typeof render>[2]) => files.push({ name, x: render(params, bars, ride) });
add("01-saw.wav", { wave: 0 });
add("01-square.wav", { wave: 1 });
for (const [n, r] of [["low", 0.2], ["mid", 0.6], ["high", 0.95]] as const) add(`02-reso-${n}.wav`, { reso: r });
for (const [n, e] of [["low", 0.2], ["high", 0.9]] as const) add(`03-env-mod-${n}.wav`, { env_mod: e });
for (const [n, d] of [["short", 0.2], ["long", 1.6]] as const) add(`04-decay-${n}.wav`, { decay: d });
for (const a of [0, 0.5, 1]) add(`05-accent-${a}.wav`, { accent: a });
for (const d of [0, 0.5, 1]) add(`06-drive-${d}.wav`, { drive: d });
// The acid gesture: cutoff opens from 150 Hz to 2.5 kHz and back over 8 bars (exponential), resonance breathes 0.45 to 0.95 twice.
const total = (8 * 4 * 60) / BPM;
add("07-knob-ride-8-bars.wav", {}, 8, (_f, t) => {
  const u = Math.min(1, t / total), tri = 1 - Math.abs(2 * u - 1);
  return { cutoff: 150 * (2500 / 150) ** tri, reso: 0.7 + 0.25 * Math.sin(4 * Math.PI * u) };
});

const top = Math.max(...files.map((f) => peak(f.x))), g = top > 0 ? 0.9 / top : 1;
for (const f of files) writeWav(join(out, f.name), [f.x.map((v) => v * g)], "s16");
console.log(`global gain ${g.toFixed(3)} (loudest peak ${top.toFixed(2)}); ${files.length} files in ${out}`);
console.log(files.map((f) => f.name).join("\n"));
