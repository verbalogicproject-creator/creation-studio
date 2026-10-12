import { moduleSpec } from "@creation-studio/synth";
// Build-time inventory, never a second hand-maintained list. Fetch facts through the existing cache.
const descriptors = import.meta.glob("../../public/wam/*/descriptor.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
export const MODULE_CATALOG = Object.entries(descriptors).map(([path, raw]) => {
  const id = path.split("/").at(-2)!;
  const spec = moduleSpec(id, JSON.parse(raw));
  return { id, name: spec.name, version: spec.version, category: spec.category };
}).sort((a, b) => a.name.localeCompare(b.name));
