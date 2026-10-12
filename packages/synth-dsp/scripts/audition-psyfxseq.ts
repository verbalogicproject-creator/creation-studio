// FX2: solo/offline A/B and the DAW's warmed, alternating CPU method. No network.
// node --import tsx packages/synth-dsp/scripts/audition-psyfxseq.ts [--cpu --baseline-dir <saved FX1 module directory>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Song, parsePsyfxSeq, seedOf, type PsyfxPattern } from "../../synth/src/index.ts";
import { renderSongToFile } from "../../synth/src/node/render.ts";
import { loadModuleCode, wamDir } from "../../synth/src/node/faust.ts";
import type { ModuleCode, EngineEvent, Program } from "../../synth/src/engine/core.ts";
import { psyfxProgram } from "./audition-psyfx.ts";
import { median, measureCpu, runner, type Cpu } from "./measure.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const outDir = path.join(root, "auditions");
const BASELINE = "be97ed299500ff4d0b347a64bbc10452ea684e7b";
const pitch = [0, 12, -7, 24, -12, 7, 0, 19, -24, 5, 12, 0, 7, -5, 24, 0];
export const FX2_PATTERN = parsePsyfxSeq({ swing: 0.3, lanes: { pitch,
  filter: pitch.map((_, i) => i / 15), fx: pitch.map((_, i) => (i % 4) / 3),
  gate: pitch.map((_, i) => i % 4 === 3 ? 0 : 1), prob: pitch.map((_, i) => i % 5 ? 1 : 0.7) } });
export const FX2_PARAMS = { mode: 4, length: 2, white: 0.12, pink: 0.15, tone: 0.8, ring: 0.2,
  tone_shape: 0.4, pitch_start: 0, pitch_end: 0, cutoff_start: 700, cutoff_end: 700,
  amp_start: 0.8, amp_end: 0.8, fx_depth_start: 0.1, fx_depth_end: 0.1,
  phaser: 0.5, flanger: 0.25, chorus: 0.3, shifter: 0.12, comb_vox: 0.2,
  mod1_source: 5, mod1_dest: 0, mod1_amount: 1, mod2_source: 6, mod2_dest: 1, mod2_amount: 0.75,
  mod3_source: 7, mod3_dest: 3, mod3_amount: 0.85, level: -4 };
