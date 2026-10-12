// Complete phase/latency comparison, including the measured Fold-only 8x cost.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error untyped helper from faustwasm
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { allpassHelpers, allpassSource, oversamplerSource } from "./drive-oversampling.ts";
import { aliasMeasurement, openDrive, peak, renderDrive } from "./drive-probe.ts";
import { designAllpass } from "./design-drive-allpass.ts";

const root = join(import.meta.dirname, "../../.."), out = join(root, "auditions/drive/candidates");
const coefficients = designAllpass(4).coefficients;
const rows: unknown[] = [];
for (const method of ["linear-fir-4x", "minimum-fir-4x", "minimum-allpass-4x", "minimum-allpass-fold8x"]) {
  const fir = method.includes("fir"), phase = method.startsWith("linear") ? "linear" : "minimum", fold8 = method.endsWith("fold8x");
  const generate = (aa: 1 | 2, name: string, linear = false) => fir
    ? oversamplerSource(4, phase, 257, aa, name, linear)
    : allpassSource(fold8 && aa === 2 ? 8 : 4, coefficients, aa, fold8 && aa === 2 ? "drv_os8" : name, linear);
  const header = fir ? "// Original Kaiser halfbands\n" : "// Original allpass phase-fit halfbands\n" + allpassHelpers();
  const resamplers = header + generate(1, "drv_os4") + generate(2, "drv_foldos4") + generate(1, "drv_ref4", true);
  let dsp = readFileSync(join(root, "packages/synth-dsp/dsp/drive.dsp"), "utf8");
  if (fir) dsp = dsp.replaceAll("@7", "@137").replaceAll("@1)", "@0)").replaceAll("drv_ref4(band)@1", "drv_ref4(band)").replaceAll("drv_ref4(x)@1", "drv_ref4(x)");
  if (fold8) dsp = dsp.replace("(drv_foldos4(drv_fold, drv_foldF, drv_foldG, z)@1)", "drv_os8(drv_fold, drv_foldF, drv_foldG, z)");
  dsp = dsp.replace('import("drive.lib");', readFileSync(join(root, "packages/synth-dsp/dsp/drive.lib"), "utf8"))
    .replace('import("driveos.lib");', resamplers);
  const dir = join(out, method);
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "drive.dsp"), dsp);
  await faust2wasmFiles(join(dir, "drive.dsp"), dir, ["-ftz", "2"], true);
  writeFileSync(join(dir, "dsp-module-shared.wasm"), readFileSync(join(dir, "dsp-module.wasm")));
  const impulse = renderDrive(openDrive({ drive: 0, mix: 1 }, dir), 4096, (_ch, at) => at === 0 ? 0.001 : 0)[0]!;
  const impulsePeak = peak(impulse), peakFrame = impulse.findIndex((v) => Math.abs(v) === impulsePeak);
  const aliases = Array.from({ length: 6 }, (_, mode) => aliasMeasurement(mode, dir));
  const result = { method, impulsePeakFrame: peakFrame, impulseOnset: impulse.findIndex((v) => Math.abs(v) > 1e-7), aliases };
  rows.push(result); writeFileSync(join(dir, "quality.json"), JSON.stringify(result, null, 2));
  writeFileSync(join(out, "final-comparison.json"), JSON.stringify(rows, null, 2));
  console.log(JSON.stringify(result));
}
