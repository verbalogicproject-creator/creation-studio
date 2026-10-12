// Songs on disk: <data>/songs/<id>.json is the primary copy. Every write goes to a temp file
// and is renamed over the old one (atomic on the same file system), after the previous copy is
// kept as <id>.last-good.json. Versions are snapshots in <id>.versions/. Edits arrive as
// command envelopes (commands.ts), one at a time per song.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@creation-studio/core";
import { Envelope, applyEnvelope, type ApplyResult, type EnvelopeInput } from "../commands.ts";
import { migrateSong } from "../migrate.ts";
import { psyPattern } from "../core/patterns/psy.ts";
import { Song } from "../schema/song.ts";

const dir = () => path.join(dataDir, "songs");
const safe = (id: string) => path.basename(id).replace(/[^A-Za-z0-9._:-]/g, "");
const file = (id: string) => path.join(dir(), `${safe(id)}.json`);
const versionsDir = (id: string) => path.join(dir(), `${safe(id)}.versions`);

export const VERSION_EVERY_MS = 10 * 60_000;
export const MAX_VERSIONS = 30;

/** Write JSON so that a crash leaves either the old or the new file, never half of one. */
export function writeAtomic(target: string, value: unknown) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, JSON.stringify(value, null, 1));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.existsSync(target)) fs.copyFileSync(target, target.replace(/\.json$/, ".last-good.json"));
  fs.renameSync(tmp, target);
}

export function listSongs(): { id: string; title: string; updated: string; revision: number }[] {
  if (!fs.existsSync(dir())) return [];
  return fs.readdirSync(dir()).filter((f) => f.endsWith(".json") && !f.endsWith(".last-good.json") && !f.endsWith(".applied.json") && !f.endsWith(".project.json")).flatMap((f) => {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir(), f), "utf8"));
      return [{ id: s.id, title: s.title, updated: s.updated, revision: s.revision ?? 0 }];
    } catch {
      return [];
    }
  }).sort((a, b) => b.updated.localeCompare(a.updated));
}

/** Read a song, migrating it to the current format in memory. A failed migration leaves the file untouched. */
export function getSong(id: string): Song {
  if (!fs.existsSync(file(id))) throw new Error(`No song ${id}.`);
  return migrateSong(JSON.parse(fs.readFileSync(file(id), "utf8"))).song;
}

/** A new song: empty, or the psy template (kick + rolling bass, one bar looped over four). */
export function createSong(title: string, opts: { bpm?: number; template?: "empty" | "psy" } = {}): Song {
  const now = new Date().toISOString();
  const id = `song-${crypto.randomBytes(4).toString("hex")}`;
  const base = { schemaVersion: 1, id, title, created: now, updated: now, tempo: [{ beat: 0, bpm: opts.bpm ?? 145 }] };
  let song: Song;
  if (opts.template === "psy") {
    const p = psyPattern({ idPrefix: "roll", bars: 1 });
    song = Song.parse({
      ...base,
      channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "bass", name: "Psy Bass", kind: "instrument", duckFrom: { channel: "kick", depthDb: 3 } }],
      patterns: [{ id: "roll", kind: "midi", name: "Rolling bass", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
      lanes: [{ id: "lane-1", name: "Groove", blocks: [{ id: "block-1", pattern: "roll", start: 0, length: 16 }] }],
      sections: [{ id: "sec-1", name: "Groove", role: "drop", start: 0, length: 16 }],
      loop: { enabled: true, start: 0, end: 16 },
    });
  } else song = Song.parse(base);
  writeAtomic(file(id), song);
  saveVersion(song, "created");
  return song;
}

// Receipts contain only the replay answer, never a song per key, and live only in the sidecar `<id>.applied.json`
// (DK2 finding 4). Order: the sidecar is written first, then the song. A receipt whose revision is ahead of the song's
// belongs to a write that never landed (a crash between the two renames) and is ignored, so a retry applies once.
// Song files from before DK3 may still carry `_applied`: it is read when there is no sidecar, and dropped on the next write.
type Receipt = Omit<ApplyResult, "song">;
const recent = new Map<string, Map<string, Receipt>>();
const recentStamp = new Map<string, string>();
const queues = new Map<string, Promise<unknown>>();
const appliedFile = (id: string) => path.join(dir(), `${safe(id)}.applied.json`);

function receipts(id: string): Map<string, Receipt> {
  const stat = fs.statSync(file(id)), stamp = `${stat.mtimeMs}:${stat.size}`;
  let seen = recent.get(id);
  if (!seen || recentStamp.get(id) !== stamp) {
    const raw = JSON.parse(fs.readFileSync(file(id), "utf8")) as { revision?: number; _applied?: [string, Receipt][] };
    const rows: [string, Receipt][] = fs.existsSync(appliedFile(id)) ? JSON.parse(fs.readFileSync(appliedFile(id), "utf8")) : (raw._applied ?? []);
    seen = new Map(rows.filter(([, r]) => r.revision <= (raw.revision ?? 0)));
    recent.set(id, seen);
    recentStamp.set(id, stamp);
  }
  return seen;
}

