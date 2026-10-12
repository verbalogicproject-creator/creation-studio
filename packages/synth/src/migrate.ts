// Song and module migrations. The song version and each module's version migrate separately;
// a migration never throws away data it doesn't understand, and a failed migration leaves the
// original document untouched (the store keeps it).
import { moduleMajor } from "./schema/module.ts";
import { SONG_SCHEMA_VERSION, Song, SongObject } from "./schema/song.ts";
import { upgradeSong } from "./schema/upgrade.ts";

type Raw = Record<string, unknown>;

/** Song migrations, keyed by the version they upgrade FROM. 1 → 2 is `upgradeSong` (schema/upgrade.ts), which `Song.parse` also runs on its own. */
const SONG_MIGRATIONS: Record<number, (song: Raw) => Raw> = { 1: (song) => upgradeSong(SongObject.parse(song)) as unknown as Raw };

/** Module state migrations, keyed by module id and the major version they upgrade FROM. */
export const MODULE_MIGRATIONS: Record<string, Record<number, (state: Raw) => Raw>> = {};

export class MigrationError extends Error {}

/** Bring any stored song up to the current schema. Throws MigrationError; the caller keeps the original. */
export function migrateSong(input: unknown): { song: Song; from: number; steps: string[] } {
  if (!input || typeof input !== "object") throw new MigrationError("Not a song document.");
  let doc = structuredClone(input) as Raw;
  const from = typeof doc.schemaVersion === "number" ? doc.schemaVersion : NaN;
  if (!Number.isInteger(from)) throw new MigrationError("The song has no schemaVersion.");
  if (from > SONG_SCHEMA_VERSION) throw new MigrationError(`This song was saved by a newer studio (format ${from}; this one reads up to ${SONG_SCHEMA_VERSION}).`);
  const steps: string[] = [];
  for (let v = from; v < SONG_SCHEMA_VERSION; v++) {
    const step = SONG_MIGRATIONS[v];
    if (!step) throw new MigrationError(`No migration from song format ${v}.`);
    doc = { ...step(doc), schemaVersion: v + 1 };
    steps.push(`song ${v} → ${v + 1}`);
  }
  const parsed = Song.safeParse(doc);
  if (!parsed.success) throw new MigrationError(`The song doesn't match format ${SONG_SCHEMA_VERSION}: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return { song: parsed.data, from, steps };
}

/**
 * Upgrade a node's saved state to the installed module version. Unknown keys survive, and a
 * missing migration keeps the old state as it is (reported, so the UI can warn).
 */
export function migrateModuleState(moduleId: string, fromVersion: string, toVersion: string, state: Raw): { state: Raw; migrated: boolean; note?: string } {
  const a = moduleMajor(fromVersion), b = moduleMajor(toVersion);
  if (a === b) return { state, migrated: false };
  if (a > b) return { state, migrated: false, note: `${moduleId} ${fromVersion} is newer than the installed ${toVersion}; kept as it is.` };
  let s = structuredClone(state);
  for (let v = a; v < b; v++) {
    const step = MODULE_MIGRATIONS[moduleId]?.[v];
    if (!step) return { state, migrated: false, note: `No migration for ${moduleId} from ${v}.x; kept the old settings.` };
    s = step(s);
  }
  return { state: s, migrated: true };
}
