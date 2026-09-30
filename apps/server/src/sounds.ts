// The Sound routes, mounted at /api/sounds (so the access guards in app.ts cover them). A Sound is a preset: an instrument with its
// parameters, data and, where it carries them, effects, sends and cables (packages/synth schema/sound.ts).
//   factory Sounds  ship with the app: apps/web/public/sounds/index.json lists them, <module>/<id>.json holds each; read-only here
//   user Sounds     live in the data folder, sounds/<module>/<id>.json, and appear in every song
// Nothing here spends money, and no route builds a path from anything but a checked id and a checked module id.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir } from "@creation-studio/core";
import { Sound } from "@creation-studio/synth";
import { Hono } from "hono";
import { z, ZodError } from "zod";

/** Factory Sounds sit beside the web app (found from this file, so a worktree reads its own). `STUDIO_SOUNDS_DIR` moves them (tests). */
const factoryDir = () => process.env.STUDIO_SOUNDS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/sounds");
const userDir = () => path.join(dataDir, "sounds");

const Safe = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, "That is not a Sound id.");
const ModuleId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, "That is not a module id.");

/** What the page sends to save a Sound: everything but what the server decides (id, origin, created). */
const NewSound = z.object({ name: z.string().trim().min(1).max(80) }).passthrough();
const Edit = z.object({ name: z.string().trim().min(1).max(80).optional(), tags: z.array(z.string().trim().min(1).max(40)).max(12).optional() });

export const soundRoutes = new Hono();

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));

/** The factory Sounds the index lists (a file that does not parse is skipped, never a failure of the list). */
export function factorySounds(): Sound[] {
  const dir = factoryDir();
  const out: Sound[] = [];
  try {
    const index = readJson(path.join(dir, "index.json")) as { sounds?: { file?: string }[] };
    for (const entry of index.sounds ?? []) {
      if (typeof entry.file !== "string" || entry.file.includes("..")) continue;
      const parsed = Sound.safeParse(readJson(path.join(dir, entry.file)));
      if (parsed.success) out.push({ ...parsed.data, origin: "factory" });
    }
  } catch {
    /* no index: no factory Sounds */
  }
  return out;
}

/** The user's Sounds, of one module or all, newest first. */
export function userSounds(module?: string): Sound[] {
  const root = userDir();
  const out: Sound[] = [];
  let modules: string[] = [];
  try {
    modules = module === undefined ? fs.readdirSync(root) : [module];
  } catch {
    return [];
  }
  for (const m of modules) {
    if (!ModuleId.safeParse(m).success) continue;
    let files: string[] = [];
    try {
      files = fs.readdirSync(path.join(root, m)).filter((f) => f.endsWith(".json"));
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const parsed = Sound.safeParse(readJson(path.join(root, m, f)));
        if (parsed.success) out.push({ ...parsed.data, origin: "user" });
      } catch {
        /* a half-written file: skipped */
      }
    }
  }
  return out.sort((a, b) => b.created.localeCompare(a.created));
}

/** Where a user Sound is, by id (scans the module folders: the id is unique across them). */
function userFile(id: string): { file: string; sound: Sound } | undefined {
  const root = userDir();
  let modules: string[] = [];
  try {
    modules = fs.readdirSync(root);
  } catch {
    return undefined;
  }
  for (const m of modules) {
    if (!ModuleId.safeParse(m).success) continue;
    const file = path.join(root, m, `${id}.json`);
    if (!fs.existsSync(file)) continue;
    const parsed = Sound.safeParse(readJson(file));
    if (parsed.success) return { file, sound: parsed.data };
  }
  return undefined;
}

const invalid = (e: ZodError) => e.issues.map((i) => `${i.path.join(".") || "Sound"}: ${i.message}`).join("; ");
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "sound";

soundRoutes.get("/", (c) => {
  const module = c.req.query("module");
  if (module !== undefined && !ModuleId.safeParse(module).success) return c.json({ error: "That is not a module id." }, 400);
  const factory = factorySounds().filter((s) => module === undefined || s.module.id === module);
  return c.json({ sounds: [...factory, ...userSounds(module)] });
});

soundRoutes.post("/", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "The body is not JSON." }, 400);
  }
  const given = NewSound.safeParse(body);
  if (!given.success) return c.json({ error: invalid(given.error) }, 400);
  const id = `user-${slug(given.data.name)}-${crypto.randomBytes(3).toString("hex")}`;
  const parsed = Sound.safeParse({ ...given.data, id, origin: "user", created: new Date().toISOString() });
  if (!parsed.success) return c.json({ error: invalid(parsed.error) }, 400);
  const moduleId = ModuleId.safeParse(parsed.data.module.id);
  if (!moduleId.success) return c.json({ error: "That is not a module id." }, 400);
  const dir = path.join(userDir(), moduleId.data);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), `${JSON.stringify(parsed.data, null, 2)}\n`);
  return c.json({ sound: parsed.data }, 201);
});

soundRoutes.put("/:id", async (c) => {
  const id = Safe.safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "That is not a Sound id." }, 400);
  if (factorySounds().some((s) => s.id === id.data)) return c.json({ error: "Factory Sounds cannot be changed. Save a copy as your own Sound." }, 403);
  const found = userFile(id.data);
  if (found === undefined) return c.json({ error: `There is no Sound ${id.data}.` }, 404);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "The body is not JSON." }, 400);
  }
  const edit = Edit.safeParse(body);
  if (!edit.success) return c.json({ error: invalid(edit.error) }, 400);
  const next = { ...found.sound, ...(edit.data.name === undefined ? {} : { name: edit.data.name }), ...(edit.data.tags === undefined ? {} : { tags: edit.data.tags }) };
  fs.writeFileSync(found.file, `${JSON.stringify(next, null, 2)}\n`);
  return c.json({ sound: next });
});

soundRoutes.delete("/:id", (c) => {
  const id = Safe.safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "That is not a Sound id." }, 400);
  if (factorySounds().some((s) => s.id === id.data)) return c.json({ error: "Factory Sounds cannot be deleted." }, 403);
  const found = userFile(id.data);
  if (found === undefined) return c.json({ error: `There is no Sound ${id.data}.` }, 404);
  fs.rmSync(found.file);
  return c.json({ deleted: id.data });
});
