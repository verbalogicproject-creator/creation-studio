// FX1 auditions and reproducible engine CPU measurements. Local DSP only.
// node --import tsx packages/synth-dsp/scripts/audition-psyfx.ts [--cpu] [--stages]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent, type ModuleCode, type Program } from "../../synth/src/engine/core.ts";
import { loadModuleCode, wamDir } from "../../synth/src/node/faust.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { measureCpu, median, runner, type Cpu } from "./measure.ts";

export const SR = 48000;
export const BPM = 145;
const B = 128;
const root = path.resolve(import.meta.dirname, "../../..");
const outDir = path.join(root, "auditions");
export type PsyfxNote = { start: number; duration: number; pitch: number; velocity?: number };

export function psyfxProgram(params: Record<string, number> = {}, voices = 4, code = loadModuleCode("psyfx")): Program {
  return { modules: { psyfx: code }, buffers: 1, output: 0,
    units: [{ kind: "instrument", key: "i", type: "psyfx", voices, out: 0 }], params: { i: { bpm: BPM, ...params } } };
}

/** The DAW's offline engine: events land at individual samples, including voice steals. */
export function renderPsyfx(params: Record<string, number>, seconds: number, notes: PsyfxNote[], extra: EngineEvent[] = [], voices = 4, code?: ModuleCode): Float32Array[] {
  const core = new EngineCore(psyfxProgram(params, voices, code), SR);
  const events: EngineEvent[] = notes.flatMap((n) => [
    { frame: Math.round(n.start * SR), key: "i", midi: [0x90, n.pitch, Math.round((n.velocity ?? 0.85) * 127)] as [number, number, number] },
    { frame: Math.round((n.start + n.duration) * SR), key: "i", midi: [0x80, n.pitch, 0] as [number, number, number] },
  ]);
  core.push([...events, ...extra]);
  const frames = Math.round(seconds * SR), out = [new Float32Array(frames), new Float32Array(frames)];
  const block = [new Float32Array(B), new Float32Array(B)];
  for (let at = 0; at < frames; at += B) {
    const n = Math.min(B, frames - at);
    core.render(at, n, block);
    for (let c = 0; c < 2; c++) out[c]!.set(block[c]!.subarray(0, n), at);
  }
  return out;
}

export function audioLevel(channels: Float32Array[]) {
  let peak = 0, sum = 0, count = 0;
  for (const channel of channels) for (const x of channel) {
    if (!Number.isFinite(x)) throw new Error("Non-finite audition audio");
    peak = Math.max(peak, Math.abs(x)); sum += x * x; count++;
  }
  return { peakDbFS: 20 * Math.log10(Math.max(1e-30, peak)), rmsDbFS: 10 * Math.log10(Math.max(1e-30, sum / count)) };
}

