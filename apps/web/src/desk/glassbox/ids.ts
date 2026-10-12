export const GLASSBOX_CONTROLS = ["query", "admitted", "candidates", "node", "integrity"].map((name) => `c:glassbox.${name}`);
const NODE_TYPES = new Set(["module", "param", "port", "op", "finding", "labs", "file", "window", "command", "category", "plate", "preset", "sound", "track"]);
export function glassboxTargetOf(id: string): string | undefined {
  const prefix = "c:glassbox.open:";
  if (!id.startsWith(prefix)) return undefined;
  const target = id.slice(prefix.length), split = target.indexOf("::");
  return target.length <= 240 && split > 0 && target.length > split + 2 && NODE_TYPES.has(target.slice(0, split)) ? target : undefined;
}
export const isGlassboxIdentity = (id: string): boolean => GLASSBOX_CONTROLS.includes(id) || glassboxTargetOf(id) !== undefined;
