// Audition set wob1 (task A15): the Vowel effect on a Lite Synth saw bass, 140 BPM, a line of 1/8 and 1/16 notes around E1 to E2.
//   node --import tsx packages/synth-dsp/scripts/audition-wob1.ts
// Files go to packages/synth-dsp/auditions/wob1/ (WAV not committed). Mono, 16 bit, 48 kHz, one gain for the whole set (the loudest peaks at 0.9).
// The bass is rendered through the real engine (Lite Synth saw, a little drive: tanh in this script, the Lite Synth has no drive), then through
// the Vowel module. f1 and f2 are written as parameter events every 128 frames along scripted paths, which is what a syllable shape does.
// It answers by ear: (1) bass table or tenor table, (2) a fast start letter (25 ms leg) with the vowel stretching, or the whole syllable scaled to
// the step, (3) glide straight in Hz or in pitch (octaves), (4) Bite at 20/40/70 % and Mouth at 0.7/1/1.4, (5) the user's pattern.
// It also prints what a formant check measures (noise through the module, the five vowels of both tables, peak against table).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModuleCode, loadModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { vowel, type VowelLetter, type VowelTable } from "../../synth/src/vowels.ts";
import { fft } from "../../analysis/src/dsp.ts";
import { openInstance, parameterList } from "./facts.ts";
import { peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 140, BEAT = 60 / BPM, BLOCK = 128;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/wob1");
mkdirSync(out, { recursive: true });

// ---------- the bass ----------
type Syl = "wow" | "yo" | "yaw" | "wo";
/** The letters of a syllable as vowels: W = oo (u), Y = ee (i). */
const LETTERS: Record<Syl, VowelLetter[]> = { wow: ["u", "o", "u"], yo: ["i", "o"], yaw: ["i", "a", "u"], wo: ["u", "o"] };
type Note = { pitch: number; beats: number; syl: Syl };

/** The line (questions 1 to 4): 1/8 and 1/16 notes, E1 (28) to E2 (40), two bars, syllables in turn. */
const LINE_NOTES: [number, number][] = [[28, 0.5], [28, 0.25], [40, 0.25], [28, 0.5], [31, 0.5], [28, 0.25], [28, 0.25], [35, 0.5], [33, 0.5], [28, 0.5], [28, 0.25], [40, 0.25], [38, 0.5], [28, 0.5], [31, 0.25], [33, 0.25], [28, 0.5], [28, 0.5]];
const SYLS: Syl[] = ["wow", "yo", "yaw", "wo"];
const LINE: Note[] = LINE_NOTES.map(([pitch, beats], i) => ({ pitch, beats, syl: SYLS[i % 4]! }));
/** The user's pattern (question 5): 6 x 1/8 "wow", 4 x 1/16 "yo", 2 x 1/16 "yaw" a tone up, 2 x 1/16 "wo" a tone down; played twice. */
const USER: Note[] = [
  ...Array.from({ length: 6 }, (): Note => ({ pitch: 28, beats: 0.5, syl: "wow" })),
  ...Array.from({ length: 4 }, (): Note => ({ pitch: 28, beats: 0.25, syl: "yo" })),
  ...Array.from({ length: 2 }, (): Note => ({ pitch: 30, beats: 0.25, syl: "yaw" })),
  ...Array.from({ length: 2 }, (): Note => ({ pitch: 26, beats: 0.25, syl: "wo" })),
];

const infos = installedModules();
function bass(notes: Note[], repeats: number): { x: Float32Array; times: { start: number; len: number; syl: Syl }[] } {
  const all: Note[] = Array.from({ length: repeats }, () => notes).flat();
  let beat = 0;
  const written = all.map((n, i) => { const s = { id: `n${i}`, pitch: n.pitch, start: beat, duration: n.beats * 0.9, velocity: 0.9, slide: false }; beat += n.beats; return s; });
  const total = Math.ceil(beat / 4) * 4;
  const song = Song.parse({
    schemaVersion: 1, id: "wob1", title: "wob1", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "litesynth", version: "0.1.0" }, state: { params: {
      osc1_wave: 0, osc_mix: 0, sub: 0.35, cutoff: 5000, reso: 0.1, filter_type: 0, env_amount: 0, attack: 0.003, decay: 0.2, sustain: 0.85, release: 0.04, pan_spread: 0, level: -10, bpm: BPM,
    } } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: total, notes: { bass: written } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: total }] }],
  });
  const c = compileSong(song, infos);
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const frames = Math.round(((total + 1) * BEAT) * SR);
  for (let w = 0; w < total + 2; w++) core.push(songEvents(song, c, w, w + 1, SR));
  const buf = [new Float32Array(512), new Float32Array(512)], x = new Float32Array(frames);
  for (let at = 0; at < frames; ) { const n = Math.min(512, frames - at); core.render(at, n, buf); for (let k = 0; k < n; k++) x[at + k] = 0.5 * (buf[0]![k]! + buf[1]![k]!); at += n; }
  beat = 0;
  const times = all.map((n) => { const t = { start: beat * BEAT, len: n.beats * BEAT, syl: n.syl }; beat += n.beats; return t; });
  return { x, times };
}
/** A little drive: a soft clip that adds odd harmonics, level kept. */
const drive = (x: Float32Array, amount = 2.5) => x.map((v) => Math.tanh(v * amount * 4) / Math.tanh(amount * 4) * 0.8);

