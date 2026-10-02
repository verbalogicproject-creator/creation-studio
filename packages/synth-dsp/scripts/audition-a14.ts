// Audition sets for task A14 (Acid rebuilt by the 303 circuit research): one lead riff, 145 BPM, through the module as it stands after each
// step, with the previous step's render beside it so the difference can be heard.
//   node --import tsx packages/synth-dsp/scripts/audition-a14.ts <step>      step: 0 (the module before A14), 1, 2, 3 ...
// Files go to packages/synth-dsp/auditions/a14/<step>/ (WAV not committed). Mono, 16 bit, 48 kHz, one gain per set (the loudest peaks at
// 0.9), so the files of a set compare as they would in a mix. The README of each step says what to listen for.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import type { EngineEvent } from "../../synth/src/engine/core.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { readFileSync } from "node:fs";
import { peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145, GATE = 0.58; // a normal note is 58 % of a step, as on the hardware (the research's figure)
const root = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a14");
const step = process.argv[2] ?? "1";
const dir = join(root, step);
mkdirSync(dir, { recursive: true });

/** The lead riff: 16 steps around A3 to A4 with octave jumps; accents on steps 1, 5, 6 (two in a row) and 13; slides into steps 8 and 12. */
const RIFF: { pitch: number; accent?: boolean; slide?: boolean }[] = [
  { pitch: 57, accent: true }, { pitch: 57 }, { pitch: 69 }, { pitch: 60 },
  { pitch: 62, accent: true }, { pitch: 64, accent: true }, { pitch: 57 }, { pitch: 67, slide: true },
  { pitch: 57 }, { pitch: 57 }, { pitch: 64 }, { pitch: 62, slide: true },
  { pitch: 60, accent: true }, { pitch: 57 }, { pitch: 72 }, { pitch: 57 },
];

const infos = installedModules();
function song(params: Record<string, number>, bars: number) {
  const notes = Array.from({ length: bars }, (_, bar) => RIFF.map((n, i) => ({ id: `n${bar}-${i}`, pitch: n.pitch, start: bar * 4 + i * 0.25, duration: GATE * 0.25, velocity: 0.8, slide: !!n.slide, accent: !!n.accent }))).flat();
  // a slid-into note needs the previous one to be held until the slid note starts: lengthen the note before every slide to a full step
  for (let i = 1; i < notes.length; i++) if (notes[i]!.slide) notes[i - 1]!.duration = 0.25;
  return Song.parse({
    schemaVersion: 1, id: "a14", title: "A14", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [{ id: "acid", name: "Acid", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "acid", version: "0.2.0" }, state: { params } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4 * bars, notes: { acid: notes } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 * bars }] }],
  });
}
function render(params: Record<string, number>, bars = 4, ride?: (seconds: number) => Record<string, number>): Float32Array {
  const s = song(params, bars), c = compileSong(s, infos);
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const beats = 4 * bars, frames = Math.round(((beats * 60) / BPM + 1.2) * SR);
  for (let w = 0; w < beats + 3; w++) core.push(songEvents(s, c, w, w + 1, SR));
  if (ride) {
    const ev: EngineEvent[] = [];
    for (let f = 0; f < frames; f += 480) for (const [param, value] of Object.entries(ride(f / SR))) ev.push({ frame: f, key: "acid/inst", param, value });
    core.push(ev);
  }
  const buf = [new Float32Array(512), new Float32Array(512)], all = new Float32Array(frames);
  for (let at = 0; at < frames; ) { const n = Math.min(512, frames - at); core.render(at, n, buf); all.set(buf[0]!.subarray(0, n), at); at += n; }
  return all;
}

const files: { name: string; x: Float32Array }[] = [];
const add = (name: string, params: Record<string, number>, bars = 4, ride?: Parameters<typeof render>[2]) => files.push({ name, x: render(params, bars, ride) });

