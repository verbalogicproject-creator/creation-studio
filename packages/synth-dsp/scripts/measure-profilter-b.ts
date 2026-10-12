// Run after the module build: one session, same EngineCore method and reference.
import fs from "node:fs";
import path from "node:path";
import { measureCpu } from "./measure.ts";
const dir = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");
const target = process.argv[2] ?? "artifacts/profilter-b/cpu.json";
const types = ["LP", "HP", "BP", "Notch", "Peak", "Comb", "Formant", "Phaser"];
const reference = measureCpu(dir, "proeq");
const measurements = [];
const cases = types.flatMap((name, type) => (type < 3 ? [0,1] : [0]).map(character => ({ name, type, character, params: { type, character, reso: 1, drive: 24, spread: 1, mix: 1 } as Record<string, number> })));
for (const [name, params] of [
  ["Comb negative low", {type:5, comb_polarity:1, cutoff:20}],
  ["Formant high I/U", {type:6, vowel_a:2, vowel_b:4, morph:0.5, cutoff:20000}],
  ["Phaser Mid", {type:7, stereo_mode:1}],
  ["Phaser Side", {type:7, stereo_mode:2}],
  ["LP 6 dB", {type:0, slope:2}],
  ["HP 6 dB", {type:1, slope:2}],
] as [string, Record<string,number>][]) cases.push({name, type:params.type!, character:0, params:{reso:1, drive:24, spread:1, mix:1, ...params}});
for (const { name, type, character, params } of cases) {
  const pc = measureCpu(dir, "profilter", { params });
  measurements.push({ name, type, character, params, pc, phone: pc.percentOfCore * 4.335 / reference.percentOfCore });
  console.log(`${name} ${character ? "Ladder" : "Clean"}: PC ${pc.percentOfCore}, phone ${measurements.at(-1)!.phone.toFixed(3)}`);
}
const worst = measurements.reduce((a,b) => a.phone > b.phone ? a : b);
const file = path.join(dir, "profilter/descriptor.json"), descriptor = JSON.parse(fs.readFileSync(file, "utf8"));
descriptor.cpu = { ...worst.pc, percentOfCore: Math.round(worst.phone*1000)/1000,
  runs: worst.pc.runs.map(v => Math.round(v*4.335/reference.percentOfCore*1000)/1000),
  device: `${worst.pc.device}; phone equivalent against Pro EQ 4.335% measured in this session`,
  method: `${worst.pc.method}; worst type ${worst.name}, PC ${worst.pc.percentOfCore}% × 4.335 / Pro EQ PC ${reference.percentOfCore}%`,
  referencePc: reference.percentOfCore, pcPercentOfCore: worst.pc.percentOfCore, types: measurements.map(m => ({ name: m.name, character: m.character, percentOfCore: Math.round(m.phone*1000)/1000 })) };
fs.writeFileSync(file, JSON.stringify(descriptor,null,2)+"\n");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ reference, measurements },null,2)+"\n");