// ---------- the syllable paths ----------
type Mode = { table: VowelTable; start: "fast" | "scaled"; glide: "hz" | "oct" };
const LEG = 0.025; // seconds, the fast leg into the next letter
/** The letters' positions on the time axis (seconds from the note start) and then the f1 and f2 at time t. */
function pathAt(syl: Syl, len: number, t: number, m: Mode): [number, number] {
  const ls = LETTERS[syl].map((l) => vowel(l, m.table));
  const n = ls.length;
  let a: typeof ls[number], b: typeof ls[number], u: number;
  if (m.start === "fast") {
    // 3 letters: 0..leg letter0 -> letter1, hold letter1 (the vowel stretches), the last leg letter1 -> letter2. 2 letters: one leg, then hold letter1.
    const leg = Math.min(LEG, len / (2 * n));
    if (t < leg) { a = ls[0]!; b = ls[1]!; u = t / leg; }
    else if (n === 2 || t < len - leg) { a = ls[1]!; b = ls[1]!; u = 0; }
    else { a = ls[1]!; b = ls[2]!; u = Math.min(1, (t - (len - leg)) / leg); }
  } else {
    // the letters evenly spread over the whole note
    const pos = Math.min(n - 1, (t / len) * (n - 1)), seg = Math.min(n - 2, Math.floor(pos));
    a = ls[seg]!; b = ls[seg + 1]!; u = pos - seg;
  }
  if (m.glide === "oct") return [a.f1 * (b.f1 / a.f1) ** u, a.f2 * (b.f2 / a.f2) ** u];
  return [a.f1 + (b.f1 - a.f1) * u, a.f2 + (b.f2 - a.f2) * u];
}

// ---------- the effect ----------
function runVowel(x: Float32Array, times: { start: number; len: number; syl: Syl }[], m: Mode, p: { bite: number; mouth: number; mix?: number; level?: number }): Float32Array {
  const code = loadModuleCode("vowel");
  const inst = openInstance(code.module, code.meta as never);
  const idx = new Map(parameterList(code.meta as never).map((q) => [q.name, q.index]));
  const set = (k: string, v: number) => inst.set(idx.get(k)!, v);
  set("bite", p.bite); set("mouth", p.mouth); set("mix", p.mix ?? 1); set("level", p.level ?? 0);
  const y = new Float32Array(x.length);
  for (let at = 0; at < x.length; at += BLOCK) {
    const t = (at + 1) / SR; // the time of the block start; the path is evaluated here, as a shape writes it
    const note = times.find((n) => t >= n.start && t < n.start + n.len);
    if (note) { const [f1, f2] = pathAt(note.syl, note.len, t - note.start, m); set("f1", f1); set("f2", f2); }
    const len = Math.min(BLOCK, x.length - at);
    for (let c = 0; c < 2; c++) { inst.input(c).fill(0); inst.input(c).set(x.subarray(at, at + len)); }
    inst.compute();
    y.set(inst.output(0).subarray(0, len), at);
  }
  return y;
}

