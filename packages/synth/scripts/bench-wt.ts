// node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5
// Optional: --json (full measurement record), --audition /tmp/wt0-sweep.wav.
// All timings run serially in one Node render Worker, at the engine's 128-frame quantum.
// Oscillator cases plus complete WT1 EngineCore cases; Pro EQ calibrates phone units.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { BLOCK, type Program, type EngineEvent } from "../src/engine/core.ts";
import { analogTable, buildMips, WtVoice, type WtWarp } from "../src/engine/wt.ts";
import { wavetableData } from "../src/engine/wavetable.ts";
import { measureCpu, median, runner } from "../../synth-dsp/scripts/measure.ts";

const SR = 48000;
const PROEQ_PHONE = 4.335;
const VOICES = 8;
type Options = { seconds: number; reps: number; root: string; audition?: string };
type Row = { unison: number; warp: WtWarp; pcPercent: number; phonePercent: number; usPerBlock: number; runs: number[] };

function bench(options: Options) {
  const { seconds, reps, root } = options, dir = path.join(root, "apps/web/public/wam");
  const fm = JSON.parse(fs.readFileSync(path.join(dir, "fm/descriptor.json"), "utf8"));
  if (fm.cpu.per !== "voice") throw new Error("FM budget must be recorded per voice");
  const budget = fm.cpu.percentOfCore * VOICES;
  const blocks = Math.ceil(seconds * SR / BLOCK), audioMs = blocks * BLOCK / SR * 1000;
  const table = buildMips(analogTable(64), SR);
  parentPort!.postMessage({ progress: "Measuring Pro EQ reference before WT scenarios" });
  const before = measureCpu(dir, "proeq", { seconds, reps });
  const rows: Row[] = [];
  for (const unison of [1, 4, 8]) for (const warp of ["none", "bend"] as const) {
    const voices = Array.from({ length: VOICES }, (_, v) => new WtVoice(table, {
      frequency: 440 * 2 ** ((57 + 2 * v - 69) / 12), position: 0.37,
      unison, detune: 20, spread: 0.8, seed: v + 1, warp, warpAmount: 0.65,
    }));
    const l = new Float32Array(BLOCK), r = new Float32Array(BLOCK);
    let cursor = 0, checksum = 0;
    const run = (n: number, sounding: boolean) => {
      const start = performance.now();
      for (let block = 0; block < n; block++) {
        l.fill(0); r.fill(0);
        if (sounding) {
          // Moving the frame target every 128 samples keeps smoothing active, like a modulation lane.
          const position = 0.15 + 0.7 * ((cursor % 3750) / 3750);
          for (const voice of voices) { voice.setPosition(position); voice.render(BLOCK, l, r); }
          cursor++;
        }
        checksum += l[BLOCK - 1] + r[BLOCK - 1];
      }
      return performance.now() - start;
    };
    run(Math.ceil(2 * SR / BLOCK), true); run(Math.ceil(2 * SR / BLOCK), false);
    const runs: number[] = [];
    for (let rep = 0; rep < reps; rep++) {
      // Alternate order too, so neither the active nor baseline pass always runs first.
      let active: number, idle: number;
      if (rep % 2 === 0) { active = run(blocks, true); idle = run(blocks, false); }
      else { idle = run(blocks, false); active = run(blocks, true); }
      runs.push((active - idle) / audioMs * 100);
    }
    if (!Number.isFinite(checksum)) throw new Error("Non-finite benchmark output");
    const pcPercent = median(runs);
    if (pcPercent <= 0) throw new Error("Timing below baseline; rerun with longer measurement windows");
    const row = { unison, warp, pcPercent, phonePercent: 0, usPerBlock: pcPercent / 100 * BLOCK / SR * 1e6, runs };
    rows.push(row);
    parentPort!.postMessage({ progress: `8 voices x ${unison}, ${warp}: ${pcPercent.toFixed(3)}% PC block` });
  }
  const instrument: { scenario: string; pcPercent: number; phonePercent: number; runs: number[] }[] = [];
  for (const [scenario, params] of [
    ["two oscillators, 8 voices x 1, LP", { osc2_level: 0.4 }],
    ["two oscillators, 8 voices x 4, bend + ladder + LFO matrix", { osc2_level: 0.4, osc1_unison: 4, osc2_unison: 4, osc1_warp: 1, osc2_warp: 1, osc1_warp_amt: 0.65, osc2_warp_amt: 0.65, filter_mode: 4, filter_cutoff: 6000, mod1_source: 2, mod1_target: 1, mod1_depth: 0.3 }],
  ] as const) {
    const program: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData() }], params: { i: { amp_sustain: 1, level: -10, ...params } } };
    const events: EngineEvent[] = Array.from({ length: 8 }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, 57 + v * 2, 110] }));
    const active = runner(program, events), idle = runner(program, []), runs: number[] = [];
    for (let rep = 0; rep < reps; rep++) runs.push((active(seconds) - idle(seconds)) / (seconds * 1000) * 100);
    instrument.push({ scenario, pcPercent: median(runs), phonePercent: 0, runs });
    parentPort!.postMessage({ progress: `${scenario}: ${median(runs).toFixed(3)}% PC block` });
  }
  parentPort!.postMessage({ progress: "Measuring Pro EQ reference after WT scenarios" });
  const after = measureCpu(dir, "proeq", { seconds, reps });
  const proeqPc = median([...before.runs, ...after.runs]);
  if (proeqPc <= 0) throw new Error("Pro EQ reference below baseline");
  for (const row of rows) row.phonePercent = row.pcPercent * PROEQ_PHONE / proeqPc;
  for (const row of instrument) row.phonePercent = row.pcPercent * PROEQ_PHONE / proeqPc;
  const target = rows.filter((row) => row.unison === 4);
  const go = target.every((row) => row.phonePercent <= budget);
  if (options.audition) audition(options.audition);
  return {
    date: new Date().toISOString().slice(0, 10), node: process.version, device: os.cpus()[0]?.model,
    execution: "Node Worker, standalone oscillator kernels and complete WT1 EngineCore units", sampleRate: SR, blockFrames: BLOCK,
    seconds, actualAudioSeconds: audioMs / 1000, reps, frames: table.frameCount,
    mipBytes: table.levels.reduce((sum, level) => sum + level.byteLength, 0),
    method: "2 s audio warm-up, active minus cleared-buffer baseline, alternating runs; median. 8 held voices, MIDI 57..71, cubic phase + linear frame interpolation, frame targets moving every block; bend amount .65, detune 20 cents, stereo spread .8. Pro EQ references bracket all scenarios and use measureCpu/EngineCore.",
    proeq: { pcPercent: proeqPc, phonePercent: PROEQ_PHONE, before, after },
    fm: { perVoicePhonePercent: fm.cpu.percentOfCore, eightVoicePhonePercent: budget, descriptorDate: fm.cpu.date },
    rows, instrument, decision: go ? "GO: TypeScript oscillator fits the eight-voice FM budget at four unison, off and bend" : "NO-GO: four-unison oscillator exceeds the eight-voice FM budget; move the kernel to WASM",
    audition: options.audition,
  };
}

