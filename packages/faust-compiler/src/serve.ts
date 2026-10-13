// LGPL compiler implementation runs only in this process. stdout is the JSON
// protocol; compiler diagnostics belong on stderr. One warm libfaust, one job.
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { promisify } from "node:util";
import path from "node:path";
import { createInterface } from "node:readline";
import { FaustCompiler, LibFaust, instantiateFaustModuleFromFile } from "@grame/faustwasm/dist/esm/index.js";
import { CompilerRequest, CompilerReply, FaustMetadata } from "./protocol.ts";
import { checkImports, checkParameters, measureLatency, parameters } from "./facts.ts";

console.log = (...values: unknown[]) => { process.stderr.write(values.map(String).join(" ") + "\n"); };
const require = createRequire(import.meta.url);
const moduleFile = path.join(path.dirname(require.resolve("@grame/faustwasm/package.json")), "libfaust-wasm/libfaust-wasm.js");
const faustModule = await instantiateFaustModuleFromFile(moduleFile);
const compiler = new FaustCompiler(new LibFaust(faustModule));

// The native Faust compiler (built from source into ~/.local/opt/faust, or STUDIO_FAUST): no WebAssembly memory cap (a canvas of
// three heavy effects aborted libfaust-wasm, LABS) and compiled with exactly the libraries libfaust-wasm ships, copied out of its
// virtual file system once, so a canvas sounds like the same effects as standalone plugins. libfaust-wasm stays the fallback.
const nativeFaust = process.env.STUDIO_FAUST ?? path.join(os.homedir(), ".local/opt/faust/bin/faust");
// Opt-in (STUDIO_FAUST_NATIVE=1) until its renders match libfaust-wasm exactly: on 2026-10-13 a native compile differed from
// the same effects as plain inserts (max error 0.38) even with the bundled libraries, cause not yet found.
const useNative = existsSync(nativeFaust) && process.env.STUDIO_FAUST_NATIVE === "1";
const run = promisify(execFile);
let libDir: string | undefined;
function bundledLibraries(): string {
  if (libDir) return libDir;
  const fs = (faustModule as unknown as { FS: { readdir(d: string): string[]; readFile(p: string, o: { encoding: "utf8" }): string } }).FS;
  const dir = mkdtempSync(path.join(os.tmpdir(), "faust-libs-"));
  for (const name of fs.readdir("/usr/share/faust")) if (name.endsWith(".lib")) writeFileSync(path.join(dir, name), fs.readFile(`/usr/share/faust/${name}`, { encoding: "utf8" }));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  return (libDir = dir);
}
let nativeVersion: string | undefined;
async function versionOf(): Promise<string> {
  if (!useNative) return compiler.version();
  nativeVersion ??= (await run(nativeFaust, ["--version"])).stdout.match(/Version\s+([\d.]+)/)?.[1] ?? "unknown";
  return `native ${nativeVersion}, libraries ${compiler.version()}`;
}
/** One native compile: the same external-memory WebAssembly a poly factory makes (`-lang wasm-e`), plus its JSON. */
async function compileNative(name: string, code: string, options: string[]): Promise<{ code: Uint8Array; module: WebAssembly.Module; json: string }> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "faust-canvas-"));
  try {
    const dsp = path.join(dir, `${name}.dsp`), wasm = path.join(dir, `${name}.wasm`);
    await writeFile(dsp, code);
    try { await run(nativeFaust, ["-lang", "wasm-e", ...options, "-json", "-I", bundledLibraries(), "-o", wasm, dsp], { cwd: dir, maxBuffer: 1 << 24 }); }
    catch (e) { throw new Error(((e as { stderr?: string }).stderr || String(e)).trim().slice(0, 1800)); }
    const bytes = new Uint8Array(await readFile(wasm));
    return { code: bytes, module: await WebAssembly.compile(bytes), json: await readFile(path.join(dir, `${name}.json`), "utf8") };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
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
    if (req.kind === "version") { reply({ kind: "version", id: req.id, version: await versionOf() }); continue; }
    if (!path.isAbsolute(req.outputDir)) throw new Error("The compiler output folder must be an absolute path.");
    const options = [...req.options];
    const ftz = options.indexOf("-ftz");
    if (ftz >= 0 && options[ftz + 1] !== "2") throw new Error("Faust denormal flushing must use -ftz 2.");
    if (ftz < 0) options.push("-ftz", "2");
    const started = performance.now();
    const factory = useNative ? await compileNative(req.name, req.code, options) : await compiler.createPolyDSPFactory(req.name, req.code, options.join(" "));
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
    reply({ kind: "compiled", id: req.id, version: await versionOf(), wasm, meta, params: parameters(meta), imports, inputs: meta.inputs, outputs: meta.outputs, firstSound, compileMs });
  } catch (error) {
    reply({ kind: "error", id, error: error instanceof Error ? error.message : String(error) });
  }
}
