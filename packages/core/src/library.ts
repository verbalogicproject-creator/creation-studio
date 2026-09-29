// The asset library: every take ever generated or recorded, with its prompt, analysis and
// provenance. Files live in <data>/assets/<id>/, metadata in SQLite.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assetsDir } from "./config.ts";
import { database } from "./db.ts";
import { loudness, probe } from "./ffmpeg.ts";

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

export type NewAsset = {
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
  cost?: number;
  meta?: Record<string, unknown>;
};

/** Store audio + metadata, then probe it (duration, rate, loudness). */
export async function addAsset(n: NewAsset): Promise<Asset> {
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
      JSON.stringify(n.tags ?? []), n.parentId ?? null, n.cost ?? 0, JSON.stringify(n.meta ?? {}),
    );
  // Provenance travels with the file.
  fs.writeFileSync(path.join(dir, "provenance.json"), JSON.stringify({ id, model: n.model, prompt: n.prompt, brief: n.brief, created: new Date().toISOString(), source_status: "model-generated", watermark: "SynthID (Google)", ...n.meta }, null, 2));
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

export function deleteAsset(id: string) {
  const a = getAsset(id);
  if (!a) return;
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
