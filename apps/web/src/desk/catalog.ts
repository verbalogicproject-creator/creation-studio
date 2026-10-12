import { moduleSpec, type ModuleSpec } from "@creation-studio/synth";
// Build-time inventory, never a second hand-maintained list. Fetch facts through the existing cache.
const descriptors = import.meta.glob("../../public/wam/*/descriptor.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// The DSP's input and output counts (dsp-meta.json; named imports, so only the counts ship): Comp's key input exists only there.
const inputs = import.meta.glob("../../public/wam/*/dsp-meta.json", { import: "inputs", eager: true }) as Record<string, number>;
const outputs = import.meta.glob("../../public/wam/*/dsp-meta.json", { import: "outputs", eager: true }) as Record<string, number>;
const SPECS = new Map(Object.entries(descriptors).map(([path, raw]) => {
  const id = path.split("/").at(-2)!, meta = path.replace("descriptor.json", "dsp-meta.json");
  return [id, moduleSpec(id, JSON.parse(raw), inputs[meta] === undefined ? undefined : { inputs: inputs[meta], outputs: outputs[meta]! })] as const;
}));
/** A module's full spec (parameters, ports, category), from its shipped descriptor. */
export const specOf = (id: string): ModuleSpec | undefined => SPECS.get(id);
export const MODULE_CATALOG = [...SPECS].map(([id, spec]) => {
  return { id, name: spec.name, version: spec.version, category: spec.category };
}).sort((a, b) => a.name.localeCompare(b.name));
