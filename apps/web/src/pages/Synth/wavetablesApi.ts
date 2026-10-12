// The page's calls to the wavetable routes and the shipped index. Every function takes the fetch to use, so tests pass a fake.
import { assetFrames, decodeWav } from "@creation-studio/synth";
import type { LibraryAsset } from "./picker.ts";
import { sampleUrl } from "./samples.ts";
import { OfflineError, type Fetcher } from "./samplesApi.ts";

const real: Fetcher = (u, i) => fetch(u, i);

async function json<T>(f: Fetcher, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await f(url, init); } catch { throw new OfflineError("The studio server did not answer. Check that it is running."); }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The studio server answered ${res.status}.`);
  return body;
}

/** One shipped table of the index (apps/web/public/wavetables/index.json). */
export type ShippedTable = { id: string; name: string; frames: number; pack: string; licence: string; source: string; description: string };
export const fetchShipped = (f: Fetcher = real) => json<{ tables: ShippedTable[] }>(f, "/wavetables/index.json");

export type MadeTable = { asset: LibraryAsset; frames: number; ref: { kind: "asset"; id: string } };
/** The imported and made tables of the library, newest first. */
export const fetchMyTables = (f: Fetcher = real) => json<{ tables: { asset: LibraryAsset; frames: number }[] }>(f, "/api/wavetables");

/** Import a WAV table: the raw bytes, its name in X-Filename. A Serum file keeps its frame size. */
export const importTable = (file: Blob, name: string, f: Fetcher = real) =>
  json<MadeTable>(f, "/api/wavetables/import", { method: "POST", headers: { "content-type": file.type || "audio/wav", "x-filename": encodeURIComponent(name) }, body: file });

/** Make a table from library audio: `frames` equal slices; `cycle` takes one period of each slice. */
export const makeTable = (id: string, frames: number, mode: "slice" | "cycle", f: Fetcher = real) =>
  json<MadeTable>(f, "/api/wavetables/from-asset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, frames, mode }) });

/** The frames of a table id (a shipped `wt:` file or a library asset), for drawing. undefined when it cannot be had. */
export async function fetchFrames(id: string, f: Fetcher = real): Promise<Float32Array[] | undefined> {
  try {
    const res = await f(sampleUrl(id));
    if (!res.ok) return undefined;
    return assetFrames(decodeWav(new Uint8Array(await res.arrayBuffer())));
  } catch {
    return undefined;
  }
}
