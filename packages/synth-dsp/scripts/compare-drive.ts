// Offline candidate builds, with measurements on their compiled shared WASM.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error untyped helper from faustwasm
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { candidateSource, type Phase } from "./drive-oversampling.ts";
import { aliasMeasurement } from "./drive-probe.ts";
import { openDrive, renderDrive, SR, peak } from "./drive-probe.ts";

const root = join(import.meta.dirname, "../../.."), out = join(root, "auditions/drive/candidates");
mkdirSync(out, { recursive: true });
const rows: unknown[] = [];
const taps = Number(process.env.DRIVE_TAPS ?? 33);
const orders = (process.env.DRIVE_ORDERS ?? "0,1,2").split(",").map(Number) as (0 | 1 | 2)[];
const factors = (process.env.DRIVE_FACTORS ?? "4,8").split(",").map(Number);
for (const factor of factors) for (const phase of ["linear", "minimum"] as Phase[]) for (const aa of orders) {
  const name = `${factor}x-${phase}-${taps}-aa${aa}`, dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const source = join(dir, "drive.dsp");
  writeFileSync(source, candidateSource(root, factor, phase, taps, aa));
  await faust2wasmFiles(source, dir, ["-ftz", "2"], true);
  writeFileSync(join(dir, "dsp-module-shared.wasm"), readFileSync(join(dir, "dsp-module.wasm")));
  // The neutral low-level impulse identifies each resampler's actual response,
  // independent of the integer dry delay used during this full-wet comparison.
  const impulse = renderDrive(openDrive({ drive: 0, mix: 1 }, dir), 1024, (_ch, at) => at === 0 ? 0.001 : 0)[0]!;
  const impulsePeak = peak(impulse), peakFrame = impulse.findIndex((v) => Math.abs(v) === impulsePeak);
  console.log(JSON.stringify({ method: name, impulsePeakFrame: peakFrame, impulseOnset: impulse.findIndex((v) => Math.abs(v) > 1e-7), milliseconds: 1000 * peakFrame / SR }));
  for (let mode = 0; mode < 5; mode++) {
    const row = { method: name, ...aliasMeasurement(mode, dir) };
    rows.push(row); console.log(JSON.stringify(row));
  }
  writeFileSync(join(out, `comparison-${taps}.json`), JSON.stringify(rows, null, 2) + "\n");
}
