// Calibrate one effect's descriptor CPU to phone-core units (CLAUDE.md): measure the frozen Pro EQ 0.1.0 reference and the
// module in the same session, PC x 4.335 / reference PC, worst case over the given parameter sets. Only <id>'s descriptor
// is written. Usage: npx tsx packages/synth-dsp/scripts/calibrate-cpu.ts <id> '[{"param":1}, ...]' [evidence-dir]
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error untyped faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { measureCpu } from "./measure.ts";

const [id, setsJson = "[{}]", evidenceArg] = process.argv.slice(2);
if (!id) throw new Error("Usage: calibrate-cpu.ts <id> '[{...params}]' [evidence-dir]");
const sets = JSON.parse(setsJson) as Record<string, number>[];
const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");
const evidence = path.resolve(evidenceArg ?? `artifacts/cpu-${id}`);
const refRoot = path.join(evidence, "reference"), refOut = path.join(refRoot, "proeq");
fs.mkdirSync(refOut, { recursive: true });
await faust2wasmFiles(path.resolve(import.meta.dirname, "../test/fixtures/proeq-v0.1.0.dsp"), refOut, ["-ftz", "2"], true);
fs.writeFileSync(path.join(refOut, "descriptor.json"), JSON.stringify({ isInstrument: false, sharedModule: "dsp-module.wasm" }));
fs.cpSync(path.join(wam, "psybass"), path.join(refRoot, "psybass"), { recursive: true });
const reference = measureCpu(refRoot, "proeq");
const factor = 4.335 / reference.percentOfCore;
const results = sets.map((params) => ({ params, pc: measureCpu(wam, id, { params }) }));
for (const r of results) console.log(`${id} ${JSON.stringify(r.params)}: PC ${r.pc.percentOfCore}%, phone ${(r.pc.percentOfCore * factor).toFixed(3)}%`);
const worst = results.reduce((a, b) => (a.pc.percentOfCore > b.pc.percentOfCore ? a : b));
const file = path.join(wam, id, "descriptor.json"), descriptor = JSON.parse(fs.readFileSync(file, "utf8"));
descriptor.cpu = { ...worst.pc, percentOfCore: Math.round(worst.pc.percentOfCore * factor * 1000) / 1000,
  runs: worst.pc.runs.map((x) => Math.round(x * factor * 1000) / 1000),
  device: `${worst.pc.device}; phone equivalent against frozen Pro EQ 0.1.0 (4.335% phone)`,
  method: `${worst.pc.method}; worst tested set ${JSON.stringify(worst.params)}; PC ${worst.pc.percentOfCore}% x 4.335 / reference PC ${reference.percentOfCore}%`,
  referencePc: reference.percentOfCore, pcPercentOfCore: worst.pc.percentOfCore };
fs.writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
fs.writeFileSync(path.join(evidence, "cpu.json"), JSON.stringify({ reference, results }, null, 2) + "\n");
console.log(`${id}: reference PC ${reference.percentOfCore}%, descriptor ${descriptor.cpu.percentOfCore}% phone-core`);
