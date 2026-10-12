// Frozen Pro EQ 0.1.0 reference, compiled into ignored evidence, never over a shipped module.
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error untyped faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { measureCpu } from "./measure.ts";
const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");
const evidence = path.resolve(process.argv[2] ?? "artifacts/perc");
const refRoot = path.join(evidence, "reference");
const refOut = path.join(refRoot, "proeq");
fs.mkdirSync(refOut, { recursive: true });
await faust2wasmFiles(path.resolve(import.meta.dirname, "../test/fixtures/proeq-v0.1.0.dsp"), refOut, ["-ftz", "2"], true);
fs.writeFileSync(path.join(refOut, "descriptor.json"), JSON.stringify({ isInstrument: false, sharedModule: "dsp-module.wasm" }));
fs.cpSync(path.join(wam, "psybass"), path.join(refRoot, "psybass"), { recursive: true });
const reference = measureCpu(refRoot, "proeq");
const measurements = [];
for (const voices of [1, 4]) for (let model = 0; model < 8; model++) {
  const pc = measureCpu(wam, "perc", { voices, params: { model, choke_group: 0, decay: 3, tone: 18000, metal: 1, noise_mix: 0.5, snap: 1, pan_spread: 1 } });
  const phone = pc.percentOfCore * 4.335 / reference.percentOfCore;
  measurements.push({ voices, model, pc, phonePerVoice: phone, phoneTotal: phone * voices });
  console.log(`${voices} voices, model ${model}: PC ${pc.percentOfCore}%/voice, phone ${phone.toFixed(3)}%/voice, total ${(phone * voices).toFixed(3)}%`);
}
const worst = measurements.reduce((a, b) => a.phonePerVoice > b.phonePerVoice ? a : b);
const descriptorFile = path.join(wam, "perc/descriptor.json"), descriptor = JSON.parse(fs.readFileSync(descriptorFile, "utf8"));
const factor = 4.335 / reference.percentOfCore;
descriptor.cpu = { ...worst.pc, percentOfCore: Math.round(worst.phonePerVoice * 1000) / 1000,
  runs: worst.pc.runs.map((x) => Math.round(x * factor * 1000) / 1000),
  device: `${worst.pc.device}; phone equivalent against frozen Pro EQ 0.1.0 (4.335% phone)`,
  method: `${worst.pc.method}; worst tested model ${worst.model}; PC ${worst.pc.percentOfCore}% × 4.335 / reference PC ${reference.percentOfCore}%`,
  referencePc: reference.percentOfCore, pcPercentOfCore: worst.pc.percentOfCore };
fs.writeFileSync(descriptorFile, JSON.stringify(descriptor, null, 2) + "\n");
fs.writeFileSync(path.join(evidence, "cpu.json"), JSON.stringify({ reference, measurements }, null, 2) + "\n");
