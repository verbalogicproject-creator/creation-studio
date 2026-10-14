// Project files (DK1d, P1.4): build, read, pack and unpack `.csp` / `.cspz`. Pure: no fs, no fetch; hashing is passed in,
// so the same code runs in the server, the CLI, MCP and (later) the browser. The routes and the File menu use it.
//   .csp   project.json only: the song, carried user Sounds, presets and kits, the workspace, and a media manifest.
//   .cspz  a zip: project.json plus media/<sha256>.<ext> for every library sample the song uses.
// On import the song gets a new id and revision 0, and every asset id is relinked through `assetMap` (by sha256: a
// sample the library already has is reused, never duplicated).
import { unzipSync, zipSync, type Unzipped } from "fflate";
import { migrateSong } from "./migrate.ts";
import { CSP_FORMAT, CSP_VERSION, CSPZ_LIMITS, MediaEntry, Project } from "./schema/persist.ts";
import type { ModulePreset } from "./schema/preset.ts";
import type { Song } from "./schema/song.ts";
import type { Sound } from "./schema/sound.ts";
import type { Workspace } from "./schema/workspace.ts";
import type { AssetRef } from "./schema/common.ts";
import { frozenState, type FreezeChannel } from "./freeze.ts";
import { ORACLE_STEMS } from "./schema/oracle.ts";

export class ProjectError extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Media that ships with the app and is never packed: a kit sound (`kit:<kit>/<sound>`) or a wavetable (`wt:<pack>/<name>`). */
export const isBuiltinMedia = (id: string): boolean => /^(kit|wt):/.test(id);

/** One asset reference inside a song, and how to rewrite it. */
type AssetSlot = { id: string; ref?: AssetRef; set: (id: string) => void };

/** Every place a song names a media asset: audio patterns, Drum Kit pads, Sample Synth samples (and their source), takes, Oracle cells. */
function assetSlots(song: Song): AssetSlot[] {
  const out: AssetSlot[] = [];
  for (const c of song.channels) {
    const frozen = frozenState(c);
    if (frozen) out.push({ id: frozen.asset.id, ref: frozen.asset, set: (id) => { (c as FreezeChannel).frozen = { ...frozen, asset: { ...frozen.asset, id } }; } });
  }
  for (const p of song.patterns) if (p.kind === "audio") out.push({ id: p.asset.id, ref: p.asset, set: (id) => { p.asset = { ...p.asset, id }; } });
  for (const c of song.channels) for (const n of c.instrument?.nodes ?? []) {
    const data = n.state.data;
    if (n.module.id === "drumkit" && Array.isArray(data.pads)) {
      (data.pads as unknown[]).forEach((pad, i) => {
        if (isRecord(pad) && isRecord(pad.asset) && typeof pad.asset.id === "string") {
          const pads = data.pads as Record<string, unknown>[];
          out.push({ id: pad.asset.id, ref: pad.asset as AssetRef, set: (id) => { pads[i] = { ...pad, asset: { ...(pad.asset as object), id } }; } });
        }
      });
    }
    if (n.module.id === "wavetable") {
      for (const key of ["osc1Table", "osc2Table"]) {
        const ref = data[key];
        if (isRecord(ref) && ref.kind === "asset" && typeof ref.id === "string") out.push({ id: ref.id, set: (id) => { data[key] = { ...ref, id }; } });
      }
    }
    if (n.module.id === "samplesynth") {
      if (isRecord(data.sample) && typeof data.sample.id === "string") out.push({ id: data.sample.id, ref: data.sample as AssetRef, set: (id) => { data.sample = { ...(data.sample as object), id }; } });
      const src = data.source;
      if (isRecord(src) && isRecord(src.asset) && typeof src.asset.id === "string") out.push({ id: src.asset.id, ref: src.asset as AssetRef, set: (id) => { data.source = { ...src, asset: { ...(src.asset as object), id } }; } });
    }
  }
  for (const t of song.takes) if (t.asset) out.push({ id: t.asset.id, ref: t.asset, set: (id) => { t.asset = { ...t.asset!, id }; } });
  // Oracle grids (C2): each cell's audio, its raw generation, its stems and a cover's source travel with the project.
  for (const o of song.oracle ?? []) for (const c of o.cells) {
    const slot = (get: () => AssetRef | undefined, put: (r: AssetRef) => void) => { const r = get(); if (r) out.push({ id: r.id, ref: r, set: (id) => put({ ...r, id }) }); };
    slot(() => c.asset, (r) => { c.asset = r; });
    slot(() => c.raw, (r) => { c.raw = r; });
    slot(() => c.recipe?.source, (r) => { c.recipe!.source = r; });
    for (const k of ORACLE_STEMS) slot(() => c.stems?.[k], (r) => { c.stems![k] = r; });
  }
  return out;
}

