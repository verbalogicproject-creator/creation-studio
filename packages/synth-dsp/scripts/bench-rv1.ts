// RV1 — benchmark Space 3D and shipped baselines by the EngineCore/measure.ts
// method. ONLY Space 3D's descriptor is written, in calibrated phone-core units.
// Raw PC results and tail safety go to git-ignored auditions/rv1-cpu.json. Run:
//   node --import tsx packages/synth-dsp/scripts/bench-rv1.ts
// Optional quicker local pass: --seconds 10 --reps 3
import fs from "node:fs";
import path from "node:path";
import { EngineCore, type EngineEvent, type ModuleCode, type Program } from "../../synth/src/engine/core.ts";
import { wamDir } from "../../synth/src/node/faust.ts";
import { measureCpu, median } from "./measure.ts";

const SR = 48000, BLOCK = 128;
const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : Number(process.argv[at + 1]);
};
const seconds = arg("seconds") ?? 20;
const reps = arg("reps") ?? 5;

type Candidate = { id: string; size: string; params: Record<string, number> };
const CANDIDATES: Candidate[] = [
  { id: "space", size: "3.0", params: { wet: 1, predelay: 200, decay: 30, size: 3, damping: 0 } },
  { id: "zita", size: "—", params: { wet: 1, predelay: 200, rt60_low: 15, rt60_mid: 15, hf_damping: 1500 } },
  { id: "room", size: "2.0", params: { wet: 1, predelay: 200, decay: 30, size: 2, damping: 0 } },
  { id: "space3d", size: "2.0", params: { wet: 1, predelay: 500, decay: 30, size: 2, low_mult: 2, high_mult: 2, mod_depth: 1, mod_rate: 3 } },
];

function load(type: string): ModuleCode {
  const dir = path.join(wamDir, type);
  const descriptor = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
  return {
    module: new WebAssembly.Module(fs.readFileSync(path.join(dir, descriptor.sharedModule))),
    meta: JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")),
  };
}

type Tail = { finite: boolean; subnormals: number; peakTailCpu: number; medianTailCpu: number; tailSeconds: number };

/** Loud 250 ms note, then 60 s of input silence. The engine and effect are the real benchmark path. */
function tailCheck(target: Candidate): Tail {
  const modules = { psybass: load("psybass"), [target.id]: load(target.id) };
  const program: Program = {
    modules,
    buffers: 2,
    output: 1,
    units: [
      { kind: "instrument", key: "i", type: "psybass", voices: 1, out: 0 },
      { kind: "effect", key: "z", type: target.id, in: [0], out: 1 },
    ],
    params: { i: { sustain: 1, cutoff: 5000, wave: 0.8, level: 3 }, z: target.params },
  };
  const events: EngineEvent[] = [
    { frame: 0, key: "i", midi: [0x90, 69, 127] },
    { frame: Math.round(SR / 4), key: "i", midi: [0x80, 69, 0] },
  ];
  const core = new EngineCore(program, SR);
  core.push(events);
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  let finite = true, subnormals = 0, at = 0;
  const costs: number[] = [];
  for (let second = 0; second < 60; second += 1) {
    const t0 = performance.now();
    const end = at + SR;
    for (; at < end; at += BLOCK) {
      core.render(at, BLOCK, out);
      for (const c of out) for (const sample of c) {
        if (!Number.isFinite(sample)) finite = false;
        const abs = Math.abs(sample);
        if (abs > 0 && abs < 1.17549435e-38) subnormals += 1;
      }
    }
    costs.push((performance.now() - t0) / 10); // ms per rendered second → % of one core
  }
  return { finite, subnormals, peakTailCpu: Math.max(...costs), medianTailCpu: median(costs), tailSeconds: costs.length };
}

const proeq = measureCpu(wamDir, "proeq", { seconds, reps });
console.log(`RV1 EngineCore benchmark at ${SR} Hz; ${seconds}s × ${reps} alternating CPU runs, all reverb settings at their largest decay/size.`);
console.log(`Pro EQ PC reference: ${proeq.percentOfCore.toFixed(3)}% of one core (runs ${proeq.runs.join(", ")}).`);
console.log("id\tpc_cpu_%\tphone_%\tsize\tlatency\t60s_tail_finite\tsubnormals\ttail_cpu_med/max_%");
const results: Record<string, unknown>[] = [];
for (const candidate of CANDIDATES) {
  const cpu = measureCpu(wamDir, candidate.id, { seconds, reps, params: candidate.params });
  const phone = cpu.percentOfCore * 4.335 / proeq.percentOfCore;
  const descriptor = JSON.parse(fs.readFileSync(path.join(wamDir, candidate.id, "descriptor.json"), "utf8"));
  const tail = tailCheck(candidate);
  results.push({ id: candidate.id, pc: cpu, phone, tail });
  if (candidate.id === "space3d") {
    descriptor.cpu = { ...cpu, percentOfCore: Number(phone.toFixed(3)), runs: cpu.runs.map((r) => Number((r * 4.335 / proeq.percentOfCore).toFixed(3))), device: `phone-core estimate (PC calibrated to Pro EQ = 4.335%); ${cpu.device}`, method: cpu.method + "; PC × 4.335 / Pro EQ PC; measured with maximum decay/size/motion" };
    fs.writeFileSync(path.join(wamDir, candidate.id, "descriptor.json"), JSON.stringify(descriptor, null, 2) + "\n");
  }
  console.log([
    candidate.id,
    cpu.percentOfCore.toFixed(3),
    phone.toFixed(3),
    candidate.size,
    descriptor.latency,
    tail.finite ? "yes" : "NO",
    tail.subnormals,
    `${tail.medianTailCpu.toFixed(3)}/${tail.peakTailCpu.toFixed(3)}`,
  ].join("\t"));
}

fs.mkdirSync(path.join(wamDir, "../../../../auditions"), { recursive: true });
fs.writeFileSync(path.join(wamDir, "../../../../auditions/rv1-cpu.json"), JSON.stringify({ proeq, results }, null, 2) + "\n");
