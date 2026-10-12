// Compile diagnostic probes in scratch and compare both builds in one session.
// node --import tsx packages/synth-dsp/scripts/profile-psyfx-opt.ts <baseline-root> [--components]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// @ts-expect-error Faust's JS compiler helper has no declarations.
import compile from "@grame/faustwasm/src/faust2wasmFiles.js";
import { type ModuleCode, type Program, type EngineEvent } from "../../synth/src/engine/core.ts";
import { loadModuleCode, wamDir } from "../../synth/src/node/faust.ts";
import { parsePsyfxSeq, seedOf } from "../../synth/src/index.ts";
import { measureCpu, median, runner, type Cpu } from "./measure.ts";
import { measureProgram, psyfxProgram } from "./audition-psyfx.ts";
import { FX2_PATTERN } from "./audition-psyfxseq.ts";

const root = process.argv[2];
if (!root) throw new Error("Give the baseline root (psyfx/ module and dsp/ sources)");
const outDir = path.resolve(import.meta.dirname, "../../../auditions/fxopt");
fs.mkdirSync(outDir, { recursive: true });
const params = { mode: 4, length: 1, fx_depth_start: 1, fx_depth_end: 1,
  phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1, tail_mode: 0 };
function load(dir: string): ModuleCode {
  return { module: new WebAssembly.Module(fs.readFileSync(path.join(dir, "dsp-module.wasm"))),
    meta: JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) };
}
const before = load(path.join(root, "psyfx")), after = loadModuleCode("psyfx");
function seqProgram(code: ModuleCode, on: boolean) {
  const p = psyfxProgram({ ...params, seq_on: Number(on), seq_swing: 0.3,
    mod1_source: 5, mod1_dest: 0, mod1_amount: 1, mod2_source: 6, mod2_dest: 1, mod2_amount: 0.5,
    mod3_source: 7, mod3_dest: 3, mod3_amount: 0.5 }, 4, code);
  const unit = p.units[0]!;
  if (unit.kind === "instrument") unit.seq = { pattern: parsePsyfxSeq({ ...FX2_PATTERN,
    lanes: { ...FX2_PATTERN.lanes, gate: Array(16).fill(1), prob: Array(16).fill(1) } }), seed: seedOf("42:i") };
  p.seqClock = { tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 4 } };
  return p;
}
const notes: EngineEvent[] = [48, 55, 60, 67].map((pitch) => ({ frame: 0, key: "i", midi: [0x90, pitch, 110] }));
function paired(a: Program, b: Program) {
  const ah = runner(a, notes), ai = runner(a, []), bh = runner(b, notes), bi = runner(b, []);
  const oldRuns: number[] = [], newRuns: number[] = [], savings: number[] = [];
  for (let i = 0; i < 5; i++) {
    // Reverse A/B order on alternate pairs to limit clock/thermal drift.
    let av: number, bv: number;
    if (i % 2) { bv = bh(20) - bi(20); av = ah(20) - ai(20); }
    else { av = ah(20) - ai(20); bv = bh(20) - bi(20); }
    oldRuns.push(av / 20000 * 100 / 4); newRuns.push(bv / 20000 * 100 / 4);
    savings.push((av - bv) / 20000 * 100 / 4);
  }
  return { before: median(oldRuns), after: median(newRuns), saved: median(savings), oldRuns, newRuns, savings };
}
const reference = measureCpu(wamDir, "proeq");
const componentsOnly = process.argv.includes("--components-only");
const full = componentsOnly ? undefined : paired(psyfxProgram(params, 4, before), psyfxProgram(params, 4, after));
const seq = componentsOnly ? undefined : paired(seqProgram(before, true), seqProgram(after, true));
const seqIncrement = componentsOnly ? undefined : paired(seqProgram(after, false), seqProgram(after, true));
const phone = (pc: number) => Number((pc * 4.335 / reference.percentOfCore).toFixed(3));
const report: Record<string, unknown> = { referencePc: reference, fullPc: full, seqPc: seq, seqIncrementPc: seqIncrement,
  ...(seq ? { beforePhone: phone(seq.before), afterPhone: phone(seq.after), fourVoicesPhone: phone(seq.after * 4) } : {}),
  method: "48 kHz EngineCore, 128 frames, four held Texture notes minus asleep / 4; five alternating/reversed A/B 20 s runs after 2 s warm-up" };
console.log(JSON.stringify(report));
if (process.argv.includes("--components") || componentsOnly) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cs-fxopt-probes-"));
  const components: Record<string, unknown> = {};
  try {
    for (const [label, dspDir] of [["before", path.join(root, "dsp")], ["after", path.resolve(import.meta.dirname, "../dsp")]]) {
      const raw = fs.readFileSync(path.join(dspDir!, "psyfx.dsp"), "utf8");
      const source = raw.replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (whole, name: string) =>
        name === "stdfaust.lib" ? whole : fs.readFileSync(path.join(dspDir!, name), "utf8"));
      const expressions = {
        sources: "src <: _, _", // includes pitch/curves/LFO prerequisites used by sources
        curves: "pitchSweep + cutSweep + ampSweep + panSweep + fxSweep <: _, _",
        lfos: "lfo1, lfo2", // two LFOs, including shape 4 S&H
        sub: "subOsc <: _, _", // burst/sub decay and phase prerequisites
        sequencer: "seqAmp, seq_on * (seqPitch + seqFilter + seqFx)", // DSP only; host delta is separate
        sourceFilter: "src : mfl_drive(pfx_glide(drive : ba.db2linear)) : filterBlock <: _, _",
        dry: "src : mfl_drive(pfx_glide(drive : ba.db2linear)) : filterBlock : (_ <: _, _) : output",
      };
      const stats: Record<string, Cpu> = {};
      let sources: ModuleCode | undefined;
      for (const [name, expression] of Object.entries(expressions)) {
        const dir = path.join(tmp, `${label}-${name}`), file = `${dir}.dsp`;
        // Even an isolated control probe is a real instrument in EngineCore:
        // retain all three hidden note controls so noteOn cannot write offset 0.
        fs.writeFileSync(file, source.replace(/^process = .*;$/m, `process = (${expression}) : attach(_, freq + gain + gate), _;`));
        await compile(file, dir, ["-ftz", "2"], true);
        const code = load(dir);
        const diagnostic = { ...params, sub: 1, lfo1_shape: 4, lfo2_shape: 0, seq_on: 1 };
        stats[name] = measureProgram(code, diagnostic, name === "sourceFilter" ? sources : undefined);
        if (name === "sources") sources = code;
        console.log(`${label} ${name}: ${stats[name]!.percentOfCore.toFixed(6)}% PC per voice`);
      }
      components[label!] = stats;
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  report.componentsPc = components;
}
if (seq) {
  const descriptorPath = path.join(wamDir, "psyfx/descriptor.json");
  const descriptor = JSON.parse(fs.readFileSync(descriptorPath, "utf8"));
  descriptor.cpu = { percentOfCore: phone(seq.after), per: "voice", runs: seq.newRuns.map(phone), seconds: 20,
    sampleRate: 48000, blockFrames: 128, date: new Date().toISOString().slice(0, 10),
    device: `phone-core estimate from ${process.arch}, Node ${process.versions.node.split(".")[0]} against Pro EQ's 4.335% phone measurement`,
    method: `${report.method}; sequencer enabled, three matrix lanes, all FX; PC × 4.335 / ${reference.percentOfCore} (Pro EQ PC)` };
  fs.writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
}
fs.writeFileSync(path.join(outDir, componentsOnly ? "components.json" : "cpu.json"), JSON.stringify(report, null, 2) + "\n");