/** The settings of each step. Parameter names and ranges change between steps, so each step has its own table. */
const sets: Record<string, () => void> = {
  // Step 1: the feedback high-pass and the coupled filter (Open303's TB_303 form, solved with zero delay).
  // Step 2: the narrow cutoff knob (300 Hz to 2.4 kHz), the biased Env Mod, the lead range (tune +-24).
  "2": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.4, accent: 0.7, drive: 0.15, wave: 0, level: -12 };
    add("main.wav", base);
    add("env-mod-low.wav", { ...base, env_mod: 0.1 });
    add("env-mod-high.wav", { ...base, env_mod: 0.9 });
    add("cutoff-low.wav", { ...base, cutoff: 400 });
    add("cutoff-high.wav", { ...base, cutoff: 1800 });
    add("lead-up-an-octave.wav", { ...base, tune: 12 });
    add("cutoff-ride.wav", { ...base, reso: 0.9, env_mod: 0.3 }, 8, (t) => ({ cutoff: 300 * (2400 / 300) ** (1 - Math.abs(2 * Math.min(1, t / ((8 * 4 * 60) / BPM)) - 1)) }));
  },
  // Step 3: the accent circuit (decay forced short, the main envelope added to the amp, the diode-charged smoother whose resistor follows resonance).
  "3": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.6, accent: 0.7, drive: 0.15, wave: 0, level: -12 };
    add("main.wav", base);
    add("accent-0.wav", { ...base, accent: 0 });
    add("accent-half.wav", { ...base, accent: 0.5 });
    add("accent-full.wav", { ...base, accent: 1 });
    add("reso-low-accents.wav", { ...base, reso: 0.2 });
    add("reso-high-accents.wav", { ...base, reso: 1 });
    add("decay-long-accents.wav", { ...base, decay: 2 });
  },
  // Step 4: the amplifier (3 ms attack, 1.23 s decay cut by the gate, release 1 ms / 50 ms accented, the main envelope leaking into the loudness, a 200 Hz de-click).
  "4": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.6, accent: 0.7, drive: 0.15, wave: 0, level: -12 };
    add("main.wav", base);
    add("decay-short.wav", { ...base, decay: 0.2 });
    add("decay-long.wav", { ...base, decay: 2 });
    add("accent-0.wav", { ...base, accent: 0 });
    add("accent-full.wav", { ...base, accent: 1 });
    add("reso-full.wav", { ...base, reso: 1 });
  },
  // Step 5: slide as a knob (12 ms against 20-22 ms), the square shaped as the research says, the high-passes around the filter.
  "5": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.6, accent: 0.7, drive: 0.15, wave: 0, level: -12, slide_time: 0.02 };
    add("main.wav", base);
    add("slide-12ms-open303.wav", { ...base, slide_time: 0.012 });
    add("slide-22ms-circuit.wav", { ...base, slide_time: 0.022 });
    add("slide-45ms-slow.wav", { ...base, slide_time: 0.045 });
    add("square.wav", { ...base, wave: 1 });
    add("square-lead-octave-up.wav", { ...base, wave: 1, tune: 12 });
  },
  // Step 6: distortion with types (overdrive, DS-1-like distortion, fuzz), after the filter and the amp.
  "6": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.6, accent: 0.7, wave: 0, level: -12, slide_time: 0.02, dist_tone: 0.5 };
    add("main.wav", { ...base, dist_type: 0, drive: 0 });
    for (const [name, t] of [["overdrive", 1], ["distortion", 2], ["fuzz", 3]] as const) {
      add(`${name}-30.wav`, { ...base, dist_type: t, drive: 0.3 });
      add(`${name}-70.wav`, { ...base, dist_type: t, drive: 0.7 });
    }
    add("distortion-70-dark.wav", { ...base, dist_type: 2, drive: 0.7, dist_tone: 0 });
    add("distortion-70-bright.wav", { ...base, dist_type: 2, drive: 0.7, dist_tone: 1 });
    add("distortion-70-reso-full.wav", { ...base, dist_type: 2, drive: 0.7, reso: 1 });
  },
  // Step 7: the extra envelope shapes (off by default: main.wav is exactly step 6's path with the clean setting).
  "7": () => {
    const base = { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.6, accent: 0.7, wave: 0, level: -12, dist_type: 0, drive: 0 };
    add("main.wav", base);
    add("filter-attack-60ms.wav", { ...base, fenv_attack: 0.06 });
    add("filter-sustain-half.wav", { ...base, fenv_sustain: 0.5 });
    add("filter-release-300ms.wav", { ...base, fenv_release: 0.3 });
    add("amp-attack-40ms.wav", { ...base, amp_attack: 0.04 });
    add("amp-sustain-half.wav", { ...base, amp_sustain: 0.5 });
    add("amp-release-150ms.wav", { ...base, amp_release: 0.15 });
    add("decay-sync-3-sixteenths.wav", { ...base, decay_sync: 3 });
  },
  "1": () => {
    const base = { cutoff: 700, reso: 0.7, env_mod: 0.55, decay: 0.4, accent: 0.7, drive: 0.15, wave: 0, level: -10 }; // the filter is louder than the first version: level -10 puts the set at about the old loudness
    add("main.wav", base);
    add("reso-low.wav", { ...base, reso: 0.2 });
    add("reso-full.wav", { ...base, reso: 1 });
    add("low-register-full-reso.wav", { ...base, reso: 1, tune: -12 });
    add("cutoff-ride.wav", { ...base, env_mod: 0.2, reso: 0.9 }, 8, (t) => ({ cutoff: 250 * (3000 / 250) ** (1 - Math.abs(2 * Math.min(1, t / ((8 * 4 * 60) / BPM)) - 1)) }));
  },
  // The module as it was before A14 (v0.1.0): the baseline every later set is compared with.
  "0": () => {
    const base = { cutoff: 500, reso: 0.7, env_mod: 0.55, decay: 0.4, accent: 0.7, drive: 0.15, wave: 0, level: -3 };
    add("main.wav", base);
    add("reso-low.wav", { ...base, reso: 0.2 });
    add("reso-full.wav", { ...base, reso: 1 });
  },
};
/** Run a registered step: write its files with one gain, and copy the previous step's main file beside them. */
async function run() {
  const prevMain = Number(step) > 0 ? { step: String(Number(step) - 1), file: "main.wav" } : undefined;
  const f = sets[step];
  if (!f) throw new Error(`No audition set for step ${step}.`);
  f();
  const top = Math.max(...files.map((x) => peak(x.x)));
  let g = top > 0 ? 0.9 / top : 1;
  // Level-match to the previous step's main file (the same riff): A and B differ in sound, not in loudness. Never past 0.95 of full scale.
  const rmsOf = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / Math.max(1, x.length));
  if (prevMain && existsSync(join(root, prevMain.step, "main.wav"))) {
    const prev = decodeWav(new Uint8Array(readFileSync(join(root, prevMain.step, "main.wav")))).channels[0]!, mine = files.find((x) => x.name === "main.wav");
    if (mine && rmsOf(mine.x) > 0) g = Math.min(0.95 / top, rmsOf(prev) / rmsOf(mine.x));
  }
  for (const x of files) writeWav(join(dir, x.name), [x.x.map((v) => v * g)], "s16");
  if (prevMain) for (const name of ["main", "reso-full"]) if (existsSync(join(root, prevMain.step, `${name}.wav`))) copyFileSync(join(root, prevMain.step, `${name}.wav`), join(dir, `previous-step-${prevMain.step}-${name}.wav`));
  console.log(`step ${step}: gain ${g.toFixed(3)} (loudest peak ${top.toFixed(2)}); ${files.length} files in ${dir}`);
  console.log([...files.map((x) => x.name), ...readdirSync(dir).filter((n) => n.startsWith("previous"))].join("\n"));
}
await run();
