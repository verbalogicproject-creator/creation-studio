// Soloed Psy Bass and Acid LEAD through the real song compiler/EngineCore.
// node --import tsx packages/synth-dsp/scripts/audition-drive.ts [--calibrate]
// --calibrate adjusts each factory output to the mean of the two source LUFS
// errors. One preset cannot precisely level-match two different sources; also
// write individual matched listening files without changing their DSP character.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { writeWav } from "./audition-lib.ts";
import { LoudnessMeter } from "../../analysis/src/live/loudness.ts";
import { db, peak, rms, SR } from "./drive-probe.ts";

const root = join(import.meta.dirname, "../../..");
const outDir = join(root, "auditions/drive");
const presetDir = join(root, "apps/web/public/presets/drive");
mkdirSync(outDir, { recursive: true });
function loudness(channels: Float32Array[]) {
  // The DAW's tested BS.1770/R128 meter sums channel powers, with 400 ms
  // windows, 100 ms hops, absolute/relative gates and 0.1 LU histogram bins.
  const meter = new LoudnessMeter(SR);
  for (let i = 0; i < channels[0]!.length; i++) meter.push(channels[0]![i]!, channels[1]![i]!);
  const value = meter.read().integratedLufs;
  if (value === null || !Number.isFinite(value)) throw new Error("No stereo BS.1770 loudness measurement");
  return value;
}
const BPM = 145, BEATS = 16;
type Source = "bass" | "lead";
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const notes = [67, 70, 74, 77, 74, 70, 72, 74];
function song(source: Source, params?: Record<string, number>) {
  const bass = source === "bass";
  const musical = bass ? psyPattern({ idPrefix: "drive", bars: 4 }).bass : Array.from({ length: 32 }, (_, i) => ({ id: `lead-${i}`, pitch: notes[i % 8]!, start: i * 0.5, duration: 0.3, velocity: i % 8 === 0 ? 1 : 0.82, slide: false }));
  return Song.parse({ schemaVersion: 1, id: "drive-audition", title: `Drive soloed ${source}`, created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [{ id: "solo", name: bass ? "Psy Bass" : "Acid lead", kind: "instrument",
      instrument: { nodes: [node("inst", bass ? "psybass" : "acid", bass ? {} : { cutoff: 2800, reso: 0.5, env_mod: 0.45, decay: 0.2, dist_type: 0 })] },
      ...(params ? { inserts: { nodes: [node("drive", "drive", params)] } } : {}),
    }],
    patterns: [{ id: "p", kind: "midi", name: "Solo", lengthBeats: BEATS, notes: { solo: musical } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: BEATS }] }],
  });
}
function render(source: Source, params?: Record<string, number>) {
  const s = song(source, params);
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  core.push(songEvents(s, compiled, 0, BEATS + BPM / 60, SR));
  const frames = Math.round((BEATS * 60 / BPM + 1) * SR) + compiled.latency;
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 128) core.render(at, Math.min(128, frames - at), out, at);
  // Match the offline export's latency trimming so differences use identical
  // musical frame positions, including the exact-dry listening reference.
  return out.map((ch) => ch.subarray(compiled.latency));
}
const mono = (channels: Float32Array[]) => Float32Array.from(channels[0]!, (v, i) => 0.5 * (v + channels[1]![i]!));
const save = (file: string, channels: Float32Array[]) => writeWav(join(outDir, file), channels, "f32");
const sources = ["bass", "lead"] as const;
const dry = Object.fromEntries(sources.map((source) => [source, render(source)])) as Record<Source, Float32Array[]>;
const dryLufs = Object.fromEntries(sources.map((source) => [source, loudness(dry[source])])) as Record<Source, number>;
const presets = readdirSync(presetDir).filter((f) => f.endsWith(".json")).sort().map((file) => ({ file, preset: JSON.parse(readFileSync(join(presetDir, file), "utf8")) }));
const rows: unknown[] = [];

if (process.argv.includes("--calibrate")) for (const { file, preset } of presets) {
  // Closed-loop because output affects only the wet branch before mix.
  for (let pass = 0; pass < 4; pass++) {
    const error = sources.reduce((s, source) => s + dryLufs[source] - loudness(render(source, preset.params)), 0) / sources.length;
    if (Math.abs(error) < 0.15) break;
    preset.params.output = Math.max(-24, Math.min(12, Math.round((preset.params.output + error) * 10) / 10));
  }
  writeFileSync(join(presetDir, file), JSON.stringify(preset, null, 2) + "\n");
}
for (const source of sources) {
  save(`${source}-bypass.wav`, dry[source]);
  for (const { preset } of presets) {
    const audio = render(source, preset.params);
    const processed = mono(audio), reference = mono(dry[source]);
    const difference = audio.map((c, ch) => Float32Array.from(c, (v, i) => v - dry[source][ch]![i]!));
    const processedLufs = loudness(audio), trim = dryLufs[source] - processedLufs;
    const matched = audio.map((c) => Float32Array.from(c, (v) => v * 10 ** (trim / 20)));
    const matchedDiff = mono(matched).map((v, i) => v - reference[i]!);
    const prefix = `${source}-${preset.id}`;
    save(`${prefix}.wav`, audio); save(`${prefix}-matched.wav`, matched); save(`${prefix}-difference.wav`, difference);
    rows.push({ source, preset: preset.name, outputDb: preset.params.output, bypassLufs: dryLufs[source], processedLufs, deltaLu: processedLufs - dryLufs[source], peakDbfs: db(peak(processed)), differenceRmsDbfs: db(rms(mono(difference))), differenceToDryDb: db(rms(mono(difference)) / rms(reference)), matchTrimDb: trim, matchedLufs: loudness(matched), matchedDifferenceToDryDb: db(rms(matchedDiff) / rms(reference)), file: `${prefix}.wav`, matchedFile: `${prefix}-matched.wav`, differenceFile: `${prefix}-difference.wav` });
  }
}
writeFileSync(join(outDir, "presets.json"), JSON.stringify(rows, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 2));
