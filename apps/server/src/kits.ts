// The kit routes, mounted at /api/kits (so the access guards in app.ts cover them). A kit is eight Drum Kit pads: for each pad its sample (an asset
// reference), its name and its settings. Built-in kits ship with the app (apps/web/public/kits/<id>/kit.json); the user's own live in the data
// folder, kits/<slug>/kit.json, and reference LIBRARY ASSETS by id (the samples are not copied, so a kit is a few hundred bytes).
// Nothing here spends money, and no path is built from anything but a checked slug.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, getAsset } from "@creation-studio/core";
import { Hono } from "hono";
import { z, ZodError } from "zod";

/** Built-in kits sit beside the web app (found from this file, so a worktree reads its own). `STUDIO_KITS_DIR` moves them (tests). */
const builtInDir = () => process.env.STUDIO_KITS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/kits");
const userDir = () => path.join(dataDir, "kits");

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "That is not a kit id.");
const KIT = /^kit:([\w.-]+)\/([\w.-]+)$/;
const PAD_PARAMS = ["tune", "decay", "cutoff", "level", "pan", "start", "end", "reverse", "choke", "mute"] as const;

const PadIn = z.object({
  pad: z.number().int().min(1).max(8),
  name: z.string().trim().min(1).max(80),
  asset: z.object({ id: z.string().min(1).max(160), provider: z.string().max(40).optional(), licence: z.string().max(80).optional(), parentAsset: z.string().max(160).optional(), model: z.string().max(40).optional(), credit: z.string().max(200).optional() }),
  recipe: z.array(z.object({ step: z.string() }).passthrough()).max(24).optional(),
  /** The pad's settings by short name (`tune`, `choke`...): only the ones the song has changed. */
  params: z.record(z.enum(PAD_PARAMS), z.number().finite()).optional(),
});
const NewKit = z.object({ name: z.string().trim().min(1).max(80), pads: z.array(PadIn).min(1).max(8), replace: z.boolean().optional() });

export type KitPad = z.infer<typeof PadIn>;
export type KitSummary = { id: string; name: string; builtIn: boolean; licence: string; pads: KitPad[]; created?: string };

export const kitRoutes = new Hono();

const slugOf = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "kit";
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));

/** A built-in kit.json in the common shape (`params` from its `choke`, which is the only setting the shipped kits carry). */
function builtIn(file: string): KitSummary | undefined {
  try {
    const raw = readJson(file) as { id?: string; name?: string; licence?: string; pads?: { pad: number; name: string; asset: KitPad["asset"]; choke?: number }[] };
    if (typeof raw.id !== "string" || !Array.isArray(raw.pads)) return undefined;
    return { id: raw.id, name: raw.name ?? raw.id, builtIn: true, licence: raw.licence ?? "unknown", pads: raw.pads.map((p) => ({ pad: p.pad, name: p.name, asset: p.asset, ...(p.choke ? { params: { choke: p.choke } } : {}) })) };
  } catch {
    return undefined;
  }
}

function userKit(slug: string): KitSummary | undefined {
  try {
    const raw = readJson(path.join(userDir(), slug, "kit.json")) as { name: string; licence?: string; created?: string; pads: KitPad[] };
    return { id: slug, name: raw.name, builtIn: false, licence: raw.licence ?? "per sample", pads: raw.pads, ...(raw.created === undefined ? {} : { created: raw.created }) };
  } catch {
    return undefined;
  }
}

/** Every kit: the built-in ones first, then the user's, newest first. */
export function listKits(): KitSummary[] {
  const out: KitSummary[] = [];
  try {
    for (const d of fs.readdirSync(builtInDir(), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const k = builtIn(path.join(builtInDir(), d.name, "kit.json"));
      if (k !== undefined) out.push(k);
    }
  } catch {
    /* no built-in kits */
  }
  const mine: KitSummary[] = [];
  try {
    for (const d of fs.readdirSync(userDir(), { withFileTypes: true })) {
      if (!d.isDirectory() || !Slug.safeParse(d.name).success) continue;
      const k = userKit(d.name);
      if (k !== undefined) mine.push(k);
    }
  } catch {
    /* none yet */
  }
  return [...out, ...mine.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))];
}

kitRoutes.get("/", (c) => c.json({ kits: listKits() }));

/** Save the pads as a user kit. A name that exists is refused (409) unless `replace` is true. A pad whose sample is not in the library (and not a built-in kit sound) is refused. */
kitRoutes.post("/", async (c) => {
  const body = NewKit.parse(await c.req.json());
  const seen = new Set<number>();
  for (const p of body.pads) {
    if (seen.has(p.pad)) return c.json({ error: `Pad ${p.pad} is in the kit twice.` }, 422);
    seen.add(p.pad);
    const id = p.asset.id;
    const known = KIT.test(id) ? fs.existsSync(path.join(builtInDir(), KIT.exec(id)![1]!, `${KIT.exec(id)![2]}.wav`)) : getAsset(id) !== null;
    if (!known) return c.json({ error: `Pad ${p.pad}'s sample ${id} is not in the library, so the kit could not keep it.` }, 422);
  }
  const slug = slugOf(body.name);
  if (builtIn(path.join(builtInDir(), slug, "kit.json")) !== undefined) return c.json({ error: `"${body.name}" is the name of a built-in kit. Choose another name.` }, 409);
  const dir = path.join(userDir(), slug);
  if (fs.existsSync(path.join(dir, "kit.json")) && body.replace !== true) return c.json({ error: `A kit called "${body.name}" already exists. Save again to replace it.`, exists: true, id: slug }, 409);
  const pads = [...body.pads].sort((a, b) => a.pad - b.pad);
  const licences = [...new Set(pads.map((p) => p.asset.licence ?? "unknown"))];
  const kit = { id: slug, name: body.name, licence: licences.length === 1 ? licences[0]! : "per sample", created: new Date().toISOString(), pads };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "kit.json"), `${JSON.stringify(kit, null, 2)}\n`);
  return c.json({ kit: { ...kit, builtIn: false } }, 201);
});

kitRoutes.delete("/:id", (c) => {
  const slug = Slug.parse(c.req.param("id"));
  const dir = path.join(userDir(), slug);
  if (!fs.existsSync(path.join(dir, "kit.json"))) return c.json({ error: `There is no kit of yours called ${slug}.` }, 404);
  fs.rmSync(dir, { recursive: true, force: true });
  return c.json({ ok: true });
});

kitRoutes.onError((err, c) => (err instanceof ZodError ? c.json({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 422) : c.json({ error: err.message }, 400)));
