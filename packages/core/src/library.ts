// The asset library: every take ever generated or recorded, with its prompt, analysis and
// provenance. Files live in <data>/assets/<id>/, metadata in SQLite.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assetsDir, dataDir, parentsDir, repoRoot } from "./config.ts";
import { database } from "./db.ts";
import { loudness, probe } from "./ffmpeg.ts";
import { sampleAssets } from "../../synth/src/engine/compile.ts";
import type { Song } from "../../synth/src/schema/song.ts";

export type Asset = {
  id: string;
  created: string;
  model: string;
  kind: "clip" | "pro" | "realtime" | "derived" | "voice" | "image" | "sfx" | "render";
  project: string | null;
  preset: string | null;
  cue: string | null;
  title: string;
  brief: string | null;
  prompt: string;
  lyrics: string | null;
  structure: unknown;
  file: string;
  mime: string;
  duration: number | null;
  sampleRate: number | null;
  channels: number | null;
  loudness: number | null;
  bpm: number | null;
  key: string | null;
  tags: string[];
  rating: number;
  favorite: boolean;
  parentId: string | null;
  cost: number;
  meta: Record<string, unknown>;
  hasEmbedding: boolean;
};

type Row = Record<string, unknown>;

function fromRow(r: Row): Asset {
  return {
    id: r.id as string, created: r.created as string, model: r.model as string, kind: r.kind as Asset["kind"],
    project: (r.project as string) ?? null, preset: (r.preset as string) ?? null, cue: (r.cue as string) ?? null,
    title: r.title as string, brief: (r.brief as string) ?? null, prompt: r.prompt as string, lyrics: (r.lyrics as string) ?? null,
    structure: r.structure ? safeJson(r.structure as string) : null, file: r.file as string, mime: r.mime as string,
    duration: (r.duration as number) ?? null, sampleRate: (r.sample_rate as number) ?? null, channels: (r.channels as number) ?? null,
    loudness: (r.loudness as number) ?? null, bpm: (r.bpm as number) ?? null, key: (r.musical_key as string) ?? null,
    tags: safeJson(r.tags as string) as string[], rating: r.rating as number, favorite: Boolean(r.favorite),
    parentId: (r.parent_id as string) ?? null, cost: r.cost as number, meta: safeJson(r.meta as string) as Record<string, unknown>,
    hasEmbedding: r.embedding != null,
  };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export const assetPath = (a: Pick<Asset, "file">) => path.join(assetsDir, a.file);

/** `local-model`: generated on this PC by an open model (ACE-Step, MiniMax; the GPU service); `stems`: a stem a separator (Demucs) cut from a parent asset. */
export type AssetSource = "lyria" | "realtime" | "upload" | "pack" | "render" | "recording" | "slice" | "process" | "sfx" | "voice" | "image" | "local-model" | "stems";
const SOURCE_STATUS = {
  lyria: "model-generated", realtime: "model-generated", voice: "model-generated", image: "model-generated", "local-model": "model-generated",
  upload: "user-supplied", recording: "user-supplied", pack: "third-party", sfx: "third-party",
  render: "derived", slice: "derived", process: "derived", stems: "derived",
} as const satisfies Record<AssetSource, string>;

export type NewAsset = {
  /** The ingest operation, independent of the stored media kind or model label. */
  source: AssetSource;
  model: string;
  kind: Asset["kind"];
  title: string;
  prompt: string;
  /** The file's bytes (audio, or an image for kind "image"). */
  audio: Buffer;
  ext: "mp3" | "wav" | "flac" | "png" | "jpg" | "webp";
  mime: string;
  project?: string | null;
  preset?: string | null;
  cue?: string | null;
  brief?: string | null;
  lyrics?: string | null;
  structure?: unknown;
  tags?: string[];
  parentId?: string | null;
  /** A mix can derive from several library assets. */
  parentIds?: string[];
  licence?: string;
  cost?: number;
  meta?: Record<string, unknown>;
};

function ingestSource(n: { source?: AssetSource; kind: Asset["kind"] }): AssetSource | "unknown" {
  // The voice/image pipelines are JavaScript callers predating source. Their kinds are
  // dedicated to generated media. Other legacy callers get explicit unknown provenance.
  return n.source ?? (n.kind === "voice" ? "voice" : n.kind === "image" ? "image" : "unknown");
}

/** Store audio + metadata, then probe it (duration, rate, loudness). */
export async function addAsset(n: NewAsset): Promise<Asset> {
  const source = ingestSource(n);
  const derived = ["render", "slice", "process"].includes(source);
  const sourceStatus = source === "unknown" ? "unknown" : SOURCE_STATUS[source];
  const parentIds = n.parentIds ?? (n.parentId ? [n.parentId] : []);
  const parentLicences = parentIds.map((id) => {
    const parent = getAsset(id);
    return { id, licence: parent?.meta.licence ?? parent?.meta.license ?? "unknown" };
  });
  const inheritedLicence = parentLicences.length === 0 ? undefined : new Set(parentLicences.map((p) => p.licence)).size === 1 ? parentLicences[0]!.licence : "per source";
  const licence = n.licence ?? n.meta?.licence ?? n.meta?.license ?? inheritedLicence;
  const meta: Record<string, unknown> = { ...n.meta, contentHash: crypto.createHash("sha256").update(n.audio).digest("hex"), ...(licence === undefined ? {} : { licence }), ...(n.parentIds === undefined ? {} : { parentAssets: n.parentIds }) };
  const id = `${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(4).toString("hex")}`;
  const dir = path.join(assetsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(id, `original.${n.ext}`);
  fs.writeFileSync(path.join(assetsDir, file), n.audio);
  const isAudio = n.mime.startsWith("audio/");
  const p = isAudio ? await probe(path.join(assetsDir, file)) : { duration: 0, sampleRate: 0, channels: 0 };
  const lufs = isAudio ? await loudness(path.join(assetsDir, file)).catch(() => null) : null;
  database()
    .prepare(`INSERT INTO assets (id, created, model, kind, project, preset, cue, title, brief, prompt, lyrics, structure, file, mime,
      duration, sample_rate, channels, loudness, tags, parent_id, cost, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      id, new Date().toISOString(), n.model, n.kind, n.project ?? null, n.preset ?? null, n.cue ?? null, n.title, n.brief ?? null, n.prompt,
      n.lyrics ?? null, n.structure === undefined ? null : JSON.stringify(n.structure), file, n.mime, p.duration, p.sampleRate, p.channels, lufs,
      JSON.stringify(n.tags ?? []), n.parentId ?? null, n.cost ?? 0, JSON.stringify(meta),
    );
  // Provenance travels with the file.
  const provenance: Record<string, unknown> = {
    ...meta, id, model: n.model, prompt: n.prompt, brief: n.brief, created: new Date().toISOString(), source, source_status: sourceStatus,
    parent_id: n.parentId ?? (derived && typeof meta.parentAsset === "string" ? meta.parentAsset : null),
    ...(n.parentIds === undefined ? {} : { parent_ids: n.parentIds, parent_licences: parentLicences }),
  };
  // Caller metadata cannot claim a watermark or overwrite the ingest operation.
  delete provenance.watermark;
  if (source === "lyria" || source === "realtime") provenance.watermark = "SynthID (Google)";
  if (typeof n.meta?.source === "string") provenance.source_url = n.meta.source;
  fs.writeFileSync(path.join(dir, "provenance.json"), JSON.stringify(provenance, null, 2));
  if (isAudio) {
    // Lazy loading keeps core's non-audio callers independent of analysis. Failures must
    // never turn a saved, paid generation into an API retry; --all retries the local job.
    try {
      const { fingerprintAsset } = await import("../../analysis/src/fingerprint/index.ts");
      await fingerprintAsset(id);
    } catch (e) {
      updateAsset(id, { meta: { fingerprint: { schema: "fingerprint.index/v1", status: "failed", error: String(e) } } });
    }
  }
  return getAsset(id)!;
}

export function getAsset(id: string): Asset | null {
  const r = database().prepare("SELECT * FROM assets WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

export type Query = { project?: string; cue?: string; kind?: string; model?: string; favorite?: boolean; text?: string; limit?: number; offset?: number };

export function listAssets(q: Query = {}): Asset[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (q.project) (where.push("project = ?"), args.push(q.project));
  if (q.cue) (where.push("cue = ?"), args.push(q.cue));
  if (q.kind) (where.push("kind = ?"), args.push(q.kind));
  if (q.model) (where.push("model = ?"), args.push(q.model));
  if (q.favorite) where.push("favorite = 1");
  if (q.text) {
    where.push("(title LIKE ? OR prompt LIKE ? OR brief LIKE ? OR tags LIKE ?)");
    const t = `%${q.text}%`;
    args.push(t, t, t, t);
  }
  const sql = `SELECT * FROM assets ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created DESC LIMIT ? OFFSET ?`;
  return (database().prepare(sql).all(...args, q.limit ?? 100, q.offset ?? 0) as Row[]).map(fromRow);
}

export function updateAsset(id: string, patch: Partial<Pick<Asset, "title" | "tags" | "rating" | "favorite" | "project" | "cue" | "bpm" | "key">> & { meta?: Record<string, unknown> }) {
  const a = getAsset(id);
  if (!a) throw new Error(`No asset ${id}`);
  const next = { ...a, ...patch, meta: { ...a.meta, ...(patch.meta ?? {}) } };
  database()
    .prepare("UPDATE assets SET title = ?, tags = ?, rating = ?, favorite = ?, project = ?, cue = ?, bpm = ?, musical_key = ?, meta = ? WHERE id = ?")
    .run(next.title, JSON.stringify(next.tags), next.rating, next.favorite ? 1 : 0, next.project, next.cue, next.bpm, next.key, JSON.stringify(next.meta), id);
  return getAsset(id)!;
}

export type AssetReference = { kind: "song" | "version" | "sound" | "kit" | "edit" | "parents" | "asset"; id: string; label: string };

export class AssetInUseError extends Error {
  constructor(public readonly refs: AssetReference[]) {
    super("in_use");
    this.name = "AssetInUseError";
  }
}

/** Exact JSON values, never substring matches (an id may appear in an ordinary prompt). */
function containsValue(value: unknown, ids: Set<string>): boolean {
  if (typeof value === "string") return ids.has(value);
  if (Array.isArray(value)) return value.some((v) => containsValue(v, ids));
  return value !== null && typeof value === "object" && Object.values(value).some((v) => containsValue(v, ids));
}

/** Missing stores are normal. Unreadable or corrupt stores fail closed instead of permitting deletion. */
function jsonFiles(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
    if (["refs", ".git", "node_modules"].includes(e.name)) return [];
    const file = path.join(dir, e.name);
    return e.isDirectory() ? jsonFiles(file) : e.isFile() && e.name.endsWith(".json") ? [file] : [];
  });
}

const readDocument = (file: string): Record<string, unknown> => JSON.parse(fs.readFileSync(file, "utf8"));
const documentLabel = (doc: Record<string, unknown>, fallback: string) => typeof doc.title === "string" ? doc.title : typeof doc.name === "string" ? doc.name : fallback;

/** Every durable user, including recovery copies and undo/redo history. All entry points use this check. */
export function assetReferences(id: string): AssetReference[] {
  const refs: AssetReference[] = [];
  const ids = new Set([id]);
  const songs = path.join(dataDir, "songs");
  for (const file of jsonFiles(songs)) {
    const doc = readDocument(file);
    const song = (doc.song ?? doc) as Song;
    // Reuse the engine's sampler lookup; keep parent references and older formats protected too.
    if (!sampleAssets({ ...song, patterns: song.patterns ?? [], channels: song.channels ?? [] }).includes(id) && !containsValue(song, ids)) continue;
    const rel = path.relative(songs, file);
    const version = rel.includes(`${path.sep}`) || file.endsWith(".last-good.json");
    const songId = typeof song.id === "string" ? song.id : path.basename(file, ".json");
    refs.push({ kind: version ? "version" : "song", id: version ? `${songId}/${path.basename(file, ".json")}` : songId, label: version ? `${documentLabel(song, songId)} · ${doc.label ?? path.basename(file, ".json")}` : documentLabel(song, songId) });
  }
  for (const [folder, kind] of [["sounds", "sound"], ["kits", "kit"], ["edits", "edit"]] as const) {
    for (const file of jsonFiles(path.join(dataDir, folder))) {
      const doc = readDocument(file);
      if (!containsValue(doc, ids)) continue;
      const current = (doc.current ?? doc) as Record<string, unknown>;
      const fallback = kind === "kit" ? path.basename(path.dirname(file)) : path.basename(file, ".json");
      const refId = typeof current.id === "string" ? current.id : fallback;
      refs.push({ kind, id: refId, label: documentLabel(current, refId) });
    }
  }
  for (const file of jsonFiles(process.env.STUDIO_SOUNDS_DIR ?? path.join(repoRoot, "apps/web/public/sounds"))) {
    if (path.basename(file) === "index.json") continue;
    const sound = readDocument(file);
    if (containsValue(sound, ids)) {
      const refId = typeof sound.id === "string" ? sound.id : path.basename(file, ".json");
      refs.push({ kind: "sound", id: refId, label: documentLabel(sound, refId) });
    }
  }
  for (const row of database().prepare("SELECT id, title, parent_id, meta FROM assets WHERE id != ?").all(id) as Row[]) {
    // Render edit lists can have several parents; they are retained in metadata as well as parent_id.
    if (row.parent_id === id || containsValue(safeJson(row.meta as string), ids)) refs.push({ kind: "asset", id: row.id as string, label: row.title as string });
  }
  const root = parentsDir();
  if (fs.existsSync(root)) {
    const a = getAsset(id);
    // Image candidates record their relative output path on the studio asset, while
    // the story's sidecar predates studio ids. Preserve the take if that file exists.
    if (typeof a?.meta.projectFile === "string") {
      const file = path.resolve(root, a.meta.projectFile);
      const rel = path.relative(root, file);
      if (!rel.startsWith("..") && !path.isAbsolute(rel) && fs.existsSync(file)) refs.push({ kind: "parents", id: rel.split(path.sep).join("/"), label: a.title });
    }
    // Narration stores take filenames, not studio ids. The library records the matching projectTake.
    const takeIds = new Set([id, ...[a?.meta.projectTake, a?.meta.projectFile].filter((v): v is string => typeof v === "string")]);
    const files = [...jsonFiles(path.join(root, "story")), ...jsonFiles(path.join(root, "mp3")), ...fs.readdirSync(root).filter((f) => /^takes.*\.json$/.test(f)).map((f) => path.join(root, f))];
    for (const file of files) {
      const doc = readDocument(file);
      if (!containsValue(doc, takeIds)) continue;
      const rel = path.relative(root, file).split(path.sep).join("/");
      refs.push({ kind: "parents", id: rel, label: documentLabel(doc, rel) });
    }
  }
  return refs;
}

export function deleteAsset(id: string) {
  const a = getAsset(id);
  if (!a) return;
  const refs = assetReferences(id);
  if (refs.length) throw new AssetInUseError(refs);
  database().prepare("DELETE FROM assets WHERE id = ?").run(id);
  fs.rmSync(path.join(assetsDir, id), { recursive: true, force: true });
}

export function setEmbedding(id: string, vec: number[]) {
  database().prepare("UPDATE assets SET embedding = ? WHERE id = ?").run(Buffer.from(new Float32Array(vec).buffer), id);
}

/** All stored embeddings, for cosine search. */
export function embeddings(): { id: string; vec: Float32Array }[] {
  return (database().prepare("SELECT id, embedding FROM assets WHERE embedding IS NOT NULL").all() as { id: string; embedding: Uint8Array }[]).map((r) => ({
    id: r.id,
    vec: new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4),
  }));
}

export function projects(): { project: string; count: number; cues: number }[] {
  return database().prepare("SELECT project, COUNT(*) AS count, COUNT(DISTINCT cue) AS cues FROM assets WHERE project IS NOT NULL GROUP BY project ORDER BY project").all() as never;
}
