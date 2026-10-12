// Writes reproducible evidence into ignored auditions/drive. No network/browser.
// node --import tsx packages/synth-dsp/scripts/verify-drive.ts [--cpu-only|--quality-only]
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error faustwasm ships this helper without types.
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { aliasMeasurement, DRIVE_MODES, stabilityMeasurement } from "./drive-probe.ts";
import { measureCpu } from "./measure.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const root = join(import.meta.dirname, "../../..");
const out = join(root, "auditions/drive");
mkdirSync(out, { recursive: true });
if (!process.argv.includes("--cpu-only") && !process.argv.includes("--quality-only")) {
  const scratch = mkdtempSync(join(tmpdir(), "cs-drive-aa-"));
  try {
    const lib = readFileSync(join(root, "packages/synth-dsp/dsp/drive.lib"), "utf8");
    const dsp = readFileSync(join(root, "packages/synth-dsp/dsp/drive.dsp"), "utf8");
    const variants = [
      { name: "2x + ADAA", lib: lib.replace("drv_aa(f, F, x) = drv_adaa(f, F, x, x');", "drv_aa(f, F, x) = drv_os2(f, F, x);") },
      { name: "2x plain", lib: lib.replace("drv_aa(f, F, x) = drv_adaa(f, F, x, x');", "drv_aa(f, F, x) = drv_os2(f, F, x);").replace(/even = drv_adaa\(f, F, e, m'\);/, "even = f(e);").replace("odd = drv_adaa(f, F, m, e);", "odd = f(m);") },
    ];
    const alias: unknown[] = [];
    for (const [i, v] of variants.entries()) {
      const dir = join(scratch, String(i));
      mkdirSync(dir);
      const source = join(dir, "drive.dsp");
      // The OS candidates have 6.25 samples of linear delay. Match the clean
      // residual/subtraction path to that delay for an honest dBc comparison.
      writeFileSync(source, dsp.replace('import("drive.lib");', v.lib)
        .replace("0.5 * (band + band')", "(0.75 * band@6 + 0.25 * band@7)")
        .replace("0.5 * (x + x')", "(0.75 * x@6 + 0.25 * x@7)"));
      await faust2wasmFiles(source, dir, ["-ftz", "2"], true);
      // openDrive uses the engine-facing filename.
      writeFileSync(join(dir, "dsp-module-shared.wasm"), readFileSync(join(dir, "dsp-module.wasm")));
      for (let mode = 0; mode < 6; mode++) alias.push({ method: v.name, ...aliasMeasurement(mode, dir) });
    }
    for (let mode = 0; mode < 6; mode++) alias.push({ method: "1x ADAA (shipped)", ...aliasMeasurement(mode) });
    writeFileSync(join(out, "alias.json"), JSON.stringify(alias, null, 2) + "\n");
    const stability = DRIVE_MODES.flatMap((_, mode) => [false, true].map((high) => stabilityMeasurement(mode, high)));
    writeFileSync(join(out, "stability.json"), JSON.stringify(stability, null, 2) + "\n");
    console.log(JSON.stringify({ alias, stability }, null, 2));
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

// Same Node session, same EngineCore 128-frame method, with a fresh Pro EQ
// calibration before EACH mode. Never modifies the yardstick descriptor.
const cpu = process.argv.includes("--quality-only")
  ? JSON.parse(readFileSync(join(out, "cpu.json"), "utf8")) as { mode: string; proeq: ReturnType<typeof measureCpu>; drive: ReturnType<typeof measureCpu>; phone: number }[]
  : DRIVE_MODES.map((mode, i) => {
  const proeq = measureCpu(wamDir, "proeq", { seconds: 20, reps: 5 });
  const drive = measureCpu(wamDir, "drive", { seconds: 20, reps: 5, params: { mode: i, drive: 24 } });
  const phone = drive.percentOfCore * 4.335 / proeq.percentOfCore;
  console.log(`${mode}: PC ${drive.percentOfCore}, Pro EQ PC ${proeq.percentOfCore}, phone estimate ${phone.toFixed(3)}%`);
  return { mode, proeq, drive, phone };
});
writeFileSync(join(out, "cpu.json"), JSON.stringify(cpu, null, 2) + "\n");
const descriptorPath = join(wamDir, "drive/descriptor.json");
const descriptor = JSON.parse(readFileSync(descriptorPath, "utf8"));
const worst = cpu.reduce((a, b) => a.phone > b.phone ? a : b);
descriptor.cpu = { ...worst.drive,
  percentOfCore: Number(worst.phone.toFixed(3)),
  runs: worst.drive.runs.map((r) => Number((r * 4.335 / worst.proeq.percentOfCore).toFixed(3))),
  device: "phone-core estimate, calibrated on x64 Node 22 against Pro EQ 4.335%",
  method: `${worst.drive.method}; PC × 4.335 / same-session Pro EQ PC, conservative maximum of six modes; details docs/reviews/inv-044-drive-report.md`,
};
writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
if (!process.argv.includes("--cpu-only")) {
  const aliases = JSON.parse(readFileSync(join(out, "alias.json"), "utf8")) as { method: string; mode: string; peakAliasDbc: number }[];
  const shaping = aliases.filter((r) => r.method === "1x ADAA (shipped)" && r.mode !== "Bit");
  const stability = JSON.parse(readFileSync(join(out, "stability.json"), "utf8")) as { nonfinite: number; denormals: number }[];
  const quality = {
    alias: { thresholdDbc: -60, passed: shaping.every((r) => r.peakAliasDbc < -60), shaping },
    stability: { passed: stability.every((r) => r.nonfinite === 0 && r.denormals === 0), cases: stability.length, secondsPerCase: 60 },
    cpu: { targetPhonePercent: 1.5, passed: cpu.every((r) => r.phone < 1.5) },
  };
  writeFileSync(join(out, "quality.json"), JSON.stringify(quality, null, 2) + "\n");
  console.log(JSON.stringify(quality, null, 2));
  // A passing process must never be mistaken for passing the strict alias bar.
  if (!quality.alias.passed || !quality.stability.passed || !quality.cpu.passed) process.exitCode = 1;
}
