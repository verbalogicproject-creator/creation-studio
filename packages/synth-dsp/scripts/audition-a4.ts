// Audition files for task A4-sync (the tempo-locked Psy Bass envelope): mono, 16-bit, 48 kHz, 4 bars at
// 145 BPM of a kick and a rolling 1/16 bass, for listening on the phone.
//   npx tsx packages/synth-dsp/scripts/audition-a4.ts     writes packages/synth-dsp/auditions/a4/*.wav
// The modules run in the real engine core, so slides use the same `slide` events the song transport sends
// and the bass gets `bpm` the way songEvents sends it. The WAV files are not committed (see the README).
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent, type Program } from "../../synth/src/engine/core.ts";
import { loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { BEAT, BPM, SAMPLE_RATE as SR, writeWav } from "./audition-lib.ts";

const BARS = 4;
const SECONDS = BARS * 4 * BEAT + 0.5;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a4");
mkdirSync(out, { recursive: true });

type Note = { start: number; duration: number; pitch: number; slide?: boolean }; // beats
const fr = (beats: number) => Math.round(beats * BEAT * SR);
const pat = psyPattern({ root: "G1", bars: BARS, style: "roll", idPrefix: "a" });
const kickNotes: Note[] = pat.kick.map((n) => ({ start: n.start, duration: n.duration, pitch: 36 }));
const bassNotes: Note[] = pat.bass.map((n) => ({ start: n.start, duration: n.duration, pitch: n.pitch }));
// The 303 line from the A3a audition: slides on some 16ths.
const line: [number, boolean][] = [[31, false], [31, false], [43, true], [31, true], [34, false], [46, true], [43, false], [31, true], [38, false], [38, false], [50, true], [43, true], [31, false], [34, true], [31, true], [43, false]];
const slideNotes: Note[] = Array.from({ length: BARS }, (_, bar) => line.map(([pitch, slide], i) => ({ start: bar * 4 + i * 0.25, duration: 0.25 * 0.9, pitch, slide }))).flat();

function events(key: string, notes: Note[]): EngineEvent[] {
  const ev: EngineEvent[] = [];
  notes.forEach((n, i) => {
    ev.push({ frame: fr(n.start), key, midi: [0x90, n.pitch, 105], ...(n.slide ? { slide: true } : {}) });
    const next = notes[i + 1];
    if (!(next?.slide && next.start - (n.start + n.duration) <= 0.25)) ev.push({ frame: fr(n.start + n.duration), key, midi: [0x80, n.pitch, 0] });
  });
  return ev;
}

function render(bass: { notes: Note[]; params: Record<string, number> }): Float32Array {
  const program: Program = {
    modules: loadModules(["kick", "psybass"]), buffers: 3, output: 2,
    units: [
      { kind: "instrument", key: "k", type: "kick", voices: 2, out: 0 },
      { kind: "instrument", key: "b", type: "psybass", voices: 4, out: 1 },
      { kind: "clear", buf: 2 },
      { kind: "strip", key: "ks", in: 0, out: 2, gainDb: 0 },
      { kind: "strip", key: "bs", in: 1, out: 2, gainDb: -3 },
    ],
    params: { k: {}, b: bass.params },
  };
  const core = new EngineCore(program, SR);
  core.push([...events("k", kickNotes), ...events("b", bass.notes), { frame: 0, key: "b", param: "bpm", value: BPM, rampFrames: 0 }]);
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

// The three slopes: hold 25 ms on all of them; what differs is how the rest of the step is shared.
const common = { sync: 1, hold: 0.025, attack: 0.001, reso: 0.4 };
const SLOPES: Record<string, Record<string, number>> = {
  punchy: { ...common, sync_decay: 0.25, sync_release: 0.1, sustain: 0.1, cutoff: 200, env_amount: 3200, fenv_hold: 0.02, filter_decay: 0.04 },
  rolling: { ...common, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, fenv_hold: 0.02, filter_decay: 0.09 },
  round: { ...common, sync_decay: 0.7, sync_release: 0.3, sustain: 0.65, cutoff: 300, env_amount: 1300, fenv_hold: 0.02, filter_decay: 0.2 },
};
let n = 1;
for (const [name, p] of Object.entries(SLOPES)) {
  for (const link of [1, 0]) write(`0${n}-${name}-link-${link ? "on" : "off"}.wav`, render({ notes: bassNotes, params: { ...p, env_link: link } }));
  n++;
}
write("04-rolling-with-slides.wav", render({ notes: slideNotes, params: { ...SLOPES.rolling!, env_link: 1, slide_time: 0.06 } }));
write("05-rolling-with-slides-link-off.wav", render({ notes: slideNotes, params: { ...SLOPES.rolling!, env_link: 0, slide_time: 0.06 } }));
write("06-sync-off-v2.wav", render({ notes: bassNotes, params: { cutoff: 250, env_amount: 2200, reso: 0.4, decay: 0.2, sustain: 0.35, release: 0.05, hold: 0.025 } }));
console.log(`written to ${out}:\n${files.join("\n")}`);
