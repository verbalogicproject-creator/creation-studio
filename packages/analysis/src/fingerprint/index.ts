import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assetPath, database, getAsset, updateAsset } from "@creation-studio/core";
import { chromaprint, chromaSimilarity, informativeChroma, type ChromaFingerprint } from "./chroma.ts";
import { LANDMARK_FRAME_SECONDS, LANDMARK_VERSION, landmarkFingerprint, landmarkHash, landmarkProvenance, type LandmarkFingerprint } from "./landmarks.ts";
import type { FingerprintProvenance } from "./process.ts";

export * from "./chroma.ts";
export * from "./landmarks.ts";
export const FINGERPRINT_VERSION = `fingerprint/v1:chroma2:${LANDMARK_VERSION}`;
export const EXACT_THRESHOLD = 0.92;
export const EXCERPT_THRESHOLD = 0.12;

type AudioRow = { id: number; content_hash: string; version: string; chroma: Uint8Array; chroma_hash: string; duration: number; landmark_count: number; provenance: string; processing_seconds: number };
type Source = { source_id: string; kind: "asset" | "reference"; file: string; title: string; licence: string };
export type IdentifyMatch = { id: string; kind: "asset" | "reference"; title: string; file: string; licence: string; method: "chromaprint" | "landmarks"; offsetSeconds: number; confidence: number; bitErrorRate?: number; alignedHits?: number; queryHashes?: number };
export type IdentifyReport = {
  schema: "listen.identify/v1";
  source: { kind: "file" | "asset"; ref: string };
  matches: IdentifyMatch[];
  /** A local fingerprint warning, not a judgement of plagiarism or melody similarity. */
  copyCheck: { flagged: boolean; exactThreshold: number; excerptThreshold: number };
  index: { recordings: number; sources: number };
  provenance: FingerprintProvenance[];
};

export async function audioContentHash(file: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) hash.update(b);
  return hash.digest("hex");
}

const rawOf = (b: Uint8Array) => {
  const bytes = Buffer.from(b);
  return Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readUInt32LE(i * 4));
};
const cached = (hash: string) => database().prepare("SELECT * FROM fingerprint_audio WHERE content_hash = ? AND version = ?").get(hash, FINGERPRINT_VERSION) as AudioRow | undefined;
const inflight = new Map<string, Promise<AudioRow>>();

