import { moduleSpec, type ModuleSpec } from "@creation-studio/synth";
// Build-time inventory, never a second hand-maintained list. Fetch facts through the existing cache.
const descriptors = import.meta.glob("../../public/wam/*/descriptor.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const SPECS = new Map(Object.entries(descriptors).map(([path, raw]) => { const id = path.split("/").at(-2)!; return [id, moduleSpec(id, JSON.parse(raw))] as const; }));
/** A module's full spec (parameters, ports, category), from its shipped descriptor. */
export const specOf = (id: string): ModuleSpec | undefined => SPECS.get(id);
export const MODULE_CATALOG = [...SPECS].map(([id, spec]) => {
  return { id, name: spec.name, version: spec.version, category: spec.category };
}).sort((a, b) => a.name.localeCompare(b.name));
