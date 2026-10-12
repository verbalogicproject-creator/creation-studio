// Free module preset routes; mounted under the same /api guard as Sounds.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@creation-studio/core";
import { ModulePreset, PresetTag } from "@creation-studio/synth";
import { factoryPresets, userPresets, safeModuleId, safePresetId } from "@creation-studio/synth/node";
import { Hono } from "hono";
import { z } from "zod";
const NewPreset = ModulePreset.omit({ id: true, origin: true, created: true }).extend({ name: z.string().trim().min(1).max(60) });
const Edit = z.object({ name: z.string().trim().min(1).max(60).optional(), tags: z.array(PresetTag).max(12).optional() }).strict().refine((v) => v.name !== undefined || v.tags !== undefined, "Give a name or tags.");
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "preset";
const root = () => path.join(dataDir, "presets");
// Refuse symlink destinations as well as unsafe ids.
function safeDestination(module: string, id: string): string | undefined {
  if (!safeModuleId(module) || !safePresetId(id)) return undefined;
  const dir = path.join(root(), module), file = path.join(dir, `${id}.json`);
  for (const p of [root(), dir, file]) if (fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink()) return undefined;
  return file;
}
export const modulePresetRoutes = new Hono();
modulePresetRoutes.get("/", (c) => {
  const module = c.req.query("module");
  if (module !== undefined && !safeModuleId(module)) return c.json({ error: "That is not a module id." }, 400);
  return c.json({ presets: [...factoryPresets(module), ...userPresets(module)] });
});
modulePresetRoutes.post("/", async (c) => {
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "The body is not JSON." }, 400); }
  const parsed = NewPreset.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
  const id = `user-${slug(parsed.data.name)}-${crypto.randomBytes(6).toString("hex")}`;
  const preset = ModulePreset.parse({ ...parsed.data, id, origin: "user", created: new Date().toISOString() });
  const file = safeDestination(preset.module.id, id);
  if (!file) return c.json({ error: "That is not a safe module preset path." }, 400);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(preset, null, 2)}\n`, { flag: "wx" });
  return c.json({ preset }, 201);
});
modulePresetRoutes.on(["PATCH", "DELETE"], "/:module/:id", async (c) => {
  const module = c.req.param("module"), id = c.req.param("id");
  const file = safeDestination(module, id);
  if (!file) return c.json({ error: "That is not a safe module preset path." }, 400);
  if (factoryPresets(module).some((p) => p.id === id)) return c.json({ error: "Factory presets cannot be changed or deleted. Save a copy." }, 403);
  const found = userPresets(module).find((p) => p.id === id);
  if (!found) return c.json({ error: "There is no such user preset." }, 404);
  if (c.req.method === "DELETE") { fs.rmSync(file); return c.json({ deleted: id }); }
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "The body is not JSON." }, 400); }
  const edit = Edit.safeParse(body);
  if (!edit.success) return c.json({ error: edit.error.message }, 400);
  const preset = { ...found, ...edit.data };
  fs.writeFileSync(file, `${JSON.stringify(preset, null, 2)}\n`);
  return c.json({ preset });
});
