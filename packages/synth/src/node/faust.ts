// Load the committed Faust modules (apps/web/public/wam/<id>/) for the engine in Node: tests,
// headless export and benchmarks run the same WASM the browser runs.
import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "@creation-studio/core";
import type { ModuleCode } from "../engine/core.ts";

export const wamDir = path.join(repoRoot, "apps/web/public/wam");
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
