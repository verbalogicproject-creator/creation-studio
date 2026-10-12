// Shared, read-only preset library for the server, CLI and MCP. No spending.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir } from "@creation-studio/core";
import { ModulePreset } from "../schema/preset.ts";
import { Sound } from "../schema/sound.ts";
import type { z } from "zod";

export const safePresetId = (id: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(id);
export const safeModuleId = (id: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id);
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../apps/web/public");
function read<T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | undefined {
  try { const parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, "utf8"))); return parsed.success ? parsed.data : undefined; }
  catch { return undefined; }
}
function factory<T extends { module: { id: string }; origin: string }>(dir: string, key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, module?: string): T[] {
  if (module !== undefined && !safeModuleId(module)) return [];
  let entries: unknown;
  try { entries = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"))[key]; } catch { return []; }
  if (!Array.isArray(entries)) return [];
  const out: T[] = [];
  for (const entry of entries) {
    // Only two checked path components; absolute paths, traversal and symlinks are excluded.
    const parts = typeof entry?.file === "string" ? entry.file.split("/") : [];
    if (parts.length !== 2 || !safeModuleId(parts[0]) || !parts[1].endsWith(".json") || !safePresetId(parts[1].slice(0, -5))) continue;
    const file = path.join(dir, ...parts);
    try { if (fs.lstatSync(path.join(dir, parts[0])).isSymbolicLink() || fs.lstatSync(file).isSymbolicLink()) continue; } catch { continue; }
    const value = read(file, schema);
    if (value && value.module.id === parts[0] && (module === undefined || value.module.id === module)) out.push({ ...value, origin: "factory" });
  }
  return out;
}
function users<T extends { module: { id: string }; id: string; origin: string; created: string }>(kind: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, module?: string): T[] {
  if (module !== undefined && !safeModuleId(module)) return [];
  const root = path.join(dataDir, kind), out: T[] = [];
  let modules: string[];
  try { if (fs.lstatSync(root).isSymbolicLink()) return []; modules = module === undefined ? fs.readdirSync(root).sort() : [module]; } catch { return []; }
  for (const id of modules) {
    if (!safeModuleId(id)) continue;
    const dir = path.join(root, id);
    let files: string[];
    try { if (fs.lstatSync(dir).isSymbolicLink()) continue; files = fs.readdirSync(dir).sort(); } catch { continue; }
    for (const file of files) {
      if (!file.endsWith(".json") || !safePresetId(file.slice(0, -5))) continue;
      const location = path.join(dir, file);
      try { if (fs.lstatSync(location).isSymbolicLink()) continue; } catch { continue; }
      const value = read(location, schema);
      if (value && value.module.id === id && value.id === file.slice(0, -5)) out.push({ ...value, origin: "user" });
    }
  }
  return out.sort((a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id));
}
export const factoryPresets = (module?: string): ModulePreset[] => factory(process.env.STUDIO_PRESETS_DIR ?? path.join(publicDir, "presets"), "presets", ModulePreset, module);
export const userPresets = (module?: string): ModulePreset[] => users("presets", ModulePreset, module);
export const factorySounds = (module?: string): Sound[] => factory(process.env.STUDIO_SOUNDS_DIR ?? path.join(publicDir, "sounds"), "sounds", Sound, module);
export const userSounds = (module?: string): Sound[] => users("sounds", Sound, module);
export const listSounds = (module?: string): Sound[] => [...factorySounds(module), ...userSounds(module)];
