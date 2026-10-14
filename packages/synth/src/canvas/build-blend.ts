// Developer build only. Playback imports blend.ts, never this Node entrypoint.
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CanvasCompilerClient } from "../node/canvas-compile.ts";

const client = new CanvasCompilerClient(), dir = await mkdtemp(path.join(os.tmpdir(), "canvas-blend-build-"));
try {
  const code = await readFile(new URL("./blend.dsp", import.meta.url), "utf8");
  const reply = await client.request({ kind: "compile", id: "static-blend", name: "CanvasBlend", code, outputDir: dir, options: ["-ftz", "2"], allow: { _powf: "output gain, control rate" }, probe: { params: { mix: 0, out_gain: 0 }, frames: 1024 } });
  if (reply.kind !== "compiled" || reply.inputs !== 6 || reply.outputs !== 2) throw new Error("The static canvas Blend must have three stereo inputs and one stereo output.");
  const bytes = await readFile(reply.wasm);
  // These are the same three standard-library functions as Utility uses.
  // Keep its recorded declaration text/attribution; no new licence is chosen
  // for the project's original source. Compiler metadata keeps its notices too.
  const utility = JSON.parse(await readFile(new URL("../../../../apps/web/public/wam/utility/descriptor.json", import.meta.url), "utf8")) as { licenceDetail: { own: unknown; functions: { fn: string; declaredAt: string }[]; declarations: { at: string }[] } };
  const functions = utility.licenceDetail.functions.filter((f) => ["ba.db2linear", "ma.SR", "pl.SR"].includes(f.fn));
  if (functions.length !== 3) throw new Error("The static Blend's library notices are not available in Utility's descriptor.");
  const licence = "LicenseRef-LGPL-2.1-or-later-with-Faust-exception";
  const licenceDetail = { licence, own: utility.licenceDetail.own, functions, declarations: utility.licenceDetail.declarations.filter((d) => functions.some((f) => f.declaredAt === d.at)) };
  const ports = ["in", "b", "wet"].map((name) => ({ name, direction: "in", kind: "audio", channels: 2 })).concat([{ name: "out", direction: "out", kind: "audio", channels: 2 }]);
  await writeFile(new URL("./blend.ts", import.meta.url), `// Generated from blend.dsp with Faust ${reply.version}, -ftz 2. Original source: LicenseRef-Creation-Studio-Original.\n// Rebuild: node --import tsx packages/synth/src/canvas/build-blend.ts\nimport { moduleInfoOf } from "../engine/compile.ts";\nexport const CANVAS_BLEND = "canvas-blend";\nexport const canvasBlendMeta = ${JSON.stringify(reply.meta)};\nconst base64 = ${JSON.stringify(bytes.toString("base64"))};\nexport const canvasBlendBytes = () => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));\nexport const canvasBlendInfo = () => moduleInfoOf(CANVAS_BLEND, { parameters: ${JSON.stringify(reply.params)}, licence: ${JSON.stringify(licence)}, licenceDetail: ${JSON.stringify(licenceDetail)}, latency: 0, ports: ${JSON.stringify(ports)} }, canvasBlendMeta);\n`);
  process.stdout.write(JSON.stringify({ version: reply.version, compileMs: reply.compileMs, wasmBytes: bytes.length }) + "\n");
} finally { await client.close(); await rm(dir, { recursive: true, force: true }); }
