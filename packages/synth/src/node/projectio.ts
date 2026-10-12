import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { addAsset, assetPath, dataDir, getAsset, listAssets } from "@creation-studio/core";
import { buildProject, importSong, isBuiltinMedia, mediaOf, packCspz, ProjectError, readProject, remapAssets, unpackCspz, verifyMedia } from "../project.ts";
import { MediaEntry, CSPZ_LIMITS } from "../schema/persist.ts";
import { ModulePreset } from "../schema/preset.ts";
import { Sound } from "../schema/sound.ts";
import { Workspace } from "../schema/workspace.ts";
import { Song } from "../schema/song.ts";
import { validateSong } from "../validate.ts";
import { ENGINE_VERSION } from "./render.ts";
import { getSong, storeNewSong, writeAtomic, writeSongRevision } from "./store.ts";

export const MAX_PROJECT_BYTES = CSPZ_LIMITS.maxTotalBytes;
const sha = (bytes: Uint8Array) => crypto.createHash("sha256").update(bytes).digest("hex");
const safeSegment = (id: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id) && !id.includes("..");
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const contains = (v: unknown, id: string): boolean => v === id || (Array.isArray(v) ? v.some((x) => contains(x, id)) : record(v) && Object.values(v).some((x) => contains(x, id)));
function documents(root: string): unknown[] {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink()) return [];
    const file = path.join(root, entry.name);
    return entry.isDirectory() ? documents(file) : entry.isFile() && entry.name.endsWith(".json") && !entry.name.endsWith(".last-good.json") ? [JSON.parse(fs.readFileSync(file, "utf8"))] : [];
  });
}
// Presets and kits can carry extra sample references beyond the song itself.
function carriedMedia(values: unknown[]): string[] {
  const ids = new Set<string>();
  function visit(value: unknown, field = "") {
    if (Array.isArray(value)) { value.forEach((v) => visit(v, field)); return; }
    if (!record(value)) return;
    if (["asset", "sample", "parentAsset"].includes(field) && typeof value.id === "string") ids.add(value.id);
    for (const [key, v] of Object.entries(value)) visit(v, key);
  }
  values.forEach((v) => visit(v));
  return [...ids];
}

/** Save the manifest and optionally collect original media bytes. Free, with no cloud calls. */
export async function projectForSong(id: string, options: { collect?: boolean; workspace?: Workspace; includeUser?: boolean } = {}) {
  const song = getSong(id);
  const carriedFile = path.join(dataDir, "songs", `${id}.project.json`);
  const carried: { sounds?: unknown[]; presets?: unknown[]; kits?: { id: string }[]; workspace?: unknown } = fs.existsSync(carriedFile) ? JSON.parse(fs.readFileSync(carriedFile, "utf8")) : {};
  const sounds = documents(path.join(dataDir, "sounds")).map((v) => Sound.parse(v)).filter((s) => options.includeUser || contains(song, s.id));
  const presets = documents(path.join(dataDir, "presets")).map((v) => ModulePreset.parse(v)).filter((p) => options.includeUser || contains(song, p.id));
  const kits = documents(path.join(dataDir, "kits")).filter((v): v is { id: string } => record(v) && typeof v.id === "string" && (options.includeUser === true || contains(song, v.id)));
  sounds.push(...(carried.sounds ?? []).map((v) => Sound.parse(v)));
  presets.push(...(carried.presets ?? []).map((v) => ModulePreset.parse(v)));
  kits.push(...(carried.kits ?? []));
  const workspace = options.workspace ?? (carried.workspace ? Workspace.parse(carried.workspace) : undefined);
  const needed = new Map(mediaOf(song).map((m) => [m.id, m]));
  for (const mid of carriedMedia([...sounds, ...presets, ...kits])) if (!needed.has(mid)) needed.set(mid, { id: mid, source: isBuiltinMedia(mid) ? "builtin" : "library" });
  const media: MediaEntry[] = [], files = new Map<string, Uint8Array>();
  for (const m of needed.values()) {
    if (m.source === "builtin") { media.push({ id: m.id, source: "builtin", name: m.id }); continue; }
    const asset = getAsset(m.id);
    if (!asset || !fs.existsSync(assetPath(asset))) {
      if (options.collect) throw new ProjectError(`Sample ${m.id} is missing. Locate it in Project, Missing media before collecting this project.`);
      media.push({ id: m.id, source: "library", name: m.id, ...(m.ref ? { ref: m.ref } : {}) });
      continue;
    }
    const bytes = fs.readFileSync(assetPath(asset)), hash = sha(bytes), ext = path.extname(asset.file).slice(1).toLowerCase();
    if (!["wav", "mp3", "flac", "ogg"].includes(ext)) throw new ProjectError(`Sample ${asset.title} uses a file type this project cannot carry. Convert it to WAV first.`);
    const provenanceFile = path.join(path.dirname(assetPath(asset)), "provenance.json");
    const provenance: Record<string, unknown> = fs.existsSync(provenanceFile) ? JSON.parse(fs.readFileSync(provenanceFile, "utf8")) : {};
    const file = `media/${hash}.${ext}`;
    const entry = MediaEntry.parse({ id: m.id, source: "library", name: asset.title, sha256: hash, bytes: bytes.length, ...(options.collect ? { file } : {}), ref: {
      ...m.ref, id: m.id, hash, provider: typeof provenance.source === "string" ? provenance.source : m.ref?.provider ?? asset.model,
      model: asset.model, licence: typeof asset.meta.licence === "string" ? asset.meta.licence : m.ref?.licence,
      credit: typeof asset.meta.credit === "string" ? asset.meta.credit : m.ref?.credit,
    } });
    media.push(entry);
    if (options.collect) files.set(file, bytes);
  }
  const project = buildProject({ song, media, workspace, sounds, presets, kits, engine: ENGINE_VERSION });
  return { project, bytes: options.collect ? packCspz(project, files) : new TextEncoder().encode(JSON.stringify(project, null, 2) + "\n") };
}