const base: Mode = { table: "bass", start: "fast", glide: "oct" };
const P = { bite: 0.35, mouth: 1 };
const line = bass(LINE, 2), user = bass(USER, 2);
const dry = drive(line.x), userDry = drive(user.x);
const files: { name: string; x: Float32Array }[] = [
  { name: "q0-dry-bass-no-vowel.wav", x: dry },
  { name: "q1-bass-table.wav", x: runVowel(dry, line.times, { ...base, table: "bass" }, P) },
  { name: "q1-tenor-table.wav", x: runVowel(dry, line.times, { ...base, table: "tenor" }, P) },
  { name: "q2-fast-start-vowel-stretches.wav", x: runVowel(dry, line.times, { ...base, start: "fast" }, P) },
  { name: "q2-whole-syllable-scaled-to-step.wav", x: runVowel(dry, line.times, { ...base, start: "scaled" }, P) },
  { name: "q3-glide-in-Hz.wav", x: runVowel(dry, line.times, { ...base, glide: "hz" }, P) },
  { name: "q3-glide-in-octaves.wav", x: runVowel(dry, line.times, { ...base, glide: "oct" }, P) },
  ...[0.2, 0.4, 0.7].map((bite) => ({ name: `q4-bite-${Math.round(bite * 100)}.wav`, x: runVowel(dry, line.times, base, { ...P, bite }) })),
  ...[0.7, 1, 1.4].map((mouth) => ({ name: `q4-mouth-${mouth}.wav`, x: runVowel(dry, line.times, base, { ...P, mouth }) })),
  { name: "q5-user-pattern-wow-yo-yaw-wo.wav", x: runVowel(userDry, user.times, base, P) },
  { name: "q5-user-pattern-dry.wav", x: userDry },
];
const g = 0.9 / Math.max(...files.map((f) => peak(f.x)));
for (const f of files) writeWav(join(out, f.name), [f.x.map((v) => v * g)], "s16");
console.log(`wob1: gain ${g.toFixed(3)}, ${files.length} files in ${out}`);
for (const f of files) console.log("  " + f.name);

// ---------- the formant check: noise through the module, the five vowels of both tables ----------
{
  const N = 4096;
  let seed = 5;
  const noise = Float32Array.from({ length: SR * 3 }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return 0.5 * ((seed / 4294967296) * 2 - 1); });
  const rows: string[] = [];
  let worst = 0;
  for (const table of ["bass", "tenor"] as const) for (const l of ["a", "e", "i", "o", "u"] as const) {
    const v = vowel(l, table);
    const code = loadModuleCode("vowel"), inst = openInstance(code.module, code.meta as never);
    const idx = new Map(parameterList(code.meta as never).map((q) => [q.name, q.index]));
    inst.set(idx.get("f1")!, v.f1); inst.set(idx.get("f2")!, v.f2); inst.set(idx.get("bite")!, 0.6);
    const y = new Float32Array(noise.length);
    for (let at = 0; at < y.length; at += BLOCK) { const len = Math.min(BLOCK, y.length - at); inst.input(0).fill(0); inst.input(1).fill(0); inst.input(0).set(noise.subarray(at, at + len)); inst.input(1).set(noise.subarray(at, at + len)); inst.compute(); y.set(inst.output(0).subarray(0, len), at); }
    const acc = new Float64Array(N / 2);
    for (let at = 8192; at + N <= y.length; at += N / 2) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = y[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im);
      for (let k = 0; k < N / 2; k++) acc[k]! += re[k]! ** 2 + im[k]! ** 2;
    }
    const pk = (lo: number, hi: number) => { let b = 0, bv = -1; for (let k = Math.ceil((lo * N) / SR); k <= Math.floor((hi * N) / SR); k++) { const s = acc[k - 1]! + acc[k]! + acc[k + 1]!; if (s > bv) { bv = s; b = k; } } return (b * SR) / N; };
    const m1 = pk(v.f1 * 0.7, v.f1 * 1.4), m2 = pk(v.f2 * 0.8, v.f2 * 1.25);
    const e1 = m1 / v.f1 - 1, e2 = m2 / v.f2 - 1;
    worst = Math.max(worst, Math.abs(e1), Math.abs(e2));
    rows.push(`${table} ${l}: f1 ${v.f1} -> ${m1.toFixed(0)} (${(e1 * 100).toFixed(1)} %), f2 ${v.f2} -> ${m2.toFixed(0)} (${(e2 * 100).toFixed(1)} %)`);
  }
  console.log("formant check (noise in, bite 0.6, 4096-point averaged spectrum):\n  " + rows.join("\n  ") + `\n  worst error ${(worst * 100).toFixed(1)} %`);
  writeFileSync(join(out, "formant-check.txt"), rows.join("\n") + `\nworst error ${(worst * 100).toFixed(1)} %\n`);
}
