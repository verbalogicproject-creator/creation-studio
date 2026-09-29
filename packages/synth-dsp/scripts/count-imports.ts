// How often each JavaScript math import is called per output frame, for the committed modules, with
// one note (or a live input) running for one second. It is how the reasons in IMPORT_ALLOW (facts.ts)
// are checked: about 1 call per frame is "once per sample" for one voice; 0.008 (1/128) is once per
// block, which costs nothing that matters.
//
//   node --import tsx packages/synth-dsp/scripts/count-imports.ts [module ...]
import fs from "node:fs";
import path from "node:path";

// Count first, then load the engine: it captures Math.pow and the others when it is imported.
const counts: Record<string, number> = {};
for (const name of ["pow", "exp", "sin", "cos", "tan", "tanh", "log", "sqrt"] as const) {
  const original = Math[name] as (...a: number[]) => number;
  (Math as unknown as Record<string, unknown>)[name] = (...a: number[]) => { counts[name] = (counts[name] ?? 0) + 1; return original(...a); };
}
const { EngineCore } = await import("../../synth/src/engine/core.ts");
const { wamDir } = await import("../../synth/src/node/faust.ts");

const SR = 48000;
const types = process.argv.slice(2).length ? process.argv.slice(2) : ["kick", "psybass", "psybass-moog", "zita"];
for (const type of types) {
  const d = path.join(wamDir, type), desc = JSON.parse(fs.readFileSync(path.join(d, "descriptor.json"), "utf8"));
  const modules = { [type]: { module: new WebAssembly.Module(fs.readFileSync(path.join(d, desc.sharedModule))), meta: JSON.parse(fs.readFileSync(path.join(d, "dsp-meta.json"), "utf8")) } };
  const effect = !desc.isInstrument;
  const core = new EngineCore(
    effect
      ? { modules, buffers: 1, output: 0, units: [{ kind: "effect", key: "i", type, in: [0], out: 0 }] }
      : { modules, buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type, voices: 1, out: 0 }], params: { i: { sustain: 1 } } },
    SR,
  );
  for (const k of Object.keys(counts)) delete counts[k];
  if (!effect) core.push([{ frame: 0, key: "i", midi: [0x90, 40, 110] }]);
  const out = [new Float32Array(128), new Float32Array(128)];
  for (let at = 0; at < SR; at += 128) core.render(at, 128, out);
  console.log(type.padEnd(12), Object.entries(counts).map(([k, v]) => `${k} ${(v / SR).toFixed(3)}`).join("   ") || "none", "  calls per frame");
}
