// The library database (Node's built-in SQLite; no native module to install).
import { DatabaseSync } from "node:sqlite";
import { dbFile } from "./config.ts";

let db: DatabaseSync | undefined;

export function database(): DatabaseSync {
  if (db) return db;
  db = new DatabaseSync(dbFile);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      created TEXT NOT NULL,
      model TEXT NOT NULL,
      kind TEXT NOT NULL,            -- clip | pro | realtime | derived
      project TEXT,
      preset TEXT,
      cue TEXT,
      title TEXT NOT NULL,
      brief TEXT,
      prompt TEXT NOT NULL,
      lyrics TEXT,
      structure TEXT,                -- JSON from the model, if any
      file TEXT NOT NULL,            -- path relative to the assets dir
      mime TEXT NOT NULL,
      duration REAL,
      sample_rate INTEGER,
      channels INTEGER,
      loudness REAL,                 -- integrated LUFS
      bpm REAL,
      musical_key TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      rating INTEGER NOT NULL DEFAULT 0,
      favorite INTEGER NOT NULL DEFAULT 0,
      parent_id TEXT,
      cost REAL NOT NULL DEFAULT 0,
      meta TEXT NOT NULL DEFAULT '{}',
      embedding BLOB
    );
    CREATE INDEX IF NOT EXISTS assets_project ON assets(project, cue);
    CREATE TABLE IF NOT EXISTS derived_cache (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      model TEXT NOT NULL,
      usd REAL NOT NULL,
      asset_id TEXT,
      note TEXT
    );
    -- AL2 additive, idempotent migration. Audio content is indexed once; sources are aliases.
    CREATE TABLE IF NOT EXISTS fingerprint_audio (
      id INTEGER PRIMARY KEY,
      content_hash TEXT NOT NULL UNIQUE,
      version TEXT NOT NULL,
      chroma BLOB NOT NULL,
      chroma_hash TEXT NOT NULL,
      duration REAL NOT NULL,
      landmark_count INTEGER NOT NULL,
      provenance TEXT NOT NULL,
      processing_seconds REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fingerprint_sources (
      source_id TEXT PRIMARY KEY,
      fingerprint_id INTEGER NOT NULL REFERENCES fingerprint_audio(id),
      kind TEXT NOT NULL,
      file TEXT NOT NULL,
      title TEXT NOT NULL,
      licence TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fingerprint_sources_audio ON fingerprint_sources(fingerprint_id);
    CREATE TABLE IF NOT EXISTS fingerprint_landmarks (
      hash INTEGER NOT NULL,
      fingerprint_id INTEGER NOT NULL REFERENCES fingerprint_audio(id),
      frame INTEGER NOT NULL,
      PRIMARY KEY(hash, fingerprint_id, frame)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS fingerprint_landmarks_audio ON fingerprint_landmarks(fingerprint_id);
  `);
  return db;
}
