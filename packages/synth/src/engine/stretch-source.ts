// The source text of the Signalsmith Stretch library's worklet build (signalsmith-stretch 1.3.2, MIT, see NOTICE). The engine
// runs that text in its own scope (stretch.ts) to get the library's processor class with its WASM, so the stretching is the
// library's own code, driven block by block from the render Worker or from Node.
//
// This file is the Node/test version (it reads the installed package). The browser bundles replace it with the text itself
// (scripts/runtime-config.ts, a plugin on this file), because a bundle has no file system.
type NodeProcess = { getBuiltinModule?: (id: string) => any };

export default function stretchSource(): string {
  const proc = (globalThis as { process?: NodeProcess }).process;
  const mod = proc?.getBuiltinModule?.("node:module"), fs = proc?.getBuiltinModule?.("node:fs");
  if (!mod || !fs) throw new Error("The stretch library's source is not available here.");
  const file = mod.createRequire(import.meta.url).resolve("signalsmith-stretch");
  return fs.readFileSync(file, "utf8");
}
