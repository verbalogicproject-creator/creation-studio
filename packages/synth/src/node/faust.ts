// Load the committed Faust modules (apps/web/public/wam/<id>/) for the engine in Node: tests,
// headless export and benchmarks run the same WASM the browser runs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ModuleCode } from "../engine/core.ts";
import { decodeWav, type SampleData } from "../engine/sampler.ts";
import { moduleInfoOf, type ModuleInfo } from "../engine/compile.ts";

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

const descriptorOf = (type: string) => JSON.parse(fs.readFileSync(path.join(wamDir, path.basename(type), "descriptor.json"), "utf8"));

/** WASM code of every listed module type. Native modules (the Drum Kit) have none and are left out. */
export function loadModules(types: Iterable<string>): Record<string, ModuleCode> {
  return Object.fromEntries([...new Set(types)].filter((t) => !descriptorOf(t).native).map((t) => [t, loadModuleCode(t)]));
}

/** What the graph compiler needs about an installed module (descriptor + Faust metadata). */
export function moduleInfo(type: string): ModuleInfo {
  const dir = path.join(wamDir, path.basename(type));
  const desc = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
  if (desc.native) return moduleInfoOf(type, desc);
  const meta = loadModuleCode(type).meta;
  return moduleInfoOf(type, desc, meta);
}

/** Every installed module (folders in apps/web/public/wam with a descriptor). */
export function installedModules(): Map<string, ModuleInfo> {
  return new Map(fs.readdirSync(wamDir).filter((d) => fs.existsSync(path.join(wamDir, d, "descriptor.json"))).map((d) => [d, moduleInfo(d)]));
}

/** Where the built-in kits live: <repo>/apps/web/public/kits (STUDIO_KITS_DIR overrides it). */
export const kitsDir = process.env.STUDIO_KITS_DIR ? path.resolve(process.env.STUDIO_KITS_DIR) : path.resolve(wamDir, "../kits");

/** Where the shipped wavetables live: <repo>/apps/web/public/wavetables (STUDIO_WAVETABLES_DIR overrides it). */
export const wavetablesDir = process.env.STUDIO_WAVETABLES_DIR ? path.resolve(process.env.STUDIO_WAVETABLES_DIR) : path.resolve(wamDir, "../wavetables");

/** Bytes of the WAV file an asset id names, or undefined. The built-in kits are `kit:<kit>/<sound>` and the shipped wavetables `wt:<pack>/<name>`; other ids come from a library the caller resolves. */
export type SampleResolver = (id: string) => Uint8Array | undefined;
export const builtinKitSample: SampleResolver = (id) => {
  const m = /^(kit|wt):([\w.-]+)\/([\w.-]+)$/.exec(id);
  if (!m || m[2]!.includes("..") || m[3]!.includes("..")) return undefined;
  const file = path.join(m[1] === "kit" ? kitsDir : wavetablesDir, m[2]!, `${m[3]}.wav`);
  return fs.existsSync(file) ? fs.readFileSync(file) : undefined;
};

/** Decode the samples the given asset ids name. An id the resolver does not know (or that is not a WAV) is left out: its pad is empty. */
export function loadSamples(ids: Iterable<string>, resolve: SampleResolver = builtinKitSample): Record<string, SampleData> {
  const out: Record<string, SampleData> = {};
  for (const id of new Set(ids)) {
    const bytes = resolve(id);
    if (!bytes) continue;
    try { out[id] = decodeWav(bytes); } catch { /* not a WAV we can read: the pad stays empty */ }
  }
  return out;
}
