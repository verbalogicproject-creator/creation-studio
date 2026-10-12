// Same-session phone-unit calibration; never writes another module's descriptor.
import fs from "node:fs";
import path from "node:path";
import { wamDir } from "../../synth/src/node/faust.ts";
import { measureCpu } from "./measure.ts";

const reference = measureCpu(wamDir, "proeq");
const cpu = measureCpu(wamDir, "procomp", { params: { auto_release: 1, detector: 0.5, stereo_link: 0.5, sc_hp: 120, lookahead: 5 } });
const factor = 4.335 / reference.percentOfCore;
const descriptorPath = path.join(wamDir, "procomp/descriptor.json");
const descriptor = JSON.parse(fs.readFileSync(descriptorPath, "utf8"));
descriptor.cpu = {
  ...cpu,
  percentOfCore: Number((cpu.percentOfCore * factor).toFixed(3)),
  runs: cpu.runs.map((x) => Number((x * factor).toFixed(3))),
  device: `phone-core estimate (Pro EQ calibration), ${cpu.device}`,
  method: `${cpu.method}; PC cost x 4.335 / same-session Pro EQ PC ${reference.percentOfCore}%, phone-core estimate, not a phone measurement`,
};
fs.writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
const report = { reference, procomp: cpu, phonePercent: descriptor.cpu.percentOfCore, factor };
fs.mkdirSync("auditions/procomp", { recursive: true });
fs.writeFileSync("auditions/procomp/cpu.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
