// The song template routes, mounted at /api/templates (so the access guards in app.ts cover them). A template is a song kept
// without its notes and audio (apps/web/src/pages/Synth/templates.ts `songAsTemplate`): tracks, Sounds, returns and sections.
//   user templates  live in the data folder, templates/<id>.json = { id, name, created, song }
// Nothing here spends money, and no route builds a path from anything but a checked id. The server checks again that a template
// carries no notes, audio, recordings or asset references, whatever the page sent.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@creation-studio/core";
import { Song } from "@creation-studio/synth";
import { Hono } from "hono";
import { z } from "zod";

const userDir = () => path.join(dataDir, "templates");
const Safe = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, "That is not a template id.");
const NewTemplate = z.object({ name: z.string().trim().min(1).max(80), song: z.unknown() });
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "template";

const isAssetRef = (v: unknown): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as Record<string, unknown>).id === "string" && typeof (v as Record<string, unknown>).provider === "string";
const holdsAsset = (v: unknown): boolean => isAssetRef(v) || (Array.isArray(v) ? v.some(holdsAsset) : typeof v === "object" && v !== null && Object.values(v).some(holdsAsset));

/** Why a song is not a template (empty when it is one): a template keeps structure, never notes or audio. */
export function templateProblems(song: Song): string[] {
  const problems: string[] = [];
  if (song.patterns.some((p) => p.kind !== "midi" || Object.values(p.notes).some((n) => n.length > 0))) problems.push("A template carries no notes and no audio clips.");
  if (song.takes.length > 0 || song.analyses.length > 0) problems.push("A template carries no recordings.");
  if (holdsAsset(song.channels) || holdsAsset(song.buses) || holdsAsset(song.master)) problems.push("A template carries no audio files (samples, frozen tracks).");
  return problems;
}

export const templateRoutes = new Hono();

type Saved = { id: string; name: string; created: string; song: Song };
const read = (file: string): Saved | undefined => {
  // One damaged or half-written file must not take the whole list down: it is skipped.
  let raw: { id?: unknown; name?: unknown; created?: unknown; song?: unknown };
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")) as typeof raw; } catch { return undefined; }
  const song = Song.safeParse(raw.song);
  return song.success && typeof raw.id === "string" && typeof raw.name === "string" && typeof raw.created === "string" ? { id: raw.id, name: raw.name, created: raw.created, song: song.data } : undefined;
};

templateRoutes.get("/", (c) => {
  const dir = userDir();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
  const templates = files.flatMap((f) => { const t = read(path.join(dir, f)); return t ? [t] : []; }).sort((a, b) => b.created.localeCompare(a.created));
  return c.json({ templates });
});

templateRoutes.post("/", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "The body is not JSON." }, 400);
  }
  const given = NewTemplate.safeParse(body);
  if (!given.success) return c.json({ error: given.error.issues.map((i) => `${i.path.join(".") || "Template"}: ${i.message}`).join("; ") }, 400);
  const song = Song.safeParse(given.data.song);
  if (!song.success) return c.json({ error: "That is not a song." }, 400);
  const problems = templateProblems(song.data);
  if (problems.length > 0) return c.json({ error: problems.join(" ") }, 400);
  const id = `user-${slug(given.data.name)}-${crypto.randomBytes(3).toString("hex")}`;
  const saved: Saved = { id, name: given.data.name, created: new Date().toISOString(), song: song.data };
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(path.join(userDir(), `${id}.json`), `${JSON.stringify(saved, null, 2)}\n`);
  return c.json({ template: saved }, 201);
});

templateRoutes.delete("/:id", (c) => {
  const id = Safe.safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "That is not a template id." }, 400);
  const file = path.join(userDir(), `${id.data}.json`);
  if (!fs.existsSync(file)) return c.json({ error: `There is no template ${id.data}.` }, 404);
  fs.rmSync(file);
  return c.json({ deleted: id.data });
});