export function appliedKeys(id: string, keys: readonly string[]): string[] {
  getSong(id);
  const seen = receipts(id);
  return keys.filter((key) => seen.has(key));
}

/** One write at a time per song, including replay receipts. */
export function applyToSong(id: string, envelope: EnvelopeInput): Promise<ApplyResult> {
  const run = async () => {
    const input = Envelope.parse(envelope);
    const song = getSong(id), seen = receipts(id);
    const cached = seen.get(input.idempotencyKey);
    if (cached) return { ...cached, song, replayed: true };
    const result = applyEnvelope(song, input);
    const { song: _song, ...receipt } = result;
    const nextSeen = new Map(seen).set(input.idempotencyKey, receipt);
    if (nextSeen.size > 200) nextSeen.delete(nextSeen.keys().next().value!);
    writeAtomic(appliedFile(id), [...nextSeen]);
    writeAtomic(file(id), result.song);
    recent.set(id, nextSeen);
    const last = listVersions(id)[0];
    if (!last || Date.now() - Date.parse(last.at) > VERSION_EVERY_MS) saveVersion(result.song, envelope.label ?? "autosave");
    return result;
  };
  const next = (queues.get(id) ?? Promise.resolve()).then(run, run);
  queues.set(id, next.catch(() => {}));
  return next;
}

/** Persist a newly imported or branched song. */
export function storeNewSong(song: Song): Song {
  if (fs.existsSync(file(song.id))) throw new Error("That song id already exists. Open the project again.");
  writeAtomic(file(song.id), song);
  saveVersion(song, "created");
  return song;
}

function versionSong(id: string, revision: number): Song | undefined {
  const target = path.join(versionsDir(id), `${String(revision).padStart(8, "0")}.json`);
  return fs.existsSync(target) ? migrateSong(JSON.parse(fs.readFileSync(target, "utf8")).song).song : undefined;
}

export function branchSong(id: string, revision: number, title?: string, requireVersion = false): Song {
  const current = getSong(id), old = versionSong(id, revision);
  if (!old && requireVersion) throw new Error(`Song ${id} has no version ${revision}.`);
  const now = new Date().toISOString();
  return storeNewSong(Song.parse({ ...(old ?? current), id: `song-${crypto.randomBytes(8).toString("hex")}`, title: title ?? (requireVersion ? `${old!.title} (copy)` : `${current.title} (recovered)`), revision: 0, created: now, updated: now }));
}

/** A revision that is not an envelope (a restore, an import into the same id). The receipts stay in their sidecar. */
export function writeSongRevision(song: Song, label: string): Song {
  const seen = receipts(song.id);
  if (!fs.existsSync(appliedFile(song.id)) && seen.size > 0) writeAtomic(appliedFile(song.id), [...seen]);
  writeAtomic(file(song.id), song);
  saveVersion(song, label);
  return song;
}

export type VersionInfo = { revision: number; at: string; label: string };

export function saveVersion(song: Song, label = "saved"): VersionInfo {
  const info = { revision: song.revision, at: new Date().toISOString(), label };
  writeAtomic(path.join(versionsDir(song.id), `${String(song.revision).padStart(8, "0")}.json`), { ...info, song });
  const all = fs.readdirSync(versionsDir(song.id)).filter((f) => /^\d{8}\.json$/.test(f)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - MAX_VERSIONS))) fs.rmSync(path.join(versionsDir(song.id), old));
  return info;
}

/** Newest first. */
export function listVersions(id: string): VersionInfo[] {
  if (!fs.existsSync(versionsDir(id))) return [];
  return fs.readdirSync(versionsDir(id)).filter((f) => /^\d{8}\.json$/.test(f)).sort().reverse().map((f) => {
    const { revision, at, label } = JSON.parse(fs.readFileSync(path.join(versionsDir(id), f), "utf8"));
    return { revision, at, label };
  });
}

/** Bring back an older version as a new revision (the history itself is never rewritten). */
export function restoreVersion(id: string, revision: number): Song {
  const f = path.join(versionsDir(id), `${String(revision).padStart(8, "0")}.json`);
  if (!fs.existsSync(f)) throw new Error(`Song ${id} has no version ${revision}.`);
  const current = getSong(id);
  const old = migrateSong(JSON.parse(fs.readFileSync(f, "utf8")).song).song;
  const restored = Song.parse({ ...old, revision: current.revision + 1, updated: new Date().toISOString() });
  writeSongRevision(restored, `restored ${revision}`);
  return restored;
}
