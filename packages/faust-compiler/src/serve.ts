// LGPL compiler implementation runs only in this process. stdout is the JSON
// protocol; compiler diagnostics belong on stderr. One warm libfaust, one job.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { FaustCompiler, LibFaust, instantiateFaustModuleFromFile } from "@grame/faustwasm/dist/esm/index.js";
import { CompilerRequest, CompilerReply, FaustMetadata } from "./protocol.ts";
import { checkImports, checkParameters, measureLatency, parameters } from "./facts.ts";

console.log = (...values: unknown[]) => { process.stderr.write(values.map(String).join(" ") + "\n"); };
const require = createRequire(import.meta.url);
const moduleFile = path.join(path.dirname(require.resolve("@grame/faustwasm/package.json")), "libfaust-wasm/libfaust-wasm.js");
const compiler = new FaustCompiler(new LibFaust(await instantiateFaustModuleFromFile(moduleFile)));
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const reply = (result: CompilerReply) => process.stdout.write(JSON.stringify(CompilerReply.parse(result)) + "\n");

for await (const line of lines) {
  let id = "invalid-request";
  // A bounded request boundary: each compiler/IO failure is an explicit error
  // reply. Libfaust's exception cleanup lets the next request keep using it.
  try {
    const json: unknown = JSON.parse(line);
    if (typeof json === "object" && json !== null && "id" in json && typeof json.id === "string" && json.id.length > 0 && json.id.length <= 120) id = json.id;
    const req = CompilerRequest.parse(json);
    if (req.kind === "version") { reply({ kind: "version", id: req.id, version: compiler.version() }); continue; }
    if (!path.isAbsolute(req.outputDir)) throw new Error("The compiler output folder must be an absolute path.");
    const options = [...req.options];
    const ftz = options.indexOf("-ftz");
    if (ftz >= 0 && options[ftz + 1] !== "2") throw new Error("Faust denormal flushing must use -ftz 2.");
    if (ftz < 0) options.push("-ftz", "2");
    const started = performance.now();
    const factory = await compiler.createPolyDSPFactory(req.name, req.code, options.join(" "));
    if (!factory) throw new Error(compiler.getErrorMessage() || "Faust did not produce a module.");
    const compileMs = performance.now() - started;
    const meta = FaustMetadata.parse(JSON.parse(factory.json));
    const imports = checkImports(factory.module, req.allow);
    checkParameters(factory.module, meta);
    const firstSound = measureLatency(factory.module, meta, req.probe.params, req.probe.frames);
    await mkdir(req.outputDir, { recursive: true });
    const wasm = path.join(req.outputDir, "program.wasm");
    await writeFile(wasm, factory.code);
    await writeFile(path.join(req.outputDir, "dsp-meta.json"), JSON.stringify(meta));
    reply({ kind: "compiled", id: req.id, version: compiler.version(), wasm, meta, params: parameters(meta), imports, inputs: meta.inputs, outputs: meta.outputs, firstSound, compileMs });
  } catch (error) {
    reply({ kind: "error", id, error: error instanceof Error ? error.message : String(error) });
  }
}
