// Audition files for task A5-synth (the Sample Synth): mono, 16-bit, 48 kHz, 4 bars at 145 BPM of a kick and a
// 1/16 psytrance melody (G minor pentatonic, some slides) played by the starter kit's `zap` and `rim` samples as
// chromatic instruments, tempo-synced envelope on, dry and with the delay send.
//   npx tsx packages/synth-dsp/scripts/audition-a5.ts     writes packages/synth-dsp/auditions/a5/*.wav
// The units run in the real engine core with the events the song transport sends (slides, `bpm`). The WAV files are not committed.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent, type Program, type Unit } from "../../synth/src/engine/core.ts";
import { loadModules, loadSamples } from "../../synth/src/node/index.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { BEAT, BPM, SAMPLE_RATE as SR, writeWav } from "./audition-lib.ts";

const BARS = 4;
const SECONDS = BARS * 4 * BEAT + 1.5;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a5");
mkdirSync(out, { recursive: true });

type Note = { start: number; duration: number; pitch: number; slide?: boolean }; // beats
const fr = (beats: number) => Math.round(beats * BEAT * SR);
const kickNotes: Note[] = psyPattern({ root: "G1", bars: BARS, style: "roll", idPrefix: "a" }).kick.map((n) => ({ start: n.start, duration: n.duration, pitch: 36 }));
// One bar of 16ths in G minor pentatonic (MIDI; null = rest, [pitch, true] = slides in); the last two bars go an octave up.
const bar: (number | [number, boolean] | null)[] = [67, null, 70, 67, 72, [70, true], 67, null, 74, 72, [70, true], 67, 65, null, 67, [62, true]];
const melody: Note[] = Array.from({ length: BARS }, (_, b) => bar.flatMap((x, i) => {
  if (x === null) return [];
  const [pitch, slide] = Array.isArray(x) ? x : [x, false];
  return [{ start: b * 4 + i * 0.25, duration: 0.25, pitch: pitch + (b >= 2 ? 12 : 0) - 12, slide }];
})).flat();

function events(key: string, notes: Note[]): EngineEvent[] {
  const ev: EngineEvent[] = [];
  notes.forEach((n, i) => {
    ev.push({ frame: fr(n.start), key, midi: [0x90, n.pitch, 105], ...(n.slide ? { slide: true } : {}) });
    const next = notes[i + 1];
    if (!(next?.slide && next.start - (n.start + n.duration) <= 0.25)) ev.push({ frame: fr(n.start + n.duration * 0.9), key, midi: [0x80, n.pitch, 0] });
  });
  return ev;
}

const samples = loadSamples(["kit:psy-starter/zap", "kit:psy-starter/rim"]);
function render(sample: string, params: Record<string, number>, delay: boolean): Float32Array {
  // buffers: 0 kick, 1 synth, 2 delay in, 3 delay out, 4 master
  const units: Unit[] = [
    { kind: "instrument", key: "k", type: "kick", voices: 2, out: 0 },
    { kind: "samplesynth", key: "s", type: "samplesynth", out: 1, sample, root: 60, loop: false },
    { kind: "clear", buf: 2 }, { kind: "clear", buf: 3 }, { kind: "clear", buf: 4 },
    { kind: "strip", key: "ks", in: 0, out: 4, gainDb: 0 },
    { kind: "strip", key: "ss", in: 1, out: 4, gainDb: -4 },
  ];
  if (delay) units.push(
    { kind: "strip", key: "send", in: 1, out: 2, gainDb: -8 },
    { kind: "effect", key: "d", type: "delay", in: [2], out: 3 },
    { kind: "strip", key: "ds", in: 3, out: 4, gainDb: -2 },
  );
  const program: Program = {
    modules: loadModules(["kick", ...(delay ? ["delay"] : [])]), buffers: 5, output: 4, samples, units,
    params: { k: {}, s: params, ...(delay ? { d: { sync: 4, feedback: 0.45, level: 0 } } : {}) },
  };
  const core = new EngineCore(program, SR);
  core.push([...events("k", kickNotes), ...events("s", melody), { frame: 0, key: "s", param: "bpm", value: BPM, rampFrames: 0 }, ...(delay ? [{ frame: 0, key: "d", param: "bpm", value: BPM, rampFrames: 0 }] : [])]);
  const o = [new Float32Array(Math.round(SECONDS * SR)), new Float32Array(Math.round(SECONDS * SR))];
  for (let at = 0; at < o[0]!.length; at += 512) core.render(at, Math.min(512, o[0]!.length - at), o, at);
  return o[0]!;
}

const files: string[] = [];
const write = (name: string, x: Float32Array) => {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0.89 ? 0.89 / peak : 1;
  writeWav(join(out, name), [x.map((v) => v * g)], "s16");
  files.push(name);
};

const common = { sync: 1, attack: 0.001, velocity: 0.6 };
const SOUNDS: Record<string, { sample: string; params: Record<string, number> }> = {
  zap: { sample: "kit:psy-starter/zap", params: { ...common, sync_decay: 0.5, sync_release: 0.25, sustain: 0.3, cutoff: 6000, reso: 0.25, glide: 0.05 } },
  rim: { sample: "kit:psy-starter/rim", params: { ...common, sync_decay: 0.4, sync_release: 0.2, sustain: 0.5, cutoff: 9000, reso: 0.2, tune: -12, glide: 0.05 } },
};
let n = 1;
for (const [name, s] of Object.entries(SOUNDS)) {
  write(`0${n++}-${name}-dry.wav`, render(s.sample, s.params, false));
  write(`0${n++}-${name}-delay.wav`, render(s.sample, s.params, true));
}
write("05-zap-sync-off.wav", render(SOUNDS.zap!.sample, { ...SOUNDS.zap!.params, sync: 0, release: 0.3, decay: 0.4 }, false));
console.log(`written to ${out}:\n${files.join("\n")}`);
