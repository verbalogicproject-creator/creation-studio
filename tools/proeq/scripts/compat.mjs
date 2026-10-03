import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { WasmEQ } from "../src/wasm.mjs";
import { defaults, parameters } from "../src/model.mjs";
import { testSignal } from "../src/analysis.mjs";
const checkout = resolve(process.env.PROEQ_DAW_PATH ?? fileURLToPath(new URL("../../../", import.meta.url)));
const artifacts = fileURLToPath(new URL("../dist/", import.meta.url));
process.env.STUDIO_WAM_DIR = artifacts;
const { EngineCore } = await import(pathToFileURL(`${checkout}/packages/synth/src/engine/core.ts`));
const { loadModules, installedModules } = await import(pathToFileURL(`${checkout}/packages/synth/src/node/faust.ts`));
const installed = installedModules(); assert.ok(installed.has("proeq"));
assert.equal(installed.get("proeq").inputs, 2); assert.equal(installed.get("proeq").params.length, 58);
const modules = loadModules(["proeq"]), state = defaults(); Object.assign(state.bands[0], { used: true, on: true, gain: 6, freq: 440, stereo: 1 });
const [l, r] = testSignal("stereo", 48000, .25);
const program = { modules, buffers: 2, units: [
  { kind: "clear", buf: 0 }, { kind: "audio", key: "input", out: 0, stretch: "rate" },
  { kind: "effect", key: "master/proeq", type: "proeq", in: [0], out: 1 },
], output: 1, params: { "master/proeq": parameters(state) }, samples: { audition: { rate: 48000, channels: [l, r] } } };
// This test uses the existing public loader/engine only. It neither installs artifacts nor edits a song.
const meta = JSON.parse(await readFile(new URL("../dist/proeq/dsp-meta.json", import.meta.url)));
const eq = new WasmEQ(modules.proeq.module, meta); eq.set(parameters(state));
const reference = [new Float32Array(l.length), new Float32Array(l.length)];
for (let at = 0; at < l.length; at += 128) { const n = Math.min(128, l.length - at); eq.compute(l.subarray(at, at + n), r.subarray(at, at + n), n, reference[0].subarray(at), reference[1].subarray(at)); }
const engine = new EngineCore(program, 48000);
engine.push([{ frame: 0, key: "input", audio: { id: "fixture", asset: "audition", startFrame: 0, endFrame: l.length,
  src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } }]);
const actual = [new Float32Array(l.length), new Float32Array(l.length)]; engine.render(0, l.length, actual);
for (let c = 0; c < 2; c++) assert.ok(Buffer.from(actual[c].buffer).equals(Buffer.from(reference[c].buffer)), "DAW and standalone PCM differ");
const hash = createHash("sha256"); for (const channel of actual) hash.update(Buffer.from(channel.buffer));
const goldenPath = new URL("../test/goldens.json", import.meta.url), key = "proeq-v1";
const digest = hash.digest("hex");
if (process.env.UPDATE_GOLDENS === "1") {
  await writeFile(goldenPath, JSON.stringify({ [key]: digest }, null, 2) + "\n");
  console.log("Deliberately established proeq-v1 engine PCM golden: first isolated matched-EQ baseline.");
} else {
  const goldens = JSON.parse(await readFile(goldenPath)); assert.equal(digest, goldens[key], "Engine golden changed; review the audio change before UPDATE_GOLDENS=1.");
}
console.log("Existing DAW loader and EngineCore accept Pro EQ; non-neutral PCM is bit-identical to standalone processing. No DAW source changes.");