const allFx = { phaser: 0.6, flanger: 0.35, chorus: 0.45, shifter: 0.3, comb_vox: 0.35 };
const bar = 240 / BPM;
export const AUDITIONS: { file: string; seconds: number; params: Record<string, number>; notes: PsyfxNote[] }[] = [
  { file: "psyfx-4bar-riser.wav", seconds: 4 * bar + 0.5, params: { length: 4, ...allFx, level: -2 }, notes: [{ start: 0, duration: 4 * bar, pitch: 60 }] },
  { file: "psyfx-2bar-downlifter.wav", seconds: 2 * bar + 0.5, params: { mode: 1, length: 2, ...allFx, level: -1 }, notes: [{ start: 0, duration: 2 * bar, pitch: 60 }] },
  ...[90, 240, 650].map((ms, i) => ({ file: `psyfx-zap-${i + 1}.wav`, seconds: ms / 1000 + 0.4,
    params: { mode: 2, zap_ms: ms, white: 0.15, pink: 0, tone: 0.8, tone_shape: 0.3, ring: 0.5,
      pitch_start: 36, pitch_end: -24, cutoff_start: 16000, cutoff_end: 250, amp_start: 1, amp_end: 0.15,
      shifter: 0.25, flanger: 0.4, fx_depth_start: 0.8, fx_depth_end: 0.2, level: -2 },
    notes: [{ start: 0, duration: ms / 1000, pitch: 57 + i * 5 }] })),
  { file: "psyfx-impact.wav", seconds: 1.5, params: { mode: 3, zap_ms: 750, sub: 1, sub_drop: 36, sub_decay: 0.45,
    white: 0.8, pink: 0.4, tone: 0.1, amp_start: 1, amp_end: 0.02, cutoff_start: 16000, cutoff_end: 180,
    phaser: 0.2, comb_vox: 0.3, fx_depth_start: 0.3, fx_depth_end: 0, level: -14 }, notes: [{ start: 0, duration: 0.75, pitch: 48 }] },
  { file: "psyfx-8bar-texture.wav", seconds: 8 * bar + 0.5, params: { mode: 4, length: 2,
    white: 0.15, pink: 0.5, crackle: 0.7, tone: 0.35, ring: 0.45, noise_density: 110,
    filter_mode: 7, ...allFx, tail_mode: 1, vox_mouth: 0.8, vox_bite: 0.7,
    fx_depth_start: 0.35, fx_depth_end: 1, pan_start: -0.7, pan_end: 0.7,
    mod1_source: 0, mod1_dest: 0, mod1_amount: 0.25, lfo1_sync: 7, lfo1_shape: 4,
    mod2_source: 1, mod2_dest: 2, mod2_amount: 0.25, lfo2_sync: 2,
    mod3_source: 0, mod3_dest: 7, mod3_amount: 0.6, level: 6 }, notes: [{ start: 0, duration: 8 * bar, pitch: 55 }] },
];

// Same warmed, held-minus-idle method as measure.ts, with an explicit sounding
// texture and every effect on. A one-shot's gate can stay up after its sound ends.
export function measureProgram(code: ModuleCode, params: Record<string, number>, dryCode?: ModuleCode): Cpu {
  const program = psyfxProgram(params, 4, code);
  const notes: EngineEvent[] = [48, 55, 60, 67].map((pitch) => ({ frame: 0, key: "i", midi: [0x90, pitch, 110] }));
  const held = runner(program, notes);
  // Alternate isolated stages against a SOUNDING dry probe. Subtracting two
  // separately measured medians made small stages disappear into timing drift.
  const baseline = dryCode ? runner(psyfxProgram(params, 4, dryCode), notes) : runner(program, []);
  const seconds = 20, reps = 5;
  const runs: number[] = [];
  for (let i = 0; i < reps; i++) runs.push((held(seconds) - baseline(seconds)) / (seconds * 1000) * 100 / 4);
  return { percentOfCore: median(runs), per: "voice", runs, seconds, sampleRate: SR, blockFrames: B,
    device: `${process.arch}, Node ${process.versions.node.split(".")[0]}`, date: new Date().toISOString().slice(0, 10),
    method: `EngineCore, 4 held texture notes minus ${dryCode ? "a sounding dry-chain probe" : "the same program asleep"}, divided by 4; five alternating 20 s runs after 2 s warm-up, median` };
}

