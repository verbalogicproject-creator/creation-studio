// Same-session phone-unit calibration; only Pro Gate's descriptor is written.
import fs from "node:fs";
import path from "node:path";
import { wamDir } from "../../synth/src/node/faust.ts";
import { measureCpu } from "./measure.ts";

const reference = measureCpu(wamDir, "proeq");
const cpu = measureCpu(wamDir, "progate", { params: { threshold: -36, hysteresis: 6, range: -80, ratio: 20, attack: 0.05, hold: 100, release: 400, lookahead: 5, detector: 0.5, sc_hp: 180, sc_lp: 4500, stereo_link: 0.5 } });
const factor = 4.335 / reference.percentOfCore;
const descriptorPath = path.join(wamDir, "progate/descriptor.json");
const descriptor = JSON.parse(fs.readFileSync(descriptorPath, "utf8"));
descriptor.cpu = { ...cpu, percentOfCore: Number((cpu.percentOfCore * factor).toFixed(3)), runs: cpu.runs.map((x: number) => Number((x * factor).toFixed(3))), device: `phone-core estimate (Pro EQ calibration), ${cpu.device}`, method: `${cpu.method}; PC cost x 4.335 / same-session Pro EQ PC ${reference.percentOfCore}%, phone-core estimate, not a phone measurement` };
fs.writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 2) + "\n");
fs.mkdirSync("auditions/progate", { recursive: true });
fs.writeFileSync("auditions/progate/cpu.json", JSON.stringify({ reference, progate: cpu, phonePercent: descriptor.cpu.percentOfCore, factor }, null, 2) + "\n");
console.log(JSON.stringify({ reference, progate: cpu, phonePercent: descriptor.cpu.percentOfCore, factor }, null, 2));
