// Sample packs in the page: the shapes the server sends, the calls to /api/packs, and the pure parts of "Fill the kit" from a pack (one sample per pad by type, with a
// shuffle that picks others). A pack is indexed in place on the server; a sample becomes a library asset only when it is used (`takePackFile`). No DOM.
import type { Command, Song } from "@creation-studio/synth";
import { FILL_SLOTS, setPadsCommand, type HitType } from "./chopkit.ts";
import { padParam, type PadSample } from "./drumkit.ts";
import type { Fetcher } from "./samplesApi.ts";
import { OfflineError } from "./samplesApi.ts";

export type PackFile = {
  /** The path inside the pack, with `/`. */
  path: string;
  name: string;
  /** The folder it is in (the top folder, or `808/MONO 808`). */
  dir: string;
  bytes: number;
  ext: string;
  /** The type its top folder stands for (kick, snare...), or null when the folder is not one of the known ones. */
  type: HitType | null;
  /** The folder's own name in lower case: always there, so a folder with no type is still a tag. */
  tag: string;
  /** What the NAME says: a claim, never measured. */
  claims: { bpm?: number; key?: { tonic: string; mode?: string; text: string } };
  /** The claims worded for the screen ("name says: 140 BPM, A# Phrygian"), or null. */
  claim: string | null;
  seconds: number | null;
};
export type PackFolder = { dir: string; files: number; type: HitType | null; tag: string };
export type PackSummary = { id: string; name: string; path: string; added: string; files: number; bytes: number; midi: number; folders: PackFolder[] };
export type PackPage = { total: number; offset: number; limit: number; files: PackFile[] };
export type PackUsed = { asset: { id: string; title: string; duration: number | null }; ref: { id: string; provider: string; licence?: string }; reused: boolean };

const real: Fetcher = (u, i) => fetch(u, i);

async function json<T>(f: Fetcher, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await f(url, init);
  } catch {
    throw new OfflineError("The studio server did not answer. Check that it is running.");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The studio server answered ${res.status}.`);
  return body;
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const fetchPacks = (f: Fetcher = real) => json<{ packs: PackSummary[]; roots: string[] }>(f, "/api/packs");
export const addPack = (path: string, f: Fetcher = real) => json<{ pack: PackSummary; reused: boolean }>(f, "/api/packs", post({ path }));
export const forgetPack = (id: string, f: Fetcher = real) => json<{ ok: boolean }>(f, `/api/packs/${encodeURIComponent(id)}`, { method: "DELETE" });
export type PackQuery = { dir?: string; type?: string; q?: string; offset?: number; limit?: number };
export function fetchPackFiles(id: string, q: PackQuery = {}, f: Fetcher = real) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
  return json<PackPage>(f, `/api/packs/${encodeURIComponent(id)}/files${p.toString() === "" ? "" : `?${p.toString()}`}`);
}
export const takePackFile = (id: string, path: string, f: Fetcher = real) => json<PackUsed>(f, `/api/packs/${encodeURIComponent(id)}/use`, post({ path }));
/** Where a pack file is streamed from (a GET that only reads). */
export const packFileUrl = (id: string, path: string): string => `/api/packs/${encodeURIComponent(id)}/file?path=${encodeURIComponent(path)}`;

/** The suggestion in the "Add a pack folder" field. */
export const DEFAULT_PACK_PATH = "/storage/emulated/0/Download/";

/** A file's name for a pad or a row: no extension, no leading producer tag ("@icceplugg KICK 3" becomes "KICK 3"). */
export const displayName = (name: string): string => name.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/^@\S+\s+/, "");

/** A size for a row: "12 KB", "3.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** The facts a row shows after its name: length (the WAV's own), size, and the claim, which is always worded as the name's. */
export const rowFacts = (f: Pick<PackFile, "seconds" | "bytes" | "claim">): string[] => [f.seconds === null ? "" : `${f.seconds < 10 ? f.seconds.toFixed(2) : f.seconds.toFixed(1)} s`, sizeText(f.bytes), f.claim ?? ""].filter((x) => x !== "");

/** The folder's name for a button: the last part ("MONO 808" of "808/MONO 808"), with its parent shown beside it. */
export const dirLabel = (dir: string): string => (dir === "" ? "(top of the pack)" : dir.replace(/\//g, " / "));

// ---------- Fill the kit from a pack ----------

export type PackFillItem = { pad: number; slot: string; file: PackFile | undefined };

/**
 * One sample per pad, by type. `pools` holds the pack's files of each type (in the pack's order); a pad takes the one at `(shuffle * 7 + nth) mod n`, `nth` being 0 for
 * a pad's first of its type and 1 for the second (the two cymbal pads), so shuffle 0 is "the first of each type" and a higher shuffle picks others. A type with
 * fewer files than the pad's `nth + 1` leaves that pad as it is. Pure and deterministic, so a test can say what a shuffle gives.
 */
export function packFillPlan(pools: Partial<Record<HitType, readonly PackFile[]>>, shuffle: number): PackFillItem[] {
  return FILL_SLOTS.map((s) => {
    const pool = pools[s.type] ?? [];
    if (pool.length <= s.nth) return { pad: s.pad, slot: s.name, file: undefined };
    return { pad: s.pad, slot: s.name, file: pool[(shuffle * 7 + s.nth) % pool.length] };
  });
}

/** A used pack file as the sample a pad keeps: the asset, its provider "pack" and licence ("pack: <name>, terms unknown"), and a name for the pad. */
export function padSampleOfPack(file: Pick<PackFile, "name">, ref: PackUsed["ref"]): PadSample {
  return { asset: { id: ref.id, provider: "pack", ...(ref.licence === undefined ? {} : { licence: ref.licence }) }, name: displayName(file.name).slice(0, 40) };
}

/** Fill the kit from a pack: ONE command that puts the used samples on their pads (the hats in choke group 1), the other pads untouched. `used` maps a pad to its sample. */
export function fillFromPackCommand(song: Song, channelId: string, used: readonly { pad: number; sample: PadSample }[]): Command | undefined {
  const params: Record<string, number> = {};
  for (const u of used) if (u.pad === 3 || u.pad === 4) params[padParam(u.pad, "choke")] = 1;
  return setPadsCommand(song, channelId, used.map((u) => ({ pad: u.pad, sample: u.sample })), params);
}
