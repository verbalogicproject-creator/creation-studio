// Load the committed Faust modules (apps/web/public/wam/<id>/) for the engine in Node: tests,
// headless export and benchmarks run the same WASM the browser runs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ModuleCode } from "../engine/core.ts";
import type { ModuleInfo } from "../engine/compile.ts";

/**
 * Where the modules live: <this repo>/apps/web/public/wam, found from this file (not from the core
 * package, which can resolve to another checkout through a symlinked node_modules). STUDIO_WAM_DIR
 * overrides it.
 */
export const wamDir = process.env.STUDIO_WAM_DIR
  ? path.resolve(process.env.STUDIO_WAM_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../apps/web/public/wam");
const cache = new Map<string, ModuleCode>();

export function loadModuleCode(type: string): ModuleCode {
  let code = cache.get(type);
  if (!code) {
    const dir = path.join(wamDir, path.basename(type));
    const desc = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
    code = { module: new WebAssembly.Module(fs.readFileSync(path.join(dir, desc.sharedModule))), meta: JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) };
    cache.set(type, code);
  }
  return code;
}

export function loadModules(types: Iterable<string>): Record<string, ModuleCode> {
  return Object.fromEntries([...new Set(types)].map((t) => [t, loadModuleCode(t)]));
}

/** What the graph compiler needs about an installed module (descriptor + Faust metadata). */
export function moduleInfo(type: string): ModuleInfo {
  const dir = path.join(wamDir, path.basename(type));
  const desc = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
  const meta = loadModuleCode(type).meta;
  return { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: meta.inputs, outputs: meta.outputs, latencySamples: desc.latency ?? desc.latencySamples?.eco ?? 0 };
}

/** Every installed module (folders in apps/web/public/wam with a descriptor). */
export function installedModules(): Map<string, ModuleInfo> {
  return new Map(fs.readdirSync(wamDir).filter((d) => fs.existsSync(path.join(wamDir, d, "descriptor.json"))).map((d) => [d, moduleInfo(d)]));
}