export function fx2Song(on: boolean): Song {
  return Song.parse({ schemaVersion: 2, id: "fx2-audition", seed: 42, title: "FX2 solo comparison", created: "2026-10-12", updated: "2026-10-12",
    tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 8 },
    channels: [{ id: "fx", name: "Psy FX", kind: "instrument", volDb: 0,
      instrument: { nodes: [{ id: "voice", module: { id: "psyfx", version: "0.2.0" }, state: { params: { ...FX2_PARAMS, seq_on: Number(on) }, data: { seq: FX2_PATTERN } } }],
        edges: [{ id: "voice-out", kind: "audio", from: { node: "voice", port: "out" }, to: { node: "out", port: "in" } }] } }],
    patterns: [{ id: "held", kind: "midi", name: "Held texture", lengthBeats: 8, notes: { fx: [{ id: "note", pitch: 60, start: 0, duration: 8, velocity: 0.85 }] } }],
    lanes: [{ id: "fx-lane", name: "FX", blocks: [{ id: "held-block", pattern: "held", start: 0, length: 8 }] }],
    master: { inserts: { nodes: [], edges: [], macros: [] }, volDb: 0 },
  });
}
function cpuProgram(code: ModuleCode, on: boolean): Program {
  const params = { mode: 4, length: 1, fx_depth_start: 1, fx_depth_end: 1,
    phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1, tail_mode: 0, seq_on: Number(on),
    seq_steps: 16, seq_rate: 0, seq_swing: 0.3,
    ...(on ? { mod1_source: 5, mod1_dest: 0, mod1_amount: 1, mod2_source: 6, mod2_dest: 1, mod2_amount: 0.5,
      mod3_source: 7, mod3_dest: 3, mod3_amount: 0.5 } : {}) };
  const p = psyfxProgram(params, 4, code);
  if (on) {
    const unit = p.units[0]!;
    const pattern: PsyfxPattern = { ...FX2_PATTERN, lanes: { ...FX2_PATTERN.lanes, gate: Array(16).fill(1), prob: Array(16).fill(1) } };
    if (unit.kind === "instrument") unit.seq = { pattern, seed: seedOf("42:i") };
    p.seqClock = { tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 4 } };
  }
  return p;
}
function measure(p: Program): Cpu {
  const notes: EngineEvent[] = [48, 55, 60, 67].map((n) => ({ frame: 0, key: "i", midi: [0x90, n, 110] }));
  const held = runner(p, notes), idle = runner(p, []), runs: number[] = [];
  for (let i = 0; i < 5; i++) runs.push((held(20) - idle(20)) / 20000 * 100 / 4);
  return { percentOfCore: median(runs), per: "voice", runs, seconds: 20, sampleRate: 48000, blockFrames: 128,
    device: `${process.arch}, Node ${process.versions.node.split(".")[0]}`, date: new Date().toISOString().slice(0, 10),
    method: "EngineCore: 4 held Texture notes minus same program asleep / 4; five alternating 20 s runs after 2 s warm-up, median" };
}
function cpu() {
  const tmp = process.argv[process.argv.indexOf("--baseline-dir") + 1];
  if (!process.argv.includes("--baseline-dir") || !tmp) throw new Error("CPU A/B needs --baseline-dir with FX1 dsp-module.wasm and dsp-meta.json");
  {
    const old: ModuleCode = { module: new WebAssembly.Module(fs.readFileSync(path.join(tmp, "dsp-module.wasm"))), meta: JSON.parse(fs.readFileSync(path.join(tmp, "dsp-meta.json"), "utf8")) };
    const reference = measureCpu(wamDir, "proeq");
    const before = measure(cpuProgram(old, false));
    const afterOff = measure(cpuProgram(loadModuleCode("psyfx"), false));
    const afterOn = measure(cpuProgram(loadModuleCode("psyfx"), true));
    const phone = (pc: number) => Number((pc * 4.335 / reference.percentOfCore).toFixed(3));
    const report = { baseline: BASELINE, referencePc: reference, beforePc: before, afterOffPc: afterOff, afterOnPc: afterOn,
      phoneBeforePerVoice: phone(before.percentOfCore), phoneAfterOffPerVoice: phone(afterOff.percentOfCore), phoneAfterOnPerVoice: phone(afterOn.percentOfCore),
      phoneAfterOnFourVoices: phone(afterOn.percentOfCore * 4) };
    const descriptorPath = path.join(wamDir, "psyfx/descriptor.json");
    const descriptor = JSON.parse(fs.readFileSync(descriptorPath, "utf8"));
    descriptor.cpu = { ...afterOn, percentOfCore: phone(afterOn.percentOfCore), runs: afterOn.runs.map(phone),
      device: `phone-core estimate from ${afterOn.device} against Pro EQ's 4.335% phone measurement`,
      method: `${afterOn.method}; sequencer on, three matrix lanes, all FX; PC × 4.335 / ${reference.percentOfCore} (Pro EQ PC)` };
    fs.writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
    fs.writeFileSync(path.join(outDir, "psyfxseq-cpu.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 2));
  }
}
function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const renders = [false, true].map((on) => renderSongToFile(fx2Song(on), path.join(outDir, `psyfxseq-${on ? "on" : "off"}.wav`), { from: 0, to: 8, tailSeconds: 0.2 }));
  fs.writeFileSync(path.join(outDir, "psyfxseq-renders.json"), JSON.stringify(renders, null, 2) + "\n");
  console.log(JSON.stringify(renders, null, 2));
  if (process.argv.includes("--cpu")) cpu();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
