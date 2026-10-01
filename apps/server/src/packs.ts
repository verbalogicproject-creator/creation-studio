// The pack routes, mounted at /api/packs (so the Origin and Host guard in app.ts covers them). A SAMPLE PACK is a folder of one-shots somewhere on the device
// (a download such as "ALI3N KIT": hundreds of WAVs in type folders). It is INDEXED IN PLACE and never copied: registering a folder remembers its path in the data
// folder (packs.json) and lists what is in it; a sample is copied into the library (an asset, 48 kHz 24-bit WAV, licence "pack: <name>, terms unknown") only when it
// is USED (on a pad, a Sample Synth, the Forge). The same file used twice is the same asset (its content hash says so). Forgetting a pack forgets the index only:
// the folder and every asset made from it stay.
//
// SAFETY. A folder is accepted only when its real path is inside an allowed root: by default the user's home and /storage/emulated/0, or the colon-separated list in
// the environment variable STUDIO_PACK_ROOTS (absolute paths; the variable REPLACES the defaults). A file is addressed by pack id and a path RELATIVE to the pack, which
// is refused when it is absolute, has `..`, or its real path (symlinks resolved) leaves the pack's real folder; symlinks are not followed when indexing. Only audio
// extensions are served. Nothing here spends money, and every route sits behind the Origin guard (no GET changes anything).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addAsset, dataDir, listAssets, type Asset } from "@creation-studio/core";
import { toWav } from "../../../packages/edit/src/index.ts"; // relative: in a worktree the package name resolves to the main checkout
import { Hono } from "hono";
import { z, ZodError } from "zod";
import { claimText, folderType, nameClaims, type NameClaims, type PackType } from "./packnames.ts";

export const AUDIO_EXTENSIONS = [".wav", ".mp3", ".flac", ".ogg", ".oga", ".aif", ".aiff", ".m4a"] as const;
const MIME: Record<string, string> = { ".wav": "audio/wav", ".mp3": "audio/mpeg", ".flac": "audio/flac", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".aif": "audio/aiff", ".aiff": "audio/aiff", ".m4a": "audio/mp4" };
/** A file bigger than this is not made into a sample (the same order as the upload limit): preview it, cut it first. */
export const MAX_USE_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 20000;
const MAX_DEPTH = 8;
const RESCAN_AFTER_MS = 60_000;

export type PackFile = { path: string; name: string; dir: string; bytes: number; ext: string; type: PackType | null; tag: string; claims: NameClaims; claim: string | null; seconds: number | null };
type Stored = { id: string; name: string; root: string; added: string };
type Index = { at: number; files: PackFile[]; midi: number };

export const packRoutes = new Hono();

// ---------- the allowed places ----------

/** The roots a pack folder may be in: STUDIO_PACK_ROOTS (replaces the defaults) or the user's home and /storage/emulated/0. Only roots that exist, by real path. */
export function allowedRoots(): string[] {
  const raw = process.env.STUDIO_PACK_ROOTS;
  const wanted = raw !== undefined && raw.trim() !== "" ? raw.split(path.delimiter).map((s) => s.trim()).filter(Boolean) : [os.homedir(), "/storage/emulated/0"];
  const out: string[] = [];
  for (const r of wanted) {
    try {
      out.push(fs.realpathSync(r));
    } catch {
      /* a root that is not there on this device */
    }
  }
  return out;
}

/** True when `real` is `root` or inside it. Both are real paths. */
export const isInside = (real: string, root: string): boolean => real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

/** A relative path in a pack, checked on its text alone: not empty, not absolute, no `..` segment, no NUL. Returns the cleaned segments, or undefined. */
export function cleanRelative(rel: string): string[] | undefined {
  if (rel === "" || rel.includes("\0") || rel.startsWith("/") || rel.startsWith("\\") || /^[A-Za-z]:/.test(rel)) return undefined;
  const parts = rel.split(/[\\/]+/).filter((p) => p !== "" && p !== ".");
  if (parts.length === 0 || parts.some((p) => p === "..")) return undefined;
  return parts;
}

