// Soloed, offline Auto-Pan auditions through the real compiler/EngineCore.
// node --import tsx packages/synth-dsp/scripts/audition-autopan.ts
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LoudnessMeter } from "../../analysis/src/live/loudness.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { writeWav } from "./audition-lib.ts";

const root = join(import.meta.dirname, "../../..");
const outDir = join(root, "auditions/autopan");
const presetDir = join(root, "apps/web/public/presets/autopan");
const SR = 48000, BPM = 145, BEATS = 16;
mkdirSync(outDir, { recursive: true });

const node = (id: string, module: string, params: Record<string, number> = {}) => ({ id, module: { id: module, version: "0.1.0" }, state: { params } });
const bassNotes = psyPattern({ idPrefix: "autopan", bars: 4 }).bass;
const kickNotes = Array.from({ length: BEATS }, (_, i) => ({ id: `kick-${i}`, pitch: 36, start: i, duration: 0.15, velocity: 1, slide: false }));
function song(params?: Record<string, number>) {
  return Song.parse({ schemaVersion: 1, id: "autopan-audition", title: "Auto-Pan kick and bass", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("kick", "kick", { decay: 0.24, click: 0.3 })] } },
      { id: "bass", name: "Psy Bass", kind: "instrument", instrument: { nodes: [node("bass", "psybass", { cutoff: 950, reso: 0.28, sustain: 1 })] }, ...(params ? { inserts: { nodes: [node("pan", "autopan", params)] } } : {}) },
    ],
    patterns: [{ id: "p", kind: "midi", name: "Kick and bass", lengthBeats: BEATS, notes: { kick: kickNotes, bass: bassNotes } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: BEATS }] }],
  });
}
function render(params?: Record<string, number>) {
  const s = song(params), compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  core.push(songEvents(s, compiled, 0, BEATS + 1, SR));
  const frames = Math.round((BEATS * 60 / BPM + 1) * SR) + compiled.latency;
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 128) core.render(at, Math.min(128, frames - at), out, at);
  return out.map((c) => c.subarray(compiled.latency));
}
function lufs(channels: Float32Array[]) {
  const meter = new LoudnessMeter(SR);
  for (let i = 0; i < channels[0]!.length; i++) meter.push(channels[0]![i]!, channels[1]![i]!);
  const value = meter.read().integratedLufs;
  if (value === null) throw new Error("No loudness result");
  return value;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
const mono = (x: Float32Array[]) => Float32Array.from(x[0]!, (v, i) => 0.5 * (v + x[1]![i]!));
const dry = render();
writeWav(join(outDir, "kick-bass-bypass.wav"), dry, "f32");
const rows: unknown[] = [];
for (const file of readdirSync(presetDir).filter((f) => f.endsWith(".json")).sort()) {
  const preset = JSON.parse(readFileSync(join(presetDir, file), "utf8"));
  const audio = render(preset.params), difference = audio.map((c, ch) => Float32Array.from(c, (v, i) => v - dry[ch]![i]!));
  writeWav(join(outDir, `kick-bass-${preset.id}.wav`), audio, "f32");
  writeWav(join(outDir, `kick-bass-${preset.id}-difference.wav`), difference, "f32");
  rows.push({ preset: preset.name, file: `kick-bass-${preset.id}.wav`, bypassLufs: lufs(dry), processedLufs: lufs(audio), deltaLu: lufs(audio) - lufs(dry), differenceRmsDb: 20 * Math.log10(Math.max(1e-30, rms(mono(difference)) / rms(mono(dry)))) });
}
for (const [mode, name] of ["balance", "constant-power", "stereo-rotate", "ms-width"].entries()) {
  const audio = render({ sync: 1, shape: 0, depth: 0.8, width: 1, smooth: 0.1, mode, mix: 1, level: 0 });
  const sum = mono(audio);
  writeWav(join(outDir, `mono-${name}.wav`), [sum, sum], "f32");
  rows.push({ monoMode: name, file: `mono-${name}.wav`, lufs: lufs([sum, sum]) });
}
writeFileSync(join(outDir, "measurements.json"), JSON.stringify(rows, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 2));
