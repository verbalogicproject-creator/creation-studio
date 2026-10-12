// EngineCore auditions and same-session CPU calibration. No cloud, browser, raw HRIR shipping.
// node --import tsx packages/synth-dsp/scripts/audition-delay3d.ts [--measure | --auditions]
import { mkdirSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
// @ts-expect-error untyped Faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { LoudnessMeter } from "../../analysis/src/live/loudness.ts";
import { writeWav } from "./audition-lib.ts";
import { measureCpu } from "./measure.ts";
import { openInstance, parameterList, type FaustMetaJson } from "./facts.ts";
const root = join(import.meta.dirname, "../../.."), wam = join(root, "apps/web/public/wam");
const outDir = join(root, "auditions/delay3d"), presetDir = join(root, "apps/web/public/presets/delay3d");
mkdirSync(outDir, { recursive: true });
const SR = 48000, BPM = 145, BEATS = 16;
const db = (x: number) => 20 * Math.log10(Math.max(1e-30, x));
const rms = (channels: Float32Array[]) => Math.sqrt(channels.reduce((s, c) => s + c.reduce((n, v) => n + v * v, 0), 0) / (channels.length * channels[0]!.length));
const peak = (channels: Float32Array[]) => channels.reduce((s, c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), s), 0);
const mono = (channels: Float32Array[]) => [Float32Array.from(channels[0]!, (v, i) => (v + channels[1]![i]!) * 0.5)];
function lufs(channels: Float32Array[]) {
  const m = new LoudnessMeter(SR);
  for (let i = 0; i < channels[0]!.length; i++) m.push(channels[0]![i]!, channels[1]![i]!);
  return m.read().integratedLufs;
}
type Source = "bass" | "lead";
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
function song(source: Source, params?: Record<string, number>, tempoChange = false, externalKey = false) {
  const bass = source === "bass", notes = [67, 70, 74, 77, 74, 70, 72, 74];
  const musical = bass ? psyPattern({ idPrefix: "delay3d", bars: 4 }).bass : Array.from({ length: 32 }, (_, i) => ({ id: `lead-${i}`, pitch: notes[i % 8]!, start: i * 0.5, duration: 0.18, velocity: i % 8 === 0 ? 1 : 0.82, slide: false }));
  return Song.parse({ schemaVersion: 1, id: "delay3d-audition", title: `3D Delay soloed ${source}`, created: "x", updated: "x",
    tempo: tempoChange ? [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 145 }] : [{ beat: 0, bpm: BPM }],
    channels: [{ id: "solo", name: bass ? "Psy Bass" : "Acid lead", kind: "instrument",
      instrument: { nodes: [node("inst", bass ? "psybass" : "acid", bass ? {} : { cutoff: 2800, reso: 0.5, env_mod: 0.45, decay: 0.2, dist_type: 0 })] },
      ...(params ? { inserts: { nodes: [{ ...node("echo", "delay3d", params), ...(externalKey ? { key: { from: { kind: "channel", id: "kick" }, tap: "pre" } } : {}) }] } } : {}),
    }, ...(externalKey ? [{ id: "kick", name: "Duck key (muted)", kind: "instrument", mute: true, instrument: { nodes: [node("kick", "kick")] } }] : [])],
    patterns: [{ id: "p", kind: "midi", name: "Solo", lengthBeats: BEATS, notes: { solo: musical, ...(externalKey ? { kick: Array.from({ length: 16 }, (_, i) => ({ id: `k${i}`, pitch: 36, start: i, duration: 0.2, velocity: 1, slide: false })) } : {}) } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: BEATS }] }],
  });
}
function render(source: Source, params?: Record<string, number>, tempoChange = false, externalKey = false) {
  const s = song(source, params, tempoChange, externalKey), compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  core.push(songEvents(s, compiled, 0, BEATS + 8, SR));
  const frames = Math.round((BEATS * 60 / BPM + 3 + (tempoChange ? 4 * (60 / 120 - 60 / 145) : 0)) * SR);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 128) core.render(at, Math.min(128, frames - at), out, at);
  return out;
}
async function measure() {
  const temp = mkdtempSync(join(tmpdir(), "delay3d-cpu-"));
  try {
    for (const id of ["psybass", "delay3d"]) cpSync(join(wam, id), join(temp, id), { recursive: true });
    await faust2wasmFiles(join(root, "packages/synth-dsp/test/fixtures/proeq-v0.1.0.dsp"), join(temp, "proeq"), ["-ftz", "2"], true);
    writeFileSync(join(temp, "proeq/descriptor.json"), JSON.stringify({ isInstrument: false, sharedModule: "dsp-module.wasm" }));
    const rows = [];
    for (const mode of [0, 1]) {
      const reference = measureCpu(temp, "proeq");
      const measured = measureCpu(temp, "delay3d", { params: { mode, mix: 1, tap_count: 4, orbit_depth: 60, feedback: 0.95, drive: 1, diffusion: 1 } });
      rows.push({ mode: mode === 0 ? "headphones" : "speakers", pc: measured, reference, phone: measured.percentOfCore * 4.335 / reference.percentOfCore });
    }
    const descriptorPath = join(wam, "delay3d/descriptor.json");
    const descriptor = JSON.parse(readFileSync(descriptorPath, "utf8"));
    // Every CPU number in the shipped descriptor is in phone units; raw PC records stay in ignored evidence/LABS.
    const phoneModes = rows.map((r) => ({ mode: r.mode, percentOfCore: r.phone, runs: r.pc.runs.map((v) => v * 4.335 / r.reference.percentOfCore) }));
    descriptor.cpu = { ...rows[0]!.pc, percentOfCore: Math.max(...rows.map((r) => r.phone)), runs: phoneModes[0]!.runs, device: "phone-core estimate calibrated to Pro EQ 0.1.0 = 4.335%", method: "EngineCore, 5 alternating 20-second runs per mode (4 taps, orbit/drive/diffusion on) and same-session Pro EQ 0.1.0 reference; new_pc × 4.335 / reference_pc", modes: phoneModes };
    writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
    writeFileSync(join(outDir, "cpu.json"), JSON.stringify(rows, null, 2) + "\n");
    console.log("CPU", JSON.stringify(rows, null, 2));

    // Probe the EXACT compiled shaper isolated from the loop's filtering/repetition.
    // 5 kHz at amplitude 0.5, drive 1; fifth harmonic 25 kHz folds to 23 kHz.
    const source = readFileSync(join(root, "packages/synth-dsp/dsp/delay3d.dsp"), "utf8")
      .replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (line, lib: string) => lib === "stdfaust.lib" ? line : readFileSync(join(root, "packages/synth-dsp/dsp", lib), "utf8"))
      .replace(/^process =.*$/m, "process = _,_ : d3_saturate,d3_saturate;");
    writeFileSync(join(temp, "shaper.dsp"), source);
    await faust2wasmFiles(join(temp, "shaper.dsp"), join(temp, "shaper"), ["-ftz", "2"], true);
    const meta = JSON.parse(readFileSync(join(temp, "shaper/dsp-meta.json"), "utf8")) as FaustMetaJson;
    const m = openInstance(readFileSync(join(temp, "shaper/dsp-module.wasm")), meta);
    m.set(parameterList(meta).find((p) => p.name === "drive")!.index, 1);
    let fundamentalR = 0, fundamentalI = 0, aliasR = 0, aliasI = 0;
    for (let at = 0; at < SR; at += 128) {
      for (let j = 0; j < 128; j++) m.input(0)[j] = m.input(1)[j] = 0.5 * Math.sin(2 * Math.PI * 5000 * (at + j) / SR);
      m.compute();
      for (let j = 0; j < 128; j++) {
        const v = m.output(0)[j]!, t = (at + j) / SR;
        fundamentalR += v * Math.cos(2 * Math.PI * 5000 * t); fundamentalI += v * Math.sin(2 * Math.PI * 5000 * t);
        aliasR += v * Math.cos(2 * Math.PI * 23000 * t); aliasI += v * Math.sin(2 * Math.PI * 23000 * t);
      }
    }
    const alias = { drive: 1, inputHz: 5000, inputPeak: 0.5, foldedHz: 23000, dBc: db(Math.hypot(aliasR, aliasI) / Math.hypot(fundamentalR, fundamentalI)), method: "Isolated actual compiled 1x rational shaper; coherent 1 s, fifth harmonic folding (not total alias energy or the filtered full feedback loop)" };
    writeFileSync(join(outDir, "alias.json"), JSON.stringify(alias, null, 2) + "\n"); console.log("Aliasing", alias);
    // Six ten-second windows of an excited, then silent tail. Costs are evidence, never pinned tests.
    const delayMeta = JSON.parse(readFileSync(join(wam, "delay3d/dsp-meta.json"), "utf8")) as FaustMetaJson;
    const delayCode = new WebAssembly.Module(readFileSync(join(wam, "delay3d/dsp-module-shared.wasm")));
    const silent = [0, 1].map((mode) => {
      const dsp = openInstance(delayCode, delayMeta), names = new Map(parameterList(delayMeta).map((p) => [p.name, p.index]));
      for (const [name, value] of Object.entries({ mode, feedback: 0.95, sync: 0, time_ms: 10, mix: 1 })) dsp.set(names.get(name)!, value);
      for (let block = 0; block < 750; block++) { for (let c = 0; c < 2; c++) dsp.input(c).fill(block < 375 ? 0.1 : 0); dsp.compute(); }
      const windows = Array.from({ length: 6 }, () => { const t0 = performance.now(); for (let block = 0; block < 3750; block++) dsp.compute(); return performance.now() - t0; });
      const sorted = [...windows].sort((a, b) => a - b), median = (sorted[2]! + sorted[3]!) / 2;
      return { mode, windowsMs: windows, medianMs: median, maxVsMedianPercent: (Math.max(...windows) / median - 1) * 100 };
    });
    writeFileSync(join(outDir, "silent-tail-cpu.json"), JSON.stringify(silent, null, 2) + "\n"); console.log("Silent tail CPU", silent);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
function auditions() {
  const presets = readdirSync(presetDir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(presetDir, f), "utf8")));
  const rows = [];
  const save = (name: string, out: Float32Array[]) => writeWav(join(outDir, name), out, "f32");
  for (const source of ["bass", "lead"] as const) {
    const dry = render(source); save(`${source}-bypass.wav`, dry);
    for (const mode of [0, 1]) for (const preset of presets) {
      const out = render(source, { ...preset.params, mode }, false, preset.id === "kick-ducked-dub");
      const difference = out.map((c, ch) => Float32Array.from(c, (v, i) => v - dry[ch]![i]!));
      const dryLufs = lufs(dry)!, processedLufs = lufs(out)!, trimDb = dryLufs - processedLufs;
      const matched = out.map((c) => Float32Array.from(c, (v) => v * 10 ** (trimDb / 20)));
      const name = `${source}-${preset.id}-${mode ? "speakers" : "headphones"}`;
      save(`${name}.wav`, out); save(`${name}-matched.wav`, matched); save(`${name}-mono.wav`, mono(out)); save(`${name}-difference.wav`, difference);
      rows.push({ source, preset: preset.name, mode: mode ? "speakers" : "headphones", bypassLufs: dryLufs, processedLufs, deltaLu: processedLufs - dryLufs, peakDbfs: db(peak(out)), differenceRmsDbfs: db(rms(difference)), differenceToBypassDb: db(rms(difference) / rms(dry)), monoDbVsStereoMeanPower: db(rms(mono(out)) / rms(out)), matchedTrimDb: trimDb, file: `${name}.wav` });
    }
  }
  // Additional soloed bass and lead cases; all rendered through the engine.
  const extras = [
    { name: "kick-key-duck", source: "lead" as const, params: { duck: 0.7 }, key: true },
    { name: "spread-zero", source: "bass" as const, params: { spread: 0 } },
    { name: "spread-two", source: "bass" as const, params: { spread: 2 } },
    { name: "orbit-on", source: "bass" as const, params: { orbit_depth: 25, orbit_sync: 9 } },
    { name: "diffusion-on", source: "lead" as const, params: { diffusion: 0.7, feedback: 0.6 } },
    { name: "self-duck", source: "lead" as const, params: { duck: 0.7 } },
    { name: "tempo-120-to-145", source: "lead" as const, params: {}, tempo: true },
  ];
  const extraRows = [];
  for (const mode of [0, 1]) for (const e of extras) {
    const audio = render(e.source, { ...e.params, mode }, e.tempo, e.key), dry = render(e.source, undefined, e.tempo);
    const difference = audio.map((c, ch) => Float32Array.from(c, (v, i) => v - dry[ch]![i]!));
    const file = `${e.source}-${e.name}-${mode ? "speakers" : "headphones"}.wav`;
    save(file, audio);
    if (e.tempo && mode === 0) save("lead-tempo-120-to-145-bypass.wav", dry);
    extraRows.push({ file, bypassLufs: lufs(dry), processedLufs: lufs(audio), deltaLu: lufs(audio)! - lufs(dry)!, peakDbfs: db(peak(audio)), differenceToBypassDb: db(rms(difference) / rms(dry)), monoDbVsStereoMeanPower: db(rms(mono(audio)) / rms(audio)) });
  }
  writeFileSync(join(outDir, "extras.json"), JSON.stringify(extraRows, null, 2) + "\n");
  writeFileSync(join(outDir, "presets.json"), JSON.stringify(rows, null, 2) + "\n");
  writeFileSync(join(outDir, "LISTEN.txt"), "Headphones files use SADIE II KU100 binaural filtering: judge horizontal placement only on headphones. Speakers mode has no HRIR or interaural delay. Rear/front discrimination depends on your ears; no elevation is implemented. Start with Slapback centre, then Psy dotted ping and Huge spiral. Files are soloed, with matched and mono alternatives; LUFS/difference are in presets.json. These are 48 kHz renders.\n");
  console.log(JSON.stringify(rows, null, 2));
}
if (process.argv.includes("--measure")) await measure();
else auditions();