/** Offline raw-oscillator ear check, independent of registration: analog sweep, then a bend sweep. */
function audition(file: string): void {
  const seconds = 12, frames = seconds * SR, table = buildMips(analogTable(64), SR);
  const voice = new WtVoice(table, { frequency: 220, unison: 4, detune: 14, spread: 0.8, seed: 42 });
  const l = new Float32Array(frames), r = new Float32Array(frames);
  for (let at = 0; at < frames; at += BLOCK) {
    const time = at / SR;
    voice.setPosition(0.5 - 0.5 * Math.cos(time * Math.PI / 3));
    if (at === SR * 6) voice.setWarp("bend", 0.65);
    voice.render(Math.min(BLOCK, frames - at), l, r, at);
  }
  const wav = Buffer.alloc(44 + frames * 4);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    const fade = Math.min(1, i / (SR * 0.02), (frames - 1 - i) / (SR * 0.02));
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l[i] * 0.18 * fade)) * 32767), 44 + i * 4);
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i] * 0.18 * fade)) * 32767), 46 + i * 4);
  }
  fs.writeFileSync(file, wav);
}

async function main(): Promise<void> {
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
  const seconds = Number(arg("seconds") ?? 20), reps = Number(arg("reps") ?? 5);
  if (!Number.isFinite(seconds) || seconds < 1 || !Number.isInteger(reps) || reps < 3) throw new Error("Use --seconds >= 1 and integer --reps >= 3");
  const root = process.cwd(), script = path.join(root, "packages/synth/scripts/bench-wt.ts");
  const options: Options = { seconds, reps, root, audition: arg("audition") };
  // tsx's CJS hook loads this TypeScript module inside a genuine render Worker on Node 22.
  const worker = new Worker(`require("tsx/cjs"); require(${JSON.stringify(script)});`, { eval: true, workerData: options });
  const result = await new Promise<ReturnType<typeof bench>>((resolve, reject) => {
    let reported = false;
    worker.on("message", (message) => {
      if (message.progress) console.log(message.progress);
      else { reported = true; resolve(message.result); }
    });
    worker.on("error", reject);
    worker.on("exit", (code) => { if (code !== 0 || !reported) reject(new Error(`Benchmark Worker exited ${code}`)); });
  });
  console.log(`\n${result.device}, ${result.node}; ${reps} x ${seconds} s; 48 kHz / ${BLOCK} samples`);
  console.log(`Pro EQ PC ${result.proeq.pcPercent.toFixed(3)}% -> ${PROEQ_PHONE}% phone; FM 8-voice budget ${result.fm.eightVoicePhonePercent.toFixed(3)}% phone`);
  console.log("unison | warp | us/block | PC block % | phone core %");
  for (const row of result.rows) console.log(`${row.unison} | ${row.warp} | ${row.usPerBlock.toFixed(2)} | ${row.pcPercent.toFixed(3)} | ${row.phonePercent.toFixed(3)}`);
  console.log(result.decision);
  for (const row of result.instrument) console.log(`${row.scenario}: ${row.pcPercent.toFixed(3)}% PC, ${row.phonePercent.toFixed(3)}% phone`);
  if (process.argv.includes("--write-descriptor")) {
    const file = path.join(root, "apps/web/public/wam/wavetable/descriptor.json"), desc = JSON.parse(fs.readFileSync(file, "utf8"));
    const measured = result.instrument[0];
    desc.cpu = { percentOfCore: measured.phonePercent / VOICES, per: "voice", runs: measured.runs.map((v) => v * PROEQ_PHONE / result.proeq.pcPercent / VOICES), seconds, sampleRate: SR, blockFrames: BLOCK, device: `${result.device}; estimated phone units via Pro EQ`, date: result.date, method: `EngineCore in a Node Worker: 8 held notes, both oscillators enabled, one copy each, LP filter, amp sustain 1, output -10 dB; held minus asleep, divided by 8; ${reps} runs of ${seconds}s after 2s warm-up. PC result calibrated by 4.335 / ${result.proeq.pcPercent}. Unison and modulation cost extra.`, pcPercentPerVoice: measured.pcPercent / VOICES, proeqPc: result.proeq.pcPercent, phoneReference: PROEQ_PHONE };
    desc.cpuScenarios = result.instrument;
    fs.writeFileSync(file, JSON.stringify(desc, null, 2) + "\n");
  }
  if (result.audition) console.log(`Offline raw oscillator audition: ${result.audition}`);
  if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
}

if (isMainThread) void main().catch((error) => { console.error(error); process.exitCode = 1; });
else parentPort!.postMessage({ result: bench(workerData as Options) });
