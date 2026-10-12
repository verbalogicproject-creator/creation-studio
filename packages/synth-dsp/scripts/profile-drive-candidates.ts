import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { measureCpu } from "./measure.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const root = join(import.meta.dirname, "../../../auditions/drive/candidates");
const seconds = Number(process.env.DRIVE_CPU_SECONDS ?? 5), reps = Number(process.env.DRIVE_CPU_REPS ?? 3);
const proeq = measureCpu(wamDir, "proeq", { seconds, reps });
for (const name of process.argv.slice(2)) {
  const dir = join(root, name), folder = join(dir, "measure");
  const descriptor = JSON.parse(readFileSync(join(wamDir, "drive/descriptor.json"), "utf8"));
  descriptor.sharedModule = "dsp-module-shared.wasm";
  writeFileSync(join(dir, "descriptor.json"), JSON.stringify(descriptor));
  mkdirSync(folder, { recursive: true });
  for (const [id, target] of [["drive", dir], ["psybass", join(wamDir, "psybass")]] as const) if (!existsSync(join(folder, id))) symlinkSync(target, join(folder, id));
  const drive = measureCpu(folder, "drive", { seconds, reps, params: { mode: Number(process.env.DRIVE_CPU_MODE ?? 4), drive: 24 } });
  const result = { method: name, proeq, drive, phone: drive.percentOfCore * 4.335 / proeq.percentOfCore };
  writeFileSync(join(dir, "cpu.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result));
}
