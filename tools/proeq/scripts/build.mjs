import { mkdir, writeFile, readFile, cp, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { source } from "./faust-source.mjs";
import { javascriptDesign } from "../src/equations.mjs";
import { parameterList, WasmEQ, mathImports } from "../src/wasm.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}dist/proeq`;
await mkdir(out, { recursive: true });
const dsp = source();
const sourceHash = createHash("sha256").update(dsp).digest("hex");
const buildKey = "faustwasm-0.18.5-ftz2-es1";
let previous;
try { previous = JSON.parse(await readFile(`${out}/descriptor.json`, "utf8")); } catch {}
await writeFile(`${root}src/proeq.dsp`, dsp);
await writeFile(`${root}src/design.mjs`, javascriptDesign());
// Poly memory architecture with no voices tag emits the monophonic DSP importing env.memory.
if (previous?.sourceHash !== sourceHash || previous?.buildKey !== buildKey) {
  const { default: faust2wasmFiles } = await import("@grame/faustwasm/src/faust2wasmFiles.js");
  await faust2wasmFiles(`${root}src/proeq.dsp`, out, ["-ftz", "2", "-es", "1"], true);
}
// The compiler emits a generic polyphonic mixer even for this mono DSP. It is unused.
try { await unlink(`${out}/mixer-module.wasm`); } catch (e) { if (e.code !== "ENOENT") throw e; }
const meta = JSON.parse(await readFile(`${out}/dsp-meta.json`, "utf8"));
const bytes = await readFile(`${out}/dsp-module.wasm`);
const module = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(module).filter(i => i.kind === "function").map(i => i.name);
for (const name of imports) if (!(name in mathImports)) throw new Error(`Unapproved WASM import ${name}`);
if (meta.inputs !== 2 || meta.outputs !== 2) throw new Error("Expected stereo DSP.");
await writeFile(`${out}/dsp-module-shared.wasm`, bytes);
const parameters = parameterList(meta);
const probe = new WasmEQ(module, meta);
for (const p of parameters) {
  const actual = probe.exports.getParamValue(probe.dsp, p.index);
  if (Math.abs(actual - p.default) > 1e-6 * Math.max(1, Math.abs(p.default))) throw new Error(`Default mismatch: ${p.name}`);
}
const impulse = new Float32Array(128); impulse[0] = 1;
const result = probe.compute(impulse, impulse);
if (result[0][0] !== 1 || result[1][0] !== 1) throw new Error("Neutral impulse is not exact.");
const descriptor = {
  identifier: "studio.synth.proeq", name: "Pro EQ", vendor: "Creation Studio", version: "0.1.0", apiVersion: "2.0.0",
  isInstrument: false, hasAudioInput: true, hasAudioOutput: true, hasMidiInput: false, hasMidiOutput: false,
  sharedModule: "dsp-module-shared.wasm", faustMeta: { poly: false, voices: 0 }, parameters,
  sourceHash, buildKey, imports,
  importsAllowed: Object.fromEntries(imports.map(i => [i, "Control rate: filter design or smoothing pole; audited with call-count tests."])),
  latency: 0, latencyMethod: "Neutral stereo impulse answers at frame 0; no delay lines or lookahead.",
  licence: "LicenseRef-Creation-Studio-Original", licenceDetail: { licence: "LicenseRef-Creation-Studio-Original", derived: [{ fn: "matched filter equations", licence: "MIT", source: "https://github.com/Signalsmith-Audio/dsp" }],
    functions: ["ma.SR", "ma.PI", "ba.selectn", "ba.sAndH"].map(fn => ({ fn, licence: "LicenseRef-LGPL-2.1-or-later-with-Faust-exception" })), notes: ["Original host and DSP; owner has not selected a public distribution licence. Faust library exception permits compiled code under the owner's licence. No Faust runtime JavaScript is shipped."] },
};
if (previous?.sourceHash === sourceHash && previous?.buildKey === buildKey && previous.cpu !== undefined) descriptor.cpu = previous.cpu;
await writeFile(`${out}/descriptor.json`, JSON.stringify(descriptor, null, 2));
await cp(`${root}src`, `${root}dist/src`, { recursive: true });
await cp(`${root}public`, `${root}dist`, { recursive: true });
await writeFile(`${out}/index.js`, 'export { createEQ as default, createEQ } from "../src/plugin.mjs";\n');
await cp(`${root}THIRD_PARTY.md`, `${root}dist/THIRD_PARTY.md`);
console.log(`Built Pro EQ: ${bytes.length} bytes WASM, ${parameters.length} parameters; imports ${imports.join(", ")}`);
