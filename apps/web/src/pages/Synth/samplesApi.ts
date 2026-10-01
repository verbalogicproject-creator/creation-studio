// The page's calls to the sample routes and the library. Every function takes the fetch to use, so tests
// pass a fake; a failed call throws an Error with a sentence the picker can show.
import type { KitJson, LibraryAsset } from "./picker.ts";
import type { KitFile, KitPadFile } from "./chopkit.ts";
import type { PadSample } from "./drumkit.ts";

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const real: Fetcher = (u, i) => fetch(u, i);

export class OfflineError extends Error {}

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

/** The built-in kit's sounds. */
export const fetchKit = (f: Fetcher = real, id = "psy-starter") => json<KitJson>(f, `/kits/${id}/kit.json`);

/** The library's audio assets, newest first (the picker filters to `audio/*`). */
export const fetchLibrary = (query = "", f: Fetcher = real) => json<LibraryAsset[]>(f, `/api/assets?limit=200${query === "" ? "" : `&q=${encodeURIComponent(query)}`}`);

/** The waveform of a library asset: 480 values 0..1. */
export const fetchPeaks = (id: string, f: Fetcher = real) => json<number[]>(f, `/api/assets/${encodeURIComponent(id)}/peaks`);

export type Made = { asset: LibraryAsset; ref: PadSample["asset"] };

/** Upload a file as a pad sample: the raw bytes, the file's own content type, its name in X-Filename. */
export const uploadSample = (file: Blob, name: string, f: Fetcher = real) =>
  json<Made>(f, "/api/samples/upload", { method: "POST", headers: { "content-type": file.type || "application/octet-stream", "x-filename": encodeURIComponent(name) }, body: file });

/** Cut a take on its beat grid. */
export const sliceTake = (id: string, grid: "beat" | "1/16", max = 16, f: Fetcher = real) =>
  json<{ bpm: number | null; assets: LibraryAsset[]; refs: PadSample["asset"][] }>(f, `/api/samples/${encodeURIComponent(id)}/slices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ grid, max }) });

export type ChopOptions = { thresholdDb?: number; minGapMs?: number; max?: number };
export type Chopped = { assets: LibraryAsset[]; refs: PadSample["asset"][]; guesses: { type: string; confidence: number; chosen?: string }[]; reused: boolean };

/** Chop a long file of one-shots at its silences into hits (library assets). The same file with the same options gives the hits it already has. */
export const chopTake = (id: string, options: ChopOptions = {}, f: Fetcher = real) =>
  json<Chopped>(f, `/api/samples/${encodeURIComponent(id)}/chop`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(options) });

/** Correct a hit's type: the new title and `meta.hitType` (the guess itself stays in `meta.chop`). */
export const setHitType = (id: string, title: string, type: string, f: Fetcher = real) =>
  json<LibraryAsset>(f, `/api/assets/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, meta: { hitType: type } }) });

/** Every kit: the built-in ones and the user's saved ones. */
export const fetchKits = (f: Fetcher = real) => json<{ kits: KitFile[] }>(f, "/api/kits");

/** Save the pads as a user kit (`replace` overwrites a kit of the same name). */
export const saveKit = (body: { name: string; pads: KitPadFile[]; replace?: boolean }, f: Fetcher = real) =>
  json<{ kit: KitFile }>(f, "/api/kits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const deleteKit = (id: string, f: Fetcher = real) => json<{ ok: boolean }>(f, `/api/kits/${encodeURIComponent(id)}`, { method: "DELETE" });

/** A WAV copy of a take (the engine decodes WAV only). */
export const toWavAsset = (id: string, f: Fetcher = real) => json<Made>(f, `/api/samples/${encodeURIComponent(id)}/wav`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });

export type RecipeStepJson = { step: string; [k: string]: unknown };

/** The process route with everything it takes (the Forge's grab names its chunk and records the window). */
export const processRaw = (body: { source: string; recipe: RecipeStepJson[]; save: boolean; title?: string; meta?: Record<string, unknown> }, f: Fetcher = real) =>
  json<{ url?: string; seconds: number; asset?: LibraryAsset; ref?: PadSample["asset"] }>(f, "/api/samples/process", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Preview a recipe (a temporary file) or apply it (a new library asset). */
export const processSample = (source: string, recipe: RecipeStepJson[], save: boolean, f: Fetcher = real) =>
  json<{ url?: string; seconds: number; asset?: LibraryAsset; ref?: PadSample["asset"] }>(f, "/api/samples/process", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source, recipe, save }) });