async function storeContent(file: string, hash: string): Promise<AudioRow> {
  const exists = cached(hash);
  if (exists) return exists;
  const pending = inflight.get(hash);
  if (pending) return pending;
  const job = (async () => {
    const start = performance.now();
    const [chroma, marks] = await Promise.all([chromaprint(file), landmarkFingerprint(file)]);
    const db = database(), seconds = (performance.now() - start) / 1000;
    const bytes = Buffer.alloc(chroma.raw.length * 4);
    chroma.raw.forEach((v, i) => bytes.writeUInt32LE(v, i * 4));
    // Only complete content is durable. A killed/failed backfill simply retries this hash.
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO fingerprint_audio(content_hash,version,chroma,chroma_hash,duration,landmark_count,provenance,processing_seconds)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(content_hash) DO UPDATE SET version=excluded.version,chroma=excluded.chroma,
        chroma_hash=excluded.chroma_hash,duration=excluded.duration,landmark_count=excluded.landmark_count,
        provenance=excluded.provenance,processing_seconds=excluded.processing_seconds`)
        .run(hash, FINGERPRINT_VERSION, bytes, chroma.hash, marks.durationSeconds, marks.hashes.length, JSON.stringify([...chroma.provenance, landmarkProvenance]), seconds);
      const row = cached(hash)!;
      db.prepare("DELETE FROM fingerprint_landmarks WHERE fingerprint_id = ?").run(row.id);
      const insert = db.prepare("INSERT OR IGNORE INTO fingerprint_landmarks(hash,fingerprint_id,frame) VALUES(?,?,?)");
      for (const h of marks.hashes) insert.run(h.hash, row.id, h.frame);
      db.exec("COMMIT");
      return row;
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  })();
  inflight.set(hash, job);
  try { return await job; } finally { inflight.delete(hash); }
}

function attach(source: Source, row: AudioRow) {
  database().prepare(`INSERT INTO fingerprint_sources(source_id,fingerprint_id,kind,file,title,licence) VALUES(?,?,?,?,?,?)
    ON CONFLICT(source_id) DO UPDATE SET fingerprint_id=excluded.fingerprint_id,kind=excluded.kind,file=excluded.file,title=excluded.title,licence=excluded.licence`)
    .run(source.source_id, row.id, source.kind, source.file, source.title, source.licence);
}

export type IndexResult = { id: string; status: "indexed" | "skipped"; contentHash: string; durationSeconds: number; landmarkCount: number; processingSeconds: number; provenance: FingerprintProvenance[] };
const resultOf = (id: string, row: AudioRow, status: IndexResult["status"]): IndexResult => ({ id, status, contentHash: row.content_hash, durationSeconds: row.duration, landmarkCount: row.landmark_count, processingSeconds: row.processing_seconds, provenance: JSON.parse(row.provenance) });

/** Called by the core ingest hook, and by resumable backfill. Never generates or judges. */
export async function fingerprintAsset(id: string): Promise<IndexResult> {
  const asset = getAsset(id);
  if (!asset) throw new Error(`No asset ${id}`);
  if (!asset.mime.startsWith("audio/")) throw new Error(`Asset ${id} is not audio`);
  const file = assetPath(asset), hash = await audioContentHash(file);
  const previous = database().prepare("SELECT fingerprint_id FROM fingerprint_sources WHERE source_id = ?").get(id) as { fingerprint_id: number } | undefined;
  const ready = cached(hash), skipped = ready && previous?.fingerprint_id === ready.id;
  const row = ready ?? await storeContent(file, hash);
  attach({ source_id: id, kind: "asset", file, title: asset.title, licence: String(asset.meta.licence ?? asset.meta.license ?? "unknown") }, row);
  // Copy checks also run on a newly attached alias of already-indexed bytes.
  const generated = asset.model.startsWith("lyria") || asset.kind === "clip" || asset.kind === "pro" || asset.kind === "realtime";
  const identify = generated && !skipped ? identifyStored(row, { kind: "asset", ref: id }, { exclude: id }) : undefined;
  // Cached flags contain no asset ids: a detected similarity is not a media dependency.
  // listen() queries the current index for the full, independently versioned report.
  const oldCheck = (asset.meta.fingerprint as { copyCheck?: unknown } | undefined)?.copyCheck;
  const copyCheck = identify ? { ...identify.copyCheck, matchedSources: identify.matches.length } : oldCheck;
  updateAsset(id, { meta: { contentHash: hash, fingerprint: { schema: "fingerprint.index/v1", version: FINGERPRINT_VERSION, status: "indexed", contentHash: hash, landmarkCount: row.landmark_count, provenance: JSON.parse(row.provenance), ...(copyCheck ? { copyCheck } : {}) } } });
  return resultOf(id, row, skipped ? "skipped" : "indexed");
}

/** References stay in place. The path identifies the reference, the content hash its index. */
export async function fingerprintReference(file: string, licence = "unknown"): Promise<IndexResult> {
  const absolute = path.resolve(file), hash = await audioContentHash(absolute);
  const id = `reference:${absolute}`;
  const ready = cached(hash), previous = database().prepare("SELECT fingerprint_id FROM fingerprint_sources WHERE source_id = ?").get(id) as { fingerprint_id: number } | undefined;
  const row = ready ?? await storeContent(absolute, hash);
  attach({ source_id: id, kind: "reference", file: absolute, title: path.basename(absolute), licence }, row);
  return resultOf(id, row, ready && previous?.fingerprint_id === row.id ? "skipped" : "indexed");
}

export type BackfillProgress = { id: string; completed: number; total: number; status: "indexed" | "skipped" | "failed"; error?: string };
export async function fingerprintAll(onProgress: (p: BackfillProgress) => void = () => {}, opts: { signal?: AbortSignal } = {}) {
  // Snapshot ids, not a capped listAssets page: retries and concurrent imports cannot skip older rows.
  const assets = database().prepare("SELECT id FROM assets WHERE mime LIKE 'audio/%' ORDER BY created,id").all() as { id: string }[];
  const summary = { schema: "fingerprint.backfill/v1" as const, total: assets.length, indexed: 0, skipped: 0, failed: 0, interrupted: false,
    provenance: [{ block: "backfill progress", tool: "own content-hash index coordinator, SQLite transactions", version: FINGERPRINT_VERSION, licence: "project code; SQLite: public domain (Node built-in)" }],
  };
  for (const [i, a] of assets.entries()) {
    if (opts.signal?.aborted) { summary.interrupted = true; break; }
    let progress: BackfillProgress;
    try {
      const res = await fingerprintAsset(a.id);
      summary[res.status]++;
      progress = { id: a.id, completed: i + 1, total: assets.length, status: res.status };
    } catch (e) {
      const error = String(e);
      summary.failed++;
      updateAsset(a.id, { meta: { fingerprint: { schema: "fingerprint.index/v1", version: FINGERPRINT_VERSION, status: "failed", error } } });
      progress = { id: a.id, completed: i + 1, total: assets.length, status: "failed", error };
    }
    onProgress(progress);
  }
  return summary;
}

function sourcesFor(id: number, exclude?: string): Source[] {
  // Deleted assets don't match; multiple assets of the same content remain visible.
  return (database().prepare(`SELECT s.* FROM fingerprint_sources s LEFT JOIN assets a ON a.id=s.source_id
    WHERE s.fingerprint_id=? AND (s.kind='reference' OR a.id IS NOT NULL) ORDER BY s.source_id`).all(id) as Source[])
    .filter((s) => s.source_id !== exclude && (s.kind !== "reference" || fs.existsSync(s.file)));
}
const matchSource = (s: Source) => ({ id: s.source_id, kind: s.kind, title: s.title, file: s.file, licence: s.licence });

/** Unique query landmarks vote for a source-query frame offset, never a Cartesian hit count.
 * One-frame dt/frequency tolerance handles frame boundaries, mild EQ and codec jitter. */
function excerptMatches(query: LandmarkFingerprint, exclude?: string): IdentifyMatch[] {
  if (query.durationSeconds < 3 || query.hashes.length < 20) return [];
  const db = database();
  const lookup = db.prepare(`SELECT l.fingerprint_id,l.frame FROM fingerprint_landmarks l
    JOIN fingerprint_audio a ON a.id=l.fingerprint_id WHERE l.hash=? AND a.version=? LIMIT 2001`);
  const votes = new Map<number, Map<number, Set<number>>>();
  const lookupCache = new Map<number, { fingerprint_id: number; frame: number }[]>();
  for (let q = 0; q < query.hashes.length; q++) {
    const h = query.hashes[q]!, dt = h.hash % 128, f2 = Math.floor(h.hash / 128) % 512, f1 = Math.floor(h.hash / (128 * 512));
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
      const hash = landmarkHash(f1 + a, f2 + b, dt + d);
      let rows = lookupCache.get(hash);
      if (!rows) { rows = lookup.all(hash, FINGERPRINT_VERSION) as { fingerprint_id: number; frame: number }[]; lookupCache.set(hash, rows); }
      if (rows.length > 2000) continue; // stop-list of common hashes; no arbitrary subset of recordings
      for (const row of rows) {
        let offsets = votes.get(row.fingerprint_id);
        if (!offsets) votes.set(row.fingerprint_id, offsets = new Map());
        const offset = row.frame - h.frame;
        let hits = offsets.get(offset);
        if (!hits) offsets.set(offset, hits = new Set());
        hits.add(q);
      }
    }
  }
  const matches: IdentifyMatch[] = [];
  for (const [id, offsets] of votes) {
    let bestOffset = 0, best = new Set<number>();
    for (const [offset, hits] of offsets) {
      const combined = new Set(hits);
      for (const d of [-1, 1]) for (const q of offsets.get(offset + d) ?? []) combined.add(q);
      if (combined.size > best.size) { best = combined; bestOffset = offset; }
    }
    const confidence = best.size / query.hashes.length;
    const evidence = [...best].map((q) => query.hashes[q]!);
    const unique = new Set(evidence.map((h) => h.hash));
    let first = Infinity, last = -Infinity;
    for (const h of evidence) { first = Math.min(first, h.frame); last = Math.max(last, h.frame); }
    if (best.size < 20 || confidence < EXCERPT_THRESHOLD || unique.size < 8 || (last - first) * LANDMARK_FRAME_SECONDS < 2) continue;
    matches.push(...sourcesFor(id, exclude).map((s) => ({ ...matchSource(s), method: "landmarks" as const, offsetSeconds: bestOffset * LANDMARK_FRAME_SECONDS, confidence, alignedHits: best.size, queryHashes: query.hashes.length })));
  }
  return matches.sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
}

/** Live identify: the browser sends only landmark hashes with times (no audio). Same voting as excerpt files. */
export type LiveMatch = { takeId: string; offsetSeconds: number; confidence: number };
export function identifyLiveLandmarks(landmarks: { hash: number; timeSeconds: number }[]): { matches: LiveMatch[] } {
  if (!landmarks.length) return { matches: [] };
  const hashes = landmarks.map((l) => ({ hash: l.hash, frame: Math.round(l.timeSeconds / LANDMARK_FRAME_SECONDS) }));
  const durationSeconds = Math.max(...hashes.map((h) => h.frame)) * LANDMARK_FRAME_SECONDS;
  const found = excerptMatches({ schema: "fingerprint.landmarks/v1", version: LANDMARK_VERSION, durationSeconds, hashes, provenance: [landmarkProvenance] });
  const seen = new Set<string>(), matches: LiveMatch[] = [];
  // A take is a library asset; reference files are copy-check material, not takes.
  for (const m of found) if (m.kind === "asset" && !seen.has(m.id)) { seen.add(m.id); matches.push({ takeId: m.id, offsetSeconds: Math.max(0, m.offsetSeconds), confidence: m.confidence }); }
  return { matches };
}

type IdentifyOptions = { excerpt?: boolean; exclude?: string };
function identifyComputed(chroma: ChromaFingerprint, marks: LandmarkFingerprint | undefined, duration: number, source: IdentifyReport["source"], opts: IdentifyOptions): IdentifyReport {
  const db = database(), matches: IdentifyMatch[] = [];
  if (informativeChroma(chroma.raw)) {
    const rows = db.prepare("SELECT * FROM fingerprint_audio WHERE version=? AND ABS(duration-?)<=?").all(FINGERPRINT_VERSION, duration, Math.max(1, duration * 0.02)) as AudioRow[];
    for (const row of rows) {
      const raw = rawOf(row.chroma);
      if (!informativeChroma(raw)) continue;
      const score = chromaSimilarity(chroma.raw, raw, 24);
      if (score.similarity < EXACT_THRESHOLD) continue;
      matches.push(...sourcesFor(row.id, opts.exclude).map((s) => ({ ...matchSource(s), method: "chromaprint" as const, offsetSeconds: score.offsetSeconds, confidence: score.similarity, bitErrorRate: score.bitErrorRate })));
    }
  }
  if (opts.excerpt && marks) {
    const exact = new Set(matches.map((m) => m.id));
    matches.push(...excerptMatches(marks, opts.exclude).filter((m) => !exact.has(m.id)));
  }
  matches.sort((a, b) => (a.method === b.method ? b.confidence - a.confidence : a.method === "chromaprint" ? -1 : 1) || a.id.localeCompare(b.id));
  return {
    schema: "listen.identify/v1", source, matches,
    copyCheck: { flagged: matches.length > 0, exactThreshold: EXACT_THRESHOLD, excerptThreshold: EXCERPT_THRESHOLD },
    index: { recordings: (db.prepare("SELECT COUNT(*) AS n FROM fingerprint_audio WHERE version=?").get(FINGERPRINT_VERSION) as { n: number }).n, sources: (db.prepare("SELECT COUNT(*) AS n FROM fingerprint_sources").get() as { n: number }).n },
    provenance: [...chroma.provenance, ...(marks ? [landmarkProvenance] : [])],
  };
}

function identifyStored(row: AudioRow, source: IdentifyReport["source"], opts: IdentifyOptions = {}): IdentifyReport {
  const marks: LandmarkFingerprint = { schema: "fingerprint.landmarks/v1", version: LANDMARK_VERSION, durationSeconds: row.duration,
    hashes: database().prepare("SELECT hash,frame FROM fingerprint_landmarks WHERE fingerprint_id=? ORDER BY frame,hash").all(row.id) as LandmarkFingerprint["hashes"], provenance: [landmarkProvenance] };
  return identifyComputed({ schema: "fingerprint.chroma/v1", raw: rawOf(row.chroma), hash: row.chroma_hash, provenance: JSON.parse(row.provenance) }, marks, row.duration, source, { ...opts, excerpt: true });
}

/** An asset id excludes itself by default; a file query may find every indexed alias. */
export async function identifyAudio(ref: string, opts: IdentifyOptions = {}): Promise<IdentifyReport> {
  const asset = getAsset(ref), file = asset ? assetPath(asset) : ref;
  if (!fs.existsSync(file)) throw new Error(`No audio file or asset ${ref}`);
  if (asset && !asset.mime.startsWith("audio/")) throw new Error(`Asset ${ref} is not audio`);
  const source: IdentifyReport["source"] = { kind: asset ? "asset" : "file", ref };
  const options = { ...opts, exclude: opts.exclude ?? asset?.id };
  const hash = await audioContentHash(file), ready = cached(hash);
  if (ready) {
    if (opts.excerpt) return identifyStored(ready, source, options);
    return identifyComputed({ schema: "fingerprint.chroma/v1", raw: rawOf(ready.chroma), hash: ready.chroma_hash, provenance: JSON.parse(ready.provenance) }, undefined, ready.duration, source, options);
  }
  // Arbitrary query files never enter the durable index/library.
  const [chroma, marks] = await Promise.all([chromaprint(file), landmarkFingerprint(file)]);
  return identifyComputed(chroma, opts.excerpt ? marks : undefined, marks.durationSeconds, source, options);
}
