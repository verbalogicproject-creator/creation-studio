// A face's presets (DK3 lane P): the module's factory and user presets (/api/module-presets) and, for an instrument, its
// Sounds (/api/sounds). Loaded once per module per page and kept; the bridge reads them synchronously.
import { ModulePreset, Sound } from "@creation-studio/synth";

export type FacePresets = { presets: ModulePreset[]; sounds: Sound[] };
const cache = new Map<string, Promise<FacePresets>>();

async function get<T>(url: string, key: string, parse: (x: unknown) => T | undefined): Promise<T[]> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${key} (${r.status}).`);
  const body = (await r.json()) as Record<string, unknown>;
  return (Array.isArray(body[key]) ? body[key] : []).map(parse).filter((x): x is T => x !== undefined);
}

/** The presets for a module, loaded once; a failed load is forgotten so the next window tries again. */
export function loadFacePresets(module: string, instrument: boolean): Promise<FacePresets> {
  const key = `${module}:${instrument}`;
  let p = cache.get(key);
  if (!p) {
    p = Promise.all([
      get(`/api/module-presets?module=${encodeURIComponent(module)}`, "presets", (x) => ModulePreset.safeParse(x).data),
      instrument ? get(`/api/sounds?module=${encodeURIComponent(module)}`, "sounds", (x) => Sound.safeParse(x).data) : Promise.resolve([] as Sound[]),
    ]).then(([presets, sounds]) => ({ presets, sounds }));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Forget a module's presets (after saving a user preset), so the next load reads them again. */
export const forgetFacePresets = (module: string) => { for (const k of [...cache.keys()]) if (k.startsWith(`${module}:`)) cache.delete(k); };
