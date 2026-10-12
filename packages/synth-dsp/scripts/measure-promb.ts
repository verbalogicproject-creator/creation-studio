// Pro Multiband's CPU in phone-core units: new_pc x 4.335 / proeq_pc, with the frozen Pro EQ 0.1.0 reference compiled
// in the same session (into git-ignored evidence), measured in Pro and in OTT view. Writes only promb's descriptor.
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error untyped faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { measureCpu } from "./measure.ts";
const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");
const evidence = path.resolve("auditions/promb");
const refRoot = path.join(evidence, "reference"), refOut = path.join(refRoot, "proeq");
fs.mkdirSync(refOut, { recursive: true });
await faust2wasmFiles(path.resolve(import.meta.dirname, "../test/fixtures/proeq-v0.1.0.dsp"), refOut, ["-ftz", "2"], true);
fs.writeFileSync(path.join(refOut, "descriptor.json"), JSON.stringify({ isInstrument: false, sharedModule: "dsp-module.wasm" }));
fs.cpSync(path.join(wam, "psybass"), path.join(refRoot, "psybass"), { recursive: true });
const reference = measureCpu(refRoot, "proeq", { seconds: 5, reps: 7 });
const views = { pro: {}, ott: { mode: 1 }, proSolo: { b2_solo: 1 } } as Record<string, Record<string, number>>;
const rows = Object.entries(views).map(([view, params]) => {
  const pc = measureCpu(wam, "promb", { seconds: 5, reps: 7, params });
  const phone = pc.percentOfCore * 4.335 / reference.percentOfCore;
  console.log(`${view}: PC ${pc.percentOfCore}%, phone-core ${phone.toFixed(3)}% (reference PC ${reference.percentOfCore}%)`);
  return { view, pc, phone };
});
const worst = rows.reduce((a, b) => (a.phone > b.phone ? a : b));
const file = path.join(wam, "promb/descriptor.json"), descriptor = JSON.parse(fs.readFileSync(file, "utf8"));
const factor = 4.335 / reference.percentOfCore;
descriptor.cpu = { ...worst.pc, percentOfCore: Math.round(worst.phone * 1000) / 1000, runs: worst.pc.runs.map((x) => Math.round(x * factor * 1000) / 1000),
  device: `${worst.pc.device}; phone equivalent against frozen Pro EQ 0.1.0 (4.335% phone)`,
  method: `${worst.pc.method}; worst of the Pro, OTT and solo views (${worst.view}); PC ${worst.pc.percentOfCore}% x 4.335 / reference PC ${reference.percentOfCore}%`,
  referencePc: reference.percentOfCore, pcPercentOfCore: worst.pc.percentOfCore };
fs.writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
fs.writeFileSync(path.join(evidence, "cpu.json"), JSON.stringify({ reference, rows }, null, 2) + "\n");