/** The media a song uses, each once, with the first AssetRef that names it. Built-in kit sounds are marked `builtin`. */
export function mediaOf(song: Song): { id: string; source: "builtin" | "library"; ref?: AssetRef }[] {
  const seen = new Map<string, { id: string; source: "builtin" | "library"; ref?: AssetRef }>();
  for (const s of assetSlots(song)) if (!seen.has(s.id)) seen.set(s.id, { id: s.id, source: isBuiltinMedia(s.id) ? "builtin" : "library", ...(s.ref ? { ref: s.ref } : {}) });
  return [...seen.values()];
}

/** The song with asset ids replaced through `map` (ids not in it are kept). Pure: returns a copy. */
export function remapAssets(song: Song, map: ReadonlyMap<string, string>): Song {
  const copy = structuredClone(song);
  for (const s of assetSlots(copy)) { const to = map.get(s.id); if (to !== undefined && to !== s.id) s.set(to); }
  return copy;
}

/** Assemble a project. `media` describes what the caller packs (hashes and files); entries for the song's media are required. */
export function buildProject(input: { song: Song; media: MediaEntry[]; workspace?: Workspace; sounds?: Sound[]; presets?: ModulePreset[]; kits?: { id: string }[]; engine?: string; savedAt?: string }): Project {
  const have = new Set(input.media.map((m) => m.id));
  const missing = mediaOf(input.song).filter((m) => !have.has(m.id)).map((m) => m.id);
  if (missing.length) throw new ProjectError(`The project needs an entry for every sample it uses; missing ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}.`);
  return Project.parse({
    format: CSP_FORMAT, formatVersion: CSP_VERSION, savedAt: input.savedAt ?? new Date().toISOString(),
    ...(input.engine ? { engine: input.engine } : {}),
    song: input.song, sounds: input.sounds ?? [], presets: input.presets ?? [], kits: input.kits ?? [],
    ...(input.workspace ? { workspace: input.workspace } : {}), media: input.media,
  });
}

