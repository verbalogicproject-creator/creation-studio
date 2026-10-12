// Drive CPU per mode for Eco and HQ, in phone units against Pro EQ measured in the same session (CLAUDE.md).
import { fileURLToPath } from "node:url";
import { measureCpu } from "./measure.ts";
const wamDir = fileURLToPath(new URL("../../../apps/web/public/wam/", import.meta.url));
const MODES = ["Soft", "Tube", "Tape", "Hard", "Fold", "Bit"];
const rows: { mode: string; quality: string; phone: number }[] = [];
for (const [i, mode] of MODES.entries()) for (const quality of [0, 1]) {
  const proeq = measureCpu(wamDir, "proeq", { seconds: 10, reps: 2 });
  const drive = measureCpu(wamDir, "drive", { seconds: 10, reps: 2, params: { mode: i, drive: 24, quality } });
  rows.push({ mode, quality: quality ? "HQ" : "Eco", phone: +(drive.percentOfCore * 4.335 / proeq.percentOfCore).toFixed(3) });
  console.log(JSON.stringify(rows.at(-1)));
}
