// Reproducible compiled-WASM evidence; no network, browser or data folder.
// node --import tsx packages/synth-dsp/scripts/verify-drive.ts [--cpu-only|--quality-only]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aliasMeasurement, DRIVE_MODES, stabilityMeasurement, openDrive, renderDrive, BLOCK, SR } from "./drive-probe.ts";
import { measureCpu } from "./measure.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const root = join(import.meta.dirname, "../../..");
const out = join(root, "auditions/drive");
mkdirSync(out, { recursive: true });
const cpuOnly = process.argv.includes("--cpu-only"), qualityOnly = process.argv.includes("--quality-only");
const save = (file: string, value: unknown) => writeFileSync(join(out, file), JSON.stringify(value, null, 2) + "\n");
const sourceHash = JSON.parse(readFileSync(join(wamDir, "drive/descriptor.json"), "utf8")).sourceHash as string;

if (!cpuOnly) {
  const alias = DRIVE_MODES.map((_, mode) => aliasMeasurement(mode));
  const stability = DRIVE_MODES.flatMap((_, mode) => [false, true].map((high) => stabilityMeasurement(mode, high)));
  save("alias.json", alias); save("stability.json", stability);
  const switching = [];
  for (let from = 0; from < 6; from++) for (let to = 0; to < 6; to++) if (from !== to) {
    const m = openDrive({ mode: from, drive: 24 });
    const previous = renderDrive(m, SR, () => 0.2)[0]!;
    m.setName("mode", to);
    const changed = renderDrive(m, BLOCK, () => 0.2)[0]!;
    let jump = Math.abs(changed[0]! - previous.at(-1)!);
    for (let i = 1; i < BLOCK; i++) jump = Math.max(jump, Math.abs(changed[i]! - changed[i - 1]!));
    switching.push({ from: DRIVE_MODES[from], to: DRIVE_MODES[to], jump });
  }
  save("switching.json", switching);
  console.log(JSON.stringify({ alias, stability, switching }, null, 2));
}

// Same Node session and standard 128-frame EngineCore method. Pro EQ is
// measured immediately before each mode, without rewriting its descriptor.
if (!qualityOnly) {
  const cpu = DRIVE_MODES.map((mode, i) => {
    const proeq = measureCpu(wamDir, "proeq", { seconds: 20, reps: 5 });
    const drive = measureCpu(wamDir, "drive", { seconds: 20, reps: 5, params: { mode: i, drive: 24 } });
    const phone = drive.percentOfCore * 4.335 / proeq.percentOfCore;
    console.log(`${mode}: PC ${drive.percentOfCore}, Pro EQ PC ${proeq.percentOfCore}, phone estimate ${phone.toFixed(3)}%`);
    return { mode, proeq, drive, phone, sourceHash };
  });
  save("cpu.json", cpu);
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
}

if (["alias.json", "stability.json", "switching.json", "cpu.json"].every((file) => existsSync(join(out, file)))) {
  const aliases = JSON.parse(readFileSync(join(out, "alias.json"), "utf8")) as { mode: string; peakAliasDbc: number }[];
  const shaping = aliases.filter((r) => r.mode !== "Bit");
  const stability = JSON.parse(readFileSync(join(out, "stability.json"), "utf8")) as { nonfinite: number; denormals: number }[];
  const cpu = JSON.parse(readFileSync(join(out, "cpu.json"), "utf8")) as { phone: number; sourceHash?: string }[];
  const switching = JSON.parse(readFileSync(join(out, "switching.json"), "utf8")) as { jump: number }[];
  const quality = {
    sourceHash,
    alias: { thresholdDbc: -60, passed: shaping.length === 5 && shaping.every((r) => r.peakAliasDbc < -60), shaping, exempt: "Bit: intentional quantization and rate-reduction aliasing" },
    stability: { passed: stability.length === 12 && stability.every((r) => r.nonfinite === 0 && r.denormals === 0), cases: stability.length, secondsPerCase: 60 },
    switching: { passed: switching.length === 30 && switching.every((r) => r.jump < 0.01), cases: switching.length, maxJump: Math.max(...switching.map((r) => r.jump)), threshold: 0.01 },
    cpu: { targetPhonePercent: 2.5, currentBuild: cpu.every((r) => r.sourceHash === sourceHash), passed: cpu.length === 6 && cpu.every((r) => r.sourceHash === sourceHash && r.phone < 2.5) },
  };
  save("quality.json", quality); console.log(JSON.stringify(quality, null, 2));
  if (!quality.alias.passed || !quality.stability.passed || !quality.switching.passed || !quality.cpu.passed) process.exitCode = 1;
}