/** The real path of a file in a pack, or an error sentence. The real path must be inside the pack's real folder (a symlink out is refused) and a file with an audio extension. */
export function resolveInPack(root: string, rel: string): { file: string } | { error: string; status: 400 | 403 | 404 } {
  const parts = cleanRelative(rel);
  if (parts === undefined) return { error: "That path is not allowed.", status: 400 };
  const joined = path.join(root, ...parts);
  let real: string;
  try {
    real = fs.realpathSync(joined);
  } catch {
    return { error: "There is no such file in the pack.", status: 404 };
  }
  if (!isInside(real, root)) return { error: "That file is outside the pack.", status: 403 };
  const ext = path.extname(real).toLowerCase();
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return { error: "That is not an audio file.", status: 400 };
  try {
    if (!fs.statSync(real).isFile()) return { error: "That is not a file.", status: 400 };
  } catch {
    return { error: "There is no such file in the pack.", status: 404 };
  }
  return { file: real };
}

// ---------- the registry (packs.json in the data folder) ----------

const registryFile = () => path.join(dataDir, "packs.json");
function readRegistry(): Stored[] {
  try {
    const raw = JSON.parse(fs.readFileSync(registryFile(), "utf8")) as { packs?: Stored[] };
    return (raw.packs ?? []).filter((p) => typeof p.id === "string" && typeof p.root === "string");
  } catch {
    return [];
  }
}
function writeRegistry(packs: Stored[]) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${registryFile()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, packs }, null, 2)}\n`);
  fs.renameSync(tmp, registryFile());
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "pack";
const packId = (name: string, root: string) => `${slug(name)}-${crypto.createHash("sha1").update(root).digest("hex").slice(0, 8)}`;

// ---------- the index ----------

const indexes = new Map<string, Index>();

/** Walk a pack's folder: every audio file (by relative path), and a count of MIDI files. Symlinks are not followed. Dot files and folders are skipped. */
export function scanPack(root: string): { files: PackFile[]; midi: number } {
  const files: PackFile[] = [];
  let midi = 0;
  const walk = (dir: string, rel: string[], depth: number) => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
      const next = [...rel, e.name];
      if (e.isDirectory()) {
        walk(path.join(dir, e.name), next, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (ext === ".mid" || ext === ".midi") {
        midi += 1;
        continue;
      }
      if (!(AUDIO_EXTENSIONS as readonly string[]).includes(ext)) continue;
      let bytes = 0;
      try {
        bytes = fs.statSync(path.join(dir, e.name)).size;
      } catch {
        continue;
      }
      const dirRel = rel.join("/");
      const { type, tag } = folderType(rel[0] ?? "");
      const claims = nameClaims(e.name);
      files.push({ path: next.join("/"), name: e.name, dir: dirRel, bytes, ext, type: type ?? null, tag: rel.length === 0 ? "" : tag, claims, claim: claimText(claims) ?? null, seconds: null });
    }
  };
  walk(root, [], 0);
  files.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true, sensitivity: "base" }));
  return { files, midi };
}

function indexOf(p: Stored): Index {
  const hit = indexes.get(p.id);
  if (hit !== undefined && Date.now() - hit.at < RESCAN_AFTER_MS) return hit;
  const { files, midi } = scanPack(p.root);
  const fresh = { at: Date.now(), files, midi };
  indexes.set(p.id, fresh);
  return fresh;
}

/** A WAV's length from its header (no decoding), or null for anything else or a header that cannot be read. */
export function wavSeconds(file: string): number | null {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      if (n < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
      let byteRate = 0;
      for (let at = 12; at + 8 <= n; ) {
        const id = buf.toString("ascii", at, at + 4), size = buf.readUInt32LE(at + 4);
        if (id === "fmt " && at + 20 <= n) byteRate = buf.readUInt32LE(at + 16);
        if (id === "data") return byteRate > 0 ? Math.round((Math.min(size, fs.fstatSync(fd).size - at - 8) / byteRate) * 1000) / 1000 : null;
        at += 8 + size + (size % 2);
      }
      return null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

// ---------- summaries ----------

type Dir = { dir: string; files: number; type: PackType | null; tag: string };
function summary(p: Stored, idx: Index) {
  const dirs = new Map<string, Dir>();
  for (const f of idx.files) {
    const d = dirs.get(f.dir) ?? { dir: f.dir, files: 0, type: f.type, tag: f.tag };
    d.files += 1;
    dirs.set(f.dir, d);
  }
  return { id: p.id, name: p.name, path: p.root, added: p.added, files: idx.files.length, bytes: idx.files.reduce((n, f) => n + f.bytes, 0), midi: idx.midi, folders: [...dirs.values()].sort((a, b) => a.dir.localeCompare(b.dir, "en", { numeric: true, sensitivity: "base" })) };
}

const find = (id: string): Stored | undefined => readRegistry().find((p) => p.id === id);

// ---------- routes ----------

packRoutes.get("/", (c) => c.json({ packs: readRegistry().map((p) => summary(p, indexOf(p))), roots: allowedRoots() }));

const AddBody = z.object({ path: z.string().trim().min(1, "Give the folder's path.").max(1024) });

/** Register a pack folder (the path of a folder in an allowed place); registering the same folder again returns the pack it already is. */
packRoutes.post("/", async (c) => {
  const { path: given } = AddBody.parse(await c.req.json().catch(() => ({})));
  if (!path.isAbsolute(given) || given.includes("\0")) return c.json({ error: "Give the full path of the folder, starting with /." }, 422);
  let real: string;
  try {
    real = fs.realpathSync(given);
  } catch {
    return c.json({ error: "There is no such folder." }, 404);
  }
  if (!allowedRoots().some((r) => isInside(real, r))) return c.json({ error: "That folder is outside the allowed places." }, 403);
  let isDir = false;
  try {
    isDir = fs.statSync(real).isDirectory();
  } catch {
    /* handled below */
  }
  if (!isDir) return c.json({ error: "That is not a folder." }, 422);
  const existing = readRegistry();
  const found = existing.find((p) => p.root === real);
  if (found !== undefined) return c.json({ pack: summary(found, indexOf(found)), reused: true });
  const name = path.basename(real) || "Pack";
  const stored: Stored = { id: packId(name, real), name, root: real, added: new Date().toISOString() };
  const idx = { at: Date.now(), ...scanPack(real) };
  if (idx.files.length === 0) return c.json({ error: "No audio files found in that folder." }, 422);
  indexes.set(stored.id, idx);
  writeRegistry([...existing.filter((p) => p.id !== stored.id), stored]);
  return c.json({ pack: summary(stored, idx), reused: false }, 201);
});

packRoutes.get("/:id", (c) => {
  const p = find(c.req.param("id"));
  return p === undefined ? c.json({ error: "There is no such pack." }, 404) : c.json({ pack: summary(p, indexOf(p)) });
});

/** Forget a pack: the index only. The folder, and every asset made from its files, are left alone. */
packRoutes.delete("/:id", (c) => {
  const id = c.req.param("id");
  const all = readRegistry();
  if (!all.some((p) => p.id === id)) return c.json({ error: "There is no such pack." }, 404);
  writeRegistry(all.filter((p) => p.id !== id));
  indexes.delete(id);
  return c.json({ ok: true });
});

const Page = z.object({ dir: z.string().max(512).optional(), type: z.string().max(20).optional(), q: z.string().max(80).optional(), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(50) });

/** A page of a pack's files, filtered by folder (`dir`, exact), type, and words of the name. */
packRoutes.get("/:id/files", (c) => {
  const p = find(c.req.param("id"));
  if (p === undefined) return c.json({ error: "There is no such pack." }, 404);
  const q = Page.parse(c.req.query());
  const words = (q.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const idx = indexOf(p);
  const all = idx.files.filter((f) => (q.dir === undefined || f.dir === q.dir) && (q.type === undefined || f.type === q.type) && words.every((w) => f.name.toLowerCase().includes(w)));
  const files = all.slice(q.offset, q.offset + q.limit).map((f) => {
    if (f.seconds === null && f.ext === ".wav") {
      const real = resolveInPack(p.root, f.path);
      if ("file" in real) f.seconds = wavSeconds(real.file);
    }
    return f;
  });
  return c.json({ total: all.length, offset: q.offset, limit: q.limit, files });
});

/** Stream one file for preview (with Range, so the player can seek). Audio extensions only; no change to anything. */
packRoutes.get("/:id/file", (c) => {
  const p = find(c.req.param("id"));
  if (p === undefined) return c.json({ error: "There is no such pack." }, 404);
  const r = resolveInPack(p.root, c.req.query("path") ?? "");
  if ("error" in r) return c.json({ error: r.error }, r.status);
  const size = fs.statSync(r.file).size;
  const type = MIME[path.extname(r.file).toLowerCase()] ?? "application/octet-stream";
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
  let start = 0, end = size - 1, status = 200;
  if (range !== null && (range[1] !== "" || range[2] !== "")) {
    if (range[1] === "") {
      start = Math.max(0, size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== "") end = Math.min(size - 1, Number(range[2]));
    }
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    status = 206;
  }
  const headers: Record<string, string> = { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Cache-Control": "private, max-age=60" };
  if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  return new Response(fs.createReadStream(r.file, { start, end }) as never, { status, headers });
});

const UseBody = z.object({ path: z.string().min(1).max(1024) });
const tmpDir = () => {
  const d = path.join(dataDir, "tmp");
  fs.mkdirSync(d, { recursive: true });
  return d;
};

/**
 * Use a pack file: copy it into the library as an asset (a 48 kHz 24-bit WAV; model "pack", the pack's name and the file's path as provenance, licence "pack: <name>,
 * terms unknown"). The same file (by content) is the same asset, so using it again returns it. The reference to put on a pad comes back too.
 */
packRoutes.post("/:id/use", async (c) => {
  const p = find(c.req.param("id"));
  if (p === undefined) return c.json({ error: "There is no such pack." }, 404);
  const { path: rel } = UseBody.parse(await c.req.json().catch(() => ({})));
  const r = resolveInPack(p.root, rel);
  if ("error" in r) return c.json({ error: r.error }, r.status);
  const size = fs.statSync(r.file).size;
  if (size > MAX_USE_BYTES) return c.json({ error: `That file is ${Math.round(size / 1048576)} MB, over the ${MAX_USE_BYTES / 1048576} MB a sample may be. Cut it first.` }, 413);
  const sha1 = crypto.createHash("sha1").update(fs.readFileSync(r.file)).digest("hex");
  const answer = (a: Asset, reused: boolean, status: 200 | 201) => c.json({ asset: a, ref: { id: a.id, provider: "pack", licence: a.meta.licence as string | undefined }, reused }, status);
  const same = listAssets({ model: "pack", limit: 5000 }).find((a) => (a.meta.pack as { sha1?: string } | undefined)?.sha1 === sha1);
  if (same !== undefined) return answer(same, true, 200);
  const out = path.join(tmpDir(), `${crypto.randomBytes(6).toString("hex")}.wav`);
  try {
    await toWav(r.file, out);
    const parts = cleanRelative(rel)!;
    const name = path.basename(parts[parts.length - 1]!, path.extname(parts[parts.length - 1]!));
    const folder = folderType(parts[0] ?? "");
    const claims = nameClaims(parts[parts.length - 1]!);
    const licence = `pack: ${p.name}, terms unknown`;
    const asset = await addAsset({
      model: "pack",
      kind: "derived",
      title: name,
      prompt: `Pack sample ${p.name}/${parts.join("/")}`,
      audio: fs.readFileSync(out),
      ext: "wav",
      mime: "audio/wav",
      parentId: null,
      meta: { licence, pack: { id: p.id, name: p.name, path: parts.join("/"), sha1, type: folder.type ?? null, tag: parts.length > 1 ? folder.tag : "", claims } },
    });
    return answer(asset, false, 201);
  } catch (e) {
    return c.json({ error: `That file could not be converted: ${(e as Error).message.slice(0, 200)}` }, 415);
  } finally {
    fs.rmSync(out, { force: true });
  }
});

packRoutes.onError((err, c) => (err instanceof ZodError ? c.json({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 422) : c.json({ error: err.message }, 400)));