/** Use the same library ingest function as sample upload. Original bytes stay intact for supported formats. */
async function ingestMedia(entry: MediaEntry, bytes: Uint8Array) {
  const ext = entry.file!.split(".").pop()!;
  let audio = Buffer.from(bytes), format: "wav" | "mp3" | "flac";
  if (ext === "ogg") {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "studio-project-"));
    try {
      const input = path.join(scratch, "sample.ogg"), output = path.join(scratch, "sample.wav");
      fs.writeFileSync(input, audio);
      const { toWav } = await import("../../../edit/src/process.ts");
      await toWav(input, output);
      audio = fs.readFileSync(output); format = "wav";
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
  } else if (ext === "wav" || ext === "mp3" || ext === "flac") format = ext;
  else throw new ProjectError("The project contains an unsupported sample type. Convert it to WAV and try again.");
  return addAsset({ source: "upload", model: entry.ref?.model ?? "project-import", kind: "derived", title: entry.name || entry.id, prompt: "Imported from a Creation Studio project.", audio, ext: format, mime: format === "mp3" ? "audio/mpeg" : `audio/${format}`, licence: entry.ref?.licence, meta: { projectMedia: entry.ref, projectSha256: entry.sha256, ...(entry.ref?.credit ? { credit: entry.ref.credit } : {}) } });
}

function relinkCarried<T>(value: T, assetMap: ReadonlyMap<string, string>): T {
  // Carried documents name assets too; rewrite only asset-reference fields.
  const copy = structuredClone(value);
  function visit(v: unknown, field = "") {
    if (Array.isArray(v)) { v.forEach((x) => visit(x, field)); return; }
    if (!record(v)) return;
    if (["asset", "sample", "parentAsset"].includes(field) && typeof v.id === "string" && assetMap.has(v.id)) v.id = assetMap.get(v.id)!;
    for (const [key, item] of Object.entries(v)) visit(item, key);
  }
  visit(copy); return copy;
}

/** Import as a new song; checksums verified before importing any library media. Missing ids are retained. */
export async function openProjectBytes(bytes: Uint8Array, zipped: boolean) {
  if (bytes.length > MAX_PROJECT_BYTES) throw new ProjectError("The project file is too large to open.");
  let json: unknown, files = new Map<string, Uint8Array>();
  if (zipped) ({ json, files } = unpackCspz(bytes));
  else {
    if (bytes.length > CSPZ_LIMITS.maxProjectJsonBytes) throw new ProjectError("The project JSON is too large to open.");
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ProjectError("The project file is not valid JSON."); }
  }
  const read = readProject(json), { project } = read;
  const checked = validateSong(read.song);
  if (!checked.song) throw new ProjectError(`The song in this project is not valid: ${checked.problems.filter((p) => p.severity === "error").map((p) => p.message).slice(0, 3).join(" ")}`);
  for (const entry of project.media) if (entry.file && (!entry.sha256 || !entry.file.startsWith(`media/${entry.sha256}.`))) throw new ProjectError(`Sample ${entry.name || entry.id} has no matching archive checksum. Save a fresh project archive and try again.`);
  const problems = await verifyMedia(project, files, sha);
  if (problems.length) throw new ProjectError(problems.join(" "));
  for (const value of [...project.sounds, ...project.presets]) if (!safeSegment(value.id) || !safeSegment(value.module.id)) throw new ProjectError("A carried preset has an unsafe id. It was not opened.");
  for (const kit of project.kits) if (!safeSegment(kit.id)) throw new ProjectError("A carried kit has an unsafe id. It was not opened.");
  const hashes = new Map<string, string>();
  for (const asset of listAssets({ limit: 1_000_000 })) {
    const file = assetPath(asset);
    if (fs.existsSync(file)) {
      hashes.set(sha(fs.readFileSync(file)), asset.id);
      // An OGG is converted during ingest, so retain the archive's original checksum too.
      if (typeof asset.meta.projectSha256 === "string") hashes.set(asset.meta.projectSha256, asset.id);
    }
  }
  const assetMap = new Map<string, string>();
  for (const entry of project.media) {
    if (entry.source === "builtin") continue;
    const found = entry.sha256 ? hashes.get(entry.sha256) : undefined;
    if (found) { assetMap.set(entry.id, found); continue; }
    if (entry.file) {
      let asset;
      try { asset = await ingestMedia(entry, files.get(entry.file)!); }
      catch (e) { if (e instanceof Error) throw new ProjectError(`Sample ${entry.name || entry.id} could not be imported: ${e.message}. Check the audio file and try again.`); throw e; }
      assetMap.set(entry.id, asset.id);
      if (entry.sha256) hashes.set(entry.sha256, asset.id);
    }
  }
  const imported = importSong(read.song, { newId: `song-${crypto.randomBytes(8).toString("hex")}`, assetMap });
  imported.missing = [...new Set([...imported.missing, ...project.media.filter((m) => m.source === "library" && !assetMap.has(m.id)).map((m) => m.id)])];
  // Keep carried content with the project and publish copies with fresh ids; existing presets stay intact.
  const carried = relinkCarried({ sounds: project.sounds, presets: project.presets, kits: project.kits, workspace: project.workspace, media: project.media.map((m) => ({ ...m, id: assetMap.get(m.id) ?? m.id })) }, assetMap);
  writeAtomic(path.join(dataDir, "songs", `${imported.song.id}.project.json`), carried);
  for (const [folder, values] of [["sounds", carried.sounds], ["presets", carried.presets]] as const) for (const value of values) {
    const id = `import-${crypto.randomBytes(8).toString("hex")}`;
    writeAtomic(path.join(dataDir, folder, value.module.id, `${id}.json`), { ...value, id, origin: "user" });
  }
  for (const kit of carried.kits) {
    const id = `import-${crypto.randomBytes(8).toString("hex")}`;
    writeAtomic(path.join(dataDir, "kits", id, "kit.json"), { ...kit, id });
  }
  storeNewSong(imported.song);
  return { ...imported, ...(read.upgradedFrom !== undefined ? { upgradedFrom: read.upgradedFrom } : {}) };
}