async function cpuReport(stages: boolean) {
  const reference = measureCpu(wamDir, "proeq"); // read only: Pro EQ's phone descriptor is preserved
  const params = { mode: 4, length: 1, fx_depth_start: 1, fx_depth_end: 1,
    phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1, tail_mode: 0 };
  const cpu = measureProgram(loadModuleCode("psyfx"), params);
  const factor = 4.335 / reference.percentOfCore;
  const phone = (pc: number) => Number((pc * factor).toFixed(3));
  const report: Record<string, unknown> = { referencePc: reference, allFxPc: cpu, phonePerVoice: phone(cpu.percentOfCore),
    phoneFourVoices: phone(cpu.percentOfCore * 4), stagePc: {} };
  if (stages) {
    // Compile isolated stage probes in scratch; never touch FX0 or ship probes.
    // @ts-expect-error faustwasm ships this JS helper without declarations.
    const { default: compile } = await import("@grame/faustwasm/src/faust2wasmFiles.js");
    const dspDir = path.resolve(import.meta.dirname, "../dsp");
    const raw = fs.readFileSync(path.join(dspDir, "psyfx.dsp"), "utf8");
    const source = raw.replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (whole, name: string) =>
      name === "stdfaust.lib" ? whole : fs.readFileSync(path.join(dspDir, name), "utf8"));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cs-fx1-cpu-"));
    const expressions: Record<string, string> = {
      dry: "x",
      phaser: raw.includes("pfx_phaser8(")
        ? "pfx_phaser8(feedback, 900, 650, fx_rate, fx_sync, bpm, 0, side * 0.5, x)"
        : "mfx_phaser(8, feedback, 900, 650, fx_rate, fx_sync, bpm, 0, side * 0.5, x)",
      flanger: "mfx_flanger(3, 2.5, feedback, 1, fx_rate, fx_sync, bpm, 0, side * 0.5, x)",
      chorus: "mfx_chorus(4, 18, 5, 1, 1, fx_rate, fx_sync, bpm, 1, side, x)",
      shifter: "mfx_shifter(shift_hz, feedback, side * 0.25, x)",
      comb: "mfx_comb(0.8, feedback, 0, comb_hz, 69, x)",
      vox: "vxl_channel(600, 1040, vox_mouth, vox_bite, 1, 1, x)",
    };
    const stagePc: Record<string, number> = {};
    const stageIncrementPc: Record<string, Cpu> = {};
    let dryCode: ModuleCode | undefined;
    try {
      for (const [name, expression] of Object.entries(expressions)) {
        const probe = source.replace(/^chain\(side\) = .*;$/m, `chain(side, x) = ${expression};`);
        const file = path.join(tmp, `${name}.dsp`), dir = path.join(tmp, name);
        fs.writeFileSync(file, probe);
        await compile(file, dir, ["-ftz", "2"], true);
        const code = { module: new WebAssembly.Module(fs.readFileSync(path.join(dir, "dsp-module.wasm"))),
          meta: JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) };
        const measured = measureProgram(code, params, dryCode);
        if (name === "dry") {
          dryCode = code;
          stagePc[name] = measured.percentOfCore;
        } else {
          stageIncrementPc[name] = measured;
          stagePc[name] = stagePc.dry! + measured.percentOfCore;
        }
        console.log(`CPU probe ${name}: ${measured.percentOfCore.toFixed(3)}% PC per voice${name === "dry" ? " (base)" : " (increment over sounding dry)"}`);
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    report.stagePc = stagePc;
    report.stageIncrementPc = stageIncrementPc;
    report.stagePhoneIncrementPerVoice = Object.fromEntries(Object.entries(stageIncrementPc)
      .map(([name, measured]) => [name, phone(measured.percentOfCore)]));
  }
  const descriptorPath = path.join(wamDir, "psyfx/descriptor.json");
  const descriptor = JSON.parse(fs.readFileSync(descriptorPath, "utf8"));
  descriptor.cpu = { ...cpu, percentOfCore: phone(cpu.percentOfCore), runs: cpu.runs.map(phone),
    device: "phone-core estimate from x64 PC against Pro EQ's 4.335% phone measurement",
    method: `${cpu.method}; PC × 4.335 / ${reference.percentOfCore} (Pro EQ PC)` };
  fs.writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
  fs.writeFileSync(path.join(outDir, "psyfx-cpu.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const levels = [];
  for (const audition of AUDITIONS) {
    const audio = renderPsyfx(audition.params, audition.seconds, audition.notes);
    const level = audioLevel(audio);
    fs.writeFileSync(path.join(outDir, audition.file), encodeWav(audio, SR, { format: "f32" }));
    levels.push({ file: audition.file, seconds: audition.seconds, ...level });
    console.log(`${audition.file}: peak ${level.peakDbFS.toFixed(2)} dBFS, RMS ${level.rmsDbFS.toFixed(2)} dBFS`);
  }
  fs.writeFileSync(path.join(outDir, "psyfx-levels.json"), JSON.stringify(levels, null, 2) + "\n");
  if (process.argv.includes("--cpu")) await cpuReport(process.argv.includes("--stages"));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
