// Persistence contracts (DK1d, `docs/reviews/how-it-works-2026-10-11.md` §7.2 and the plan's Phase 1): the project file
// (`.csp` JSON, `.cspz` zip with media), the edit journal's entries and their replay rule, saved versions, and render jobs.
// Schemas and pure rules only; the routes, the IndexedDB store and the job runner are built on them (DK2 lane A).
import { z } from "zod";
import { AssetRef, Id } from "./common.ts";
import { ModulePreset } from "./preset.ts";
import { SONG_SCHEMA_VERSION } from "./song.ts";
import { Sound } from "./sound.ts";
import { Workspace } from "./workspace.ts";

// ---------- the project file ----------

export const CSP_FORMAT = "creation-studio-project" as const;
export const CSP_VERSION = 1 as const;

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, "a sha256 in lowercase hex");

/**
 * One piece of media the song uses. `builtin` media ship with the app (`kit:<kit>/<sound>`) and are never packed;
 * `library` media are packed into a `.cspz` as `media/<sha256>.<ext>` and relinked by their hash on import.
 */
export const MediaEntry = z.object({
  /** The asset id the song uses (built-in kit sounds are `kit:<kit>/<sound>`, so this is looser than an Id). */
  id: z.string().min(1).max(200).regex(/^[A-Za-z0-9._:\/-]+$/).refine((s) => !s.includes(".."), "no .."),
  source: z.enum(["builtin", "library"]),
  sha256: Sha256.optional(),
  /** Inside a `.cspz`: `media/<sha256>.<ext>`. Absent in a plain `.csp`. */
  file: z.string().regex(/^media\/[0-9a-f]{64}\.(wav|mp3|flac|ogg)$/).optional(),
  name: z.string().max(200).default(""),
  bytes: z.number().int().min(0).optional(),
  /** Provenance travels with the media (who made it, its licence), as on every AssetRef. */
  ref: AssetRef.optional(),
});
export type MediaEntry = z.infer<typeof MediaEntry>;

export const Project = z.object({
  format: z.literal(CSP_FORMAT),
  formatVersion: z.literal(CSP_VERSION),
  savedAt: z.string(),
  /** The engine that saved it, for the render identity (node/render.ts ENGINE_VERSION). */
  engine: z.string().optional(),
  /** The song. Validated and upgraded by `migrateSong` when the project is read, so an old project opens. */
  song: z.record(z.unknown()),
  /** User Sounds and presets carried with the project (factory ones ship with the app). */
  sounds: z.array(Sound).default([]),
  presets: z.array(ModulePreset).default([]),
  /** User kits by id, as their kit.json; their samples are media. */
  kits: z.array(z.object({ id: Id }).passthrough()).default([]),
  workspace: Workspace.optional(),
  media: z.array(MediaEntry).default([]),
});
export type Project = z.infer<typeof Project>;

/** Limits a `.cspz` must meet before anything is inflated (zip bombs, huge files). */
export const CSPZ_LIMITS = { maxEntries: 4096, maxEntryBytes: 1024 ** 3, maxTotalBytes: 4 * 1024 ** 3, maxProjectJsonBytes: 64 * 1024 ** 2 } as const;

// ---------- the edit journal (P1.1) ----------

/**
 * One edit kept in the browser's journal (IndexedDB) until the server has it: the envelope as sent, the song format it was
 * made against, and the revision it was based on. Replayed after a crash or a lost connection.
 */
export const JournalEntry = z.object({
  songId: Id,
  songFormat: z.number().int().min(1),
  baseRevision: z.number().int().min(0),
  idempotencyKey: z.string().min(8).max(120),
  /** The envelope's commands, as sent (validated again when replayed). */
  envelope: z.record(z.unknown()),
  label: z.string().max(120).optional(),
  at: z.string(),
});
export type JournalEntry = z.infer<typeof JournalEntry>;

/**
 * What to do with a journal entry against the song as the server has it now:
 *   `apply`    its base is the song's revision: send it;
 *   `done`     the server already applied it (its idempotency key is in the song's recent keys);
 *   `branch`   the song moved on: never discard and never force; save the journal's edits as a branch (a new song or a
 *              version) and tell the user;
 *   `refuse`   it was made against an older song format: its whole-patch updates would undo a migration. Keep it
 *              readable in the journal, do not replay it.
 */
export type ReplayDecision = "apply" | "done" | "branch" | "refuse";
export function replayDecision(entry: JournalEntry, song: { revision: number }, appliedKeys: ReadonlySet<string> = new Set()): ReplayDecision {
  if (entry.songFormat < SONG_SCHEMA_VERSION) return "refuse";
  if (appliedKeys.has(entry.idempotencyKey)) return "done";
  return entry.baseRevision === song.revision ? "apply" : "branch";
}

// ---------- saved versions (P1.3) ----------

export const VersionInfo = z.object({ revision: z.number().int().min(0), at: z.string(), label: z.string().max(120) });
export type VersionInfo = z.infer<typeof VersionInfo>;

// ---------- render jobs (P1.2) ----------

export const RenderJob = z.object({
  id: Id,
  kind: z.enum(["export", "render", "freeze"]),
  songId: Id,
  /** The song revision it renders: the page's acknowledged revision (P0.4), never a newer or older one. */
  revision: z.number().int().min(0),
  options: z.record(z.unknown()).default({}),
  status: z.enum(["queued", "running", "done", "failed", "cancelled"]),
  /** 0..1, monotonic while running. */
  progress: z.number().min(0).max(1).default(0),
  createdAt: z.string(),
  finishedAt: z.string().optional(),
  files: z.array(z.object({ name: z.string(), bytes: z.number().int().min(0) })).default([]),
  /** Plain words for the user when it failed. */
  error: z.string().optional(),
});
export type RenderJob = z.infer<typeof RenderJob>;

/** The job states a job may move to from each state; anything else is a bug. */
export const JOB_TRANSITIONS: Record<RenderJob["status"], readonly RenderJob["status"][]> = {
  queued: ["running", "cancelled"],
  running: ["done", "failed", "cancelled"],
  done: [], failed: [], cancelled: [],
};