/** Song media plus an import's manifest, so missing carried samples remain visible. */
export function missingProjectMedia(id: string): string[] {
  const song = getSong(id), sidecar = path.join(dataDir, "songs", `${id}.project.json`);
  const carried: { media?: MediaEntry[] } = fs.existsSync(sidecar) ? JSON.parse(fs.readFileSync(sidecar, "utf8")) : {};
  const needed = [...mediaOf(song), ...(carried.media ?? [])];
  return [...new Set(needed.filter((m) => {
    if (m.source !== "library") return false;
    const asset = getAsset(m.id);
    return !asset || !fs.existsSync(assetPath(asset));
  }).map((m) => m.id))];
}

export function relinkSong(id: string, from: string, to: string): Song {
  const asset = getAsset(to);
  if (!asset || !fs.existsSync(assetPath(asset))) throw new ProjectError(`Sample ${to} is not in the library. Choose an available library sample.`);
  const current = getSong(id);
  const sidecar = path.join(dataDir, "songs", `${id}.project.json`);
  const carried: Record<string, unknown> | undefined = fs.existsSync(sidecar) ? JSON.parse(fs.readFileSync(sidecar, "utf8")) : undefined;
  if (!mediaOf(current).some((m) => m.id === from) && !(Array.isArray(carried?.media) && carried.media.some((m) => record(m) && m.source === "library" && m.id === from))) throw new ProjectError(`This song does not use ${from}. Refresh the Missing media list.`);
  const map = new Map([[from, to]]);
  if (carried) {
    const updated = relinkCarried(carried, map);
    if (Array.isArray(updated.media)) updated.media = updated.media.map((m) => record(m) && m.id === from ? { ...m, id: to } : m);
    writeAtomic(sidecar, updated);
  }
  return writeSongRevision(Song.parse({ ...remapAssets(current, map), revision: current.revision + 1, updated: new Date().toISOString() }), "relinked");
}

export async function saveProjectFile(songId: string, file: string, collect = path.extname(file).toLowerCase() === ".cspz") {
  const extension = path.extname(file).toLowerCase();
  if (![".csp", ".cspz"].includes(extension)) throw new ProjectError("Use a .csp or .cspz file name.");
  if (collect !== (extension === ".cspz")) throw new ProjectError("Collected projects need a .cspz file name; plain projects need .csp.");
  const result = await projectForSong(songId, { collect });
  const tmp = `${file}.tmp-${crypto.randomBytes(6).toString("hex")}`;
  try { fs.writeFileSync(tmp, result.bytes); fs.renameSync(tmp, file); }
  finally { fs.rmSync(tmp, { force: true }); }
  return { path: file, bytes: result.bytes.length };
}
export async function openProjectFile(file: string) {
  const extension = path.extname(file).toLowerCase();
  if (![".csp", ".cspz"].includes(extension)) throw new ProjectError("Open a .csp or .cspz file.");
  if (fs.statSync(file).size > MAX_PROJECT_BYTES) throw new ProjectError("The project file is too large to open.");
  return openProjectBytes(fs.readFileSync(file), extension === ".cspz");
}
