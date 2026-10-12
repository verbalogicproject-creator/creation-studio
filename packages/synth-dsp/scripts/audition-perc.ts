// Factory Sound evidence: solo, init comparison, Kick + Perc only, and choking.
// Local EngineCore render. AUDITION_DIR can relocate the ignored artifacts.
import fs from "node:fs";
import path from "node:path";
import { noteEvents, percProgram, renderPerc, renderProgram, SR, type PercNote } from "./perc-render.ts";
import { loadModuleCode } from "../../synth/src/node/faust.ts";
import { cleanup, lufs, powerSpectrum, spectralCentroid, writeWav } from "./audition-lib.ts";
const root = path.resolve(import.meta.dirname, "../../..");
const out = path.resolve(process.env.AUDITION_DIR ?? "auditions/perc"); fs.mkdirSync(out, { recursive: true });
const soundDir = path.join(root, "apps/web/public/sounds/perc");
const sounds = fs.readdirSync(soundDir).sort().map((file) => JSON.parse(fs.readFileSync(path.join(soundDir, file), "utf8")));
const seconds = 8 * 60 / 145 + 2;
const step = 15 / 145;
const commonNotes: PercNote[] = Array.from({ length: 32 }, (_, i) => ({ start: i * step, duration: 0.03, pitch: 42, velocity: [0.9, 0.45, 0.7, 0.5][i % 4] }));
const kickNotes: PercNote[] = Array.from({ length: 8 }, (_, i) => ({ key: "kick", start: i * 60 / 145, pitch: 36, velocity: 0.9, duration: 0.05 }));
function mono(x: Float32Array[]) { return Float32Array.from(x[0]!, (v, i) => (v + x[1]![i]!) / 2); }
function peak(x: Float32Array[]) { return 20 * Math.log10(x.reduce((p, c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), p), 0)); }
function distance(a: Float64Array, b: Float64Array) {
  const sumA = a.reduce((s, x) => s + x, 0), sumB = b.reduce((s, x) => s + x, 0);
  return Math.sqrt(a.reduce((s, x, i) => s + (Math.sqrt(x / sumA) - Math.sqrt(b[i]! / sumB)) ** 2, 0) / 2);
}
function notesFor(sound: { tags: string[]; params: { model: number } }): PercNote[] {
  const { model } = sound.params;
  if (model === 5 || model === 6) return Array.from({ length: 4 }, (_, i) => ({ start: (i * 2 + 1) * 60 / 145, pitch: 38, velocity: [0.85, 0.65][i % 2] }));
  if (model === 7) return Array.from({ length: 12 }, (_, i) => ({ start: (16 + i) * step, pitch: 48 + i % 3, velocity: [0.85, 0.5, 0.7][i % 3] }));
  if (model === 3 || model === 4 || sound.tags.includes("open")) return Array.from({ length: 8 }, (_, i) => ({ start: (i + 0.5) * 60 / 145, pitch: 46, velocity: [0.85, 0.65][i % 2] }));
  return commonNotes;
}
const levels: Record<string, number> = {}, measures = [], spectra = new Map<string, Float64Array>();
try {
  const init = renderPerc({}, seconds, commonNotes); writeWav(path.join(out, "init-solo.wav"), init, "f32");
  const initMono = mono(init), initSpectrum = powerSpectrum(initMono), initLufs = lufs(initMono);
  for (const sound of sounds) {
    const params = sound.params as Record<string, number>;
    const compare = renderPerc(params, seconds, commonNotes), x = mono(compare);
    const measuredLufs = lufs(x), target = -24;
    levels[sound.id] = Math.round(Math.max(-48, Math.min(6, params.level! + target - measuredLufs)) * 10) / 10;
    if (process.argv.includes("--levels")) continue;
    const solo = renderPerc(params, seconds, notesFor(sound));
    writeWav(path.join(out, `${sound.id}-solo.wav`), solo, "f32");
    const program = percProgram(params);
    program.modules.kick = loadModuleCode("kick"); program.buffers = 3; program.output = 2;
    program.units = [program.units[0]!, { kind: "instrument", key: "kick", type: "kick", voices: 2, out: 1 },
      { kind: "clear", buf: 2 }, { kind: "strip", key: "perc-strip", in: 0, out: 2, gainDb: -3 },
      { kind: "strip", key: "kick-strip", in: 1, out: 2, gainDb: -9 }];
    const groove = renderProgram(program, seconds, noteEvents([...notesFor(sound), ...kickNotes]));
    writeWav(path.join(out, `${sound.id}-kick-groove.wav`), groove, "f32");
    const againstInit = [new Float32Array(init[0]!.length + compare[0]!.length), new Float32Array(init[1]!.length + compare[1]!.length)];
    for (let c = 0; c < 2; c++) { againstInit[c]!.set(Float32Array.from(init[c]!, (v) => v * 10 ** ((measuredLufs - initLufs) / 20))); againstInit[c]!.set(compare[c]!, init[c]!.length); }
    writeWav(path.join(out, `${sound.id}-init-matched-then-sound.wav`), againstInit, "f32");
    const spectrum = powerSpectrum(x); spectra.set(sound.id, spectrum);
    measures.push({ id: sound.id, model: params.model, lufs: measuredLufs, peakDbFS: peak(compare), groovePeakDbFS: peak(groove), soloLufs: lufs(mono(solo)),
      centroidHz: spectralCentroid(x), spectralDistanceFromInit: distance(spectrum, initSpectrum) });
    console.log(JSON.stringify(measures.at(-1)));
  }
  if (process.argv.includes("--levels")) {
    const file = path.join(root, "apps/web/scripts/make-sounds.mjs");
    const source = fs.readFileSync(file, "utf8").replace(/const measured = \{[\s\S]*?\}; \/\/ (?:Filled by scripts\/audition-perc.ts --levels, measured solo\.|Matched to -24 LUFS on the common 1\/16 velocity line\.)/,
      `const measured = ${JSON.stringify(levels, null, 4)}; // Matched to -24 LUFS on the common 1/16 velocity line.`);
    fs.writeFileSync(file, source);
    console.log(JSON.stringify(levels, null, 2));
  } else {
    const pairs = measures.flatMap((a, i) => measures.slice(i + 1).map((b) => ({ a: a.id, b: b.id,
      spectralDistance: distance(spectra.get(a.id)!, spectra.get(b.id)!), loudnessDeltaLU: Math.abs(a.lufs - b.lufs) })));
    const code = loadModuleCode("perc");
    const chokeProgram = { modules: { perc: code }, buffers: 3, output: 2, units: [
      { kind: "instrument" as const, key: "i", type: "perc", voices: 4, out: 0 },
      { kind: "instrument" as const, key: "closed", type: "perc", voices: 4, out: 1 },
      { kind: "clear" as const, buf: 2 }, { kind: "strip" as const, key: "a", in: 0, out: 2 }, { kind: "strip" as const, key: "b", in: 1, out: 2 },
    ], params: { i: { model: 0, decay: 1, choke_group: 1 }, closed: { model: 0, decay: 0.04, choke_group: 1 } } };
    writeWav(path.join(out, "open-closed-choke.wav"), renderProgram(chokeProgram, 3, noteEvents([
      { start: 0, pitch: 46 }, { start: 0.5, key: "closed", pitch: 42 }, { start: 1.2, pitch: 46 }, { start: 1.4, key: "closed", pitch: 42 },
    ])), "f32");
    fs.writeFileSync(path.join(out, "measurements.json"), JSON.stringify({ method: "EngineCore, 48 kHz float WAV. BS.1770 mono loudness via ffmpeg ebur128; common 32-hit 145 BPM velocity line for comparisons; init A/B is gain-matched to each Sound, raw init-solo.wav is unchanged; equal-power normalized spectrum Hellinger distance [0,1]. Solo and Kick-only groove use model-specific rhythmic placement. No limiter, bass or other instruments. Listening remains the owner's gate.", init: { lufs: lufs(initMono), peakDbFS: peak(init) }, measures, pairs }, null, 2) + "\n");
  }
} finally { cleanup(); }
