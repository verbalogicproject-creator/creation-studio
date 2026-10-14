// Phone-equivalent cost, frozen Pro EQ 0.1.0 in ignored evidence; writes ONLY
// Polish and Limiter CPU facts. Nothing compiled over other shipped modules.
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error untyped faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { measureCpu } from "./measure.ts";
const wam = path.resolve("apps/web/public/wam"), evidence = path.resolve("auditions/polish/cpu");
const refRoot = path.join(evidence, "reference"), refOut = path.join(refRoot, "proeq");
fs.mkdirSync(refOut, { recursive: true });
await faust2wasmFiles(path.resolve(import.meta.dirname, "../test/fixtures/proeq-v0.1.0.dsp"), refOut, ["-ftz", "2"], true);
fs.writeFileSync(path.join(refOut, "descriptor.json"), JSON.stringify({ isInstrument: false, sharedModule: "dsp-module.wasm" }));
fs.cpSync(path.join(wam, "psybass"), path.join(refRoot, "psybass"), { recursive: true });
const rows = [];
for (const id of ["polish", "limiter"]) {
  const measures = [];
  for (const mode of [0, 1]) for (const character of id === "polish" ? [0, 1, 2, 3] : [0]) {
    const reference = measureCpu(refRoot, "proeq");
    const params = id === "polish" ? { amount: 1, character, oversample: mode, b1_drive: 12, b2_drive: 12, b3_drive: 12 } : { true_peak: mode, gain: 12 };
    const pc = measureCpu(wam, id, { params });
    const factor = 4.335 / reference.percentOfCore, phone = pc.percentOfCore * factor;
    const row = { id, mode, character, params, reference, pc, phone };
    rows.push(row); measures.push(row); console.log(JSON.stringify(row));
  }
  const worst = measures.reduce((a, b) => a.phone > b.phone ? a : b);
  const factor = 4.335 / worst.reference.percentOfCore;
  const file = path.join(wam, id, "descriptor.json"), desc = JSON.parse(fs.readFileSync(file, "utf8"));
  desc.cpu = { ...worst.pc, percentOfCore: Math.round(worst.phone * 1000) / 1000, runs: worst.pc.runs.map((v) => Math.round(v * factor * 1000) / 1000),
    device: `${worst.pc.device}; phone equivalent against frozen Pro EQ 0.1.0 (4.335% phone)`,
    method: `${worst.pc.method}; conservative mode ${worst.mode}, character ${worst.character}, PC ${worst.pc.percentOfCore}% × 4.335 / reference PC ${worst.reference.percentOfCore}%`,
    pcPercentOfCore: worst.pc.percentOfCore, referencePc: worst.reference.percentOfCore,
    modes: measures.map((r) => ({ mode: r.mode, character: r.character, percentOfCore: Math.round(r.phone * 1000) / 1000, pcPercentOfCore: r.pc.percentOfCore, referencePc: r.reference.percentOfCore })),
  };
  fs.writeFileSync(file, JSON.stringify(desc, null, 2) + "\n");
}
fs.writeFileSync(path.join(evidence, "measurements.json"), JSON.stringify(rows, null, 2) + "\n");