/** Read a project document: check its format, then upgrade and validate the song (an old project opens; a newer one is refused in words). */
export function readProject(json: unknown): { project: Project; song: Song; upgradedFrom?: number } {
  if (!isRecord(json) || json.format !== CSP_FORMAT) throw new ProjectError("That file isn't a Creation Studio project.");
  if (typeof json.formatVersion === "number" && json.formatVersion > CSP_VERSION) throw new ProjectError(`This project was saved by a newer studio (project format ${json.formatVersion}). Update the studio to open it.`);
  const parsed = Project.safeParse(json);
  if (!parsed.success) throw new ProjectError(`The project file is damaged: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  let m: ReturnType<typeof migrateSong>;
  try { m = migrateSong(parsed.data.song); } catch (e) { throw new ProjectError(`The song in the project can't be read: ${(e as Error).message}`); }
  return { project: parsed.data, song: m.song, ...(m.from < (m.song.schemaVersion as number) ? { upgradedFrom: m.from } : {}) };
}

/**
 * The song as it enters this studio: a new id, revision 0, and its assets relinked (`assetMap`: the project's asset id →
 * the library's). Media the library lacks and the project does not carry are reported, not dropped: the song keeps the
 * reference and the Missing media dialog offers to locate it.
 */
export function importSong(song: Song, opts: { newId: string; assetMap: ReadonlyMap<string, string>; now?: string; title?: string }): { song: Song; missing: string[] } {
  const relinked = remapAssets(song, opts.assetMap);
  const now = opts.now ?? new Date().toISOString();
  const out: Song = { ...relinked, id: opts.newId, revision: 0, created: now, updated: now, ...(opts.title ? { title: opts.title } : {}) };
  // After relinking, a library sample is present when it is one of the map's targets.
  const present = new Set(opts.assetMap.values());
  const missing = mediaOf(out).filter((m) => m.source === "library" && !present.has(m.id)).map((m) => m.id);
  return { song: out, missing };
}

// ---------- .cspz ----------

const ENTRY = /^(project\.json|media\/[0-9a-f]{64}\.(wav|mp3|flac|ogg))$/;

/** Zip a project and its media files (`media/<sha256>.<ext>` → bytes). Media are stored, not deflated (audio barely compresses). */
export function packCspz(project: Project, files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const wanted = new Set(project.media.flatMap((m) => (m.file ? [m.file] : [])));
  for (const f of wanted) if (!files.has(f)) throw new ProjectError(`The project lists ${f} but no bytes were given for it.`);
  const entries: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { "project.json": new TextEncoder().encode(JSON.stringify(project)) };
  for (const f of wanted) {
    if (!ENTRY.test(f)) throw new ProjectError(`A media file can't be called ${f}.`);
    entries[f] = [files.get(f)!, { level: 0 }];
  }
  return zipSync(entries, { level: 6 });
}

/**
 * Unzip a `.cspz` safely: only `project.json` and `media/<sha256>.<ext>` are accepted (no paths that climb out), and the
 * entry count and sizes are checked from the zip's directory before anything is inflated.
 */
export function unpackCspz(bytes: Uint8Array, limits = CSPZ_LIMITS): { json: unknown; files: Map<string, Uint8Array> } {
  let count = 0, total = 0;
  const bad: string[] = [];
  let unzipped: Unzipped;
  try {
    unzipped = unzipSync(bytes, {
      filter: (f) => {
        count++;
        total += f.originalSize;
        if (!ENTRY.test(f.name)) { bad.push(f.name); return false; }
        if (f.originalSize > (f.name === "project.json" ? limits.maxProjectJsonBytes : limits.maxEntryBytes)) throw new ProjectError(`${f.name} is too large to open.`);
        if (count > limits.maxEntries || total > limits.maxTotalBytes) throw new ProjectError("The project archive is too large to open.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ProjectError) throw e;
    throw new ProjectError("That file isn't a readable project archive.");
  }
  if (bad.length) throw new ProjectError(`The archive holds files a project never has (${bad.slice(0, 3).join(", ")}); it was not opened.`);
  const raw = unzipped["project.json"];
  if (!raw) throw new ProjectError("The archive has no project.json.");
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new ProjectError("project.json in the archive is not valid JSON."); }
  const files = new Map(Object.entries(unzipped).filter(([k]) => k !== "project.json"));
  return { json, files };
}

/**
 * Check packed media against the manifest: each `file` must be present and hash to its `sha256`. `hash` is supplied by the
 * caller (node:crypto on the server, WebCrypto in a browser). Returns the problems in words; empty when all is well.
 */
export async function verifyMedia(project: Project, files: ReadonlyMap<string, Uint8Array>, hash: (b: Uint8Array) => Promise<string> | string): Promise<string[]> {
  const problems: string[] = [];
  for (const m of project.media) {
    if (!m.file) continue;
    const b = files.get(m.file);
    if (!b) { problems.push(`${m.name || m.id} is listed but not in the archive.`); continue; }
    if (m.sha256 && (await hash(b)) !== m.sha256) problems.push(`${m.name || m.id} doesn't match its checksum; the archive may be damaged.`);
  }
  return problems;
}
