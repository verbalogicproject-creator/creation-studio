// The wavetable routes, mounted at /api/wavetables (so the access guards in app.ts cover them). A wavetable is a mono WAV of
// N frames of 2048 samples (1 to 256) kept in the library as an ordinary asset with `meta.kind = "wavetable"`; the engine plays it
// when a Wavetable track names it (`{ kind: "asset", id }`). Import reads a WAV (Serum's `clm ` chunk gives the frame size);
// "from-asset" turns any library audio into a table. Nothing here spends money, and nothing is re-shared: an import is "user import".
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { addAsset, assetPath, getAsset, listAssets, type Asset } from "@creation-studio/core";
import { Hono } from "hono";
import { z } from "zod";
import { decodeWav } from "../../../packages/synth/src/engine/sampler.ts";
import { flatten, readClmFrameSize, tableFromAudio, tableFromSamples } from "../../../packages/synth/src/engine/wtimport.ts";
import { WT_MAX_FRAMES, WT_SIZE } from "../../../packages/synth/src/engine/wt.ts";
import { encodeWav } from "../../../packages/synth/src/core/wav.ts";

const run = promisify(execFile);
export const MAX_TABLE_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Audio longer than this is refused for "from-asset" (it is decoded to floats in memory). */
export const MAX_TABLE_SOURCE_SECONDS = 300;
const AssetId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, "That is not an asset id.");

export const wavetableRoutes = new Hono();

const isTable = (a: Asset) => (a.meta.kind as unknown) === "wavetable";
const framesOf = (a: Asset): number => Number((a.meta.wavetable as { frames?: number } | undefined)?.frames ?? 0);

function store(frames: Float32Array[], n: { title: string; prompt: string; origin: "import" | "resample"; parentId?: string; licence?: string; meta?: Record<string, unknown> }) {
  const audio = Buffer.from(encodeWav([flatten(frames)], 48000, { format: "s24" }));
  return addAsset({
    source: "upload", model: "wavetable", kind: "derived", title: n.title, prompt: n.prompt, audio, ext: "wav", mime: "audio/wav", tags: ["wavetable"],
    ...(n.parentId ? { parentId: n.parentId } : {}), ...(n.licence ? { licence: n.licence } : {}),
    meta: { kind: "wavetable", wavetable: { frames: frames.length, size: WT_SIZE, origin: n.origin, ...n.meta } },
  });
}

/** The imported and made tables of the library, newest first. */
wavetableRoutes.get("/", (c) => {
  const tables = listAssets({ model: "wavetable", limit: 500 }).filter(isTable).map((asset) => ({ asset, frames: framesOf(asset) }));
  return c.json({ tables });
});

/** Import a table: raw WAV bytes (header `x-filename` names it). */
wavetableRoutes.post("/import", async (c) => {
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > MAX_TABLE_UPLOAD_BYTES) return c.json({ error: `That file is over ${MAX_TABLE_UPLOAD_BYTES / 1048576} MB.` }, 413);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) return c.json({ error: "The file is empty." }, 400);
  if (bytes.length > MAX_TABLE_UPLOAD_BYTES) return c.json({ error: `That file is over ${MAX_TABLE_UPLOAD_BYTES / 1048576} MB.` }, 413);
  let filename = "wavetable";
  try { filename = decodeURIComponent(c.req.header("x-filename") ?? "wavetable"); } catch { /* keep the default */ }
  filename = filename.replace(/^.*[\\/]/, "").slice(0, 120) || "wavetable";
  try {
    const data = decodeWav(bytes);
    const clm = readClmFrameSize(bytes);
    const frames = tableFromSamples(data.channels[0]!, clm ?? WT_SIZE);
    const title = filename.replace(/\.wav$/i, "");
    const asset = await store(frames, { title, prompt: `Imported wavetable ${filename}`, origin: "import", licence: "user import", meta: { filename, frameSize: clm ?? WT_SIZE, serum: clm !== undefined } });
    return c.json({ asset, frames: frames.length, ref: { kind: "asset", id: asset.id } }, 201);
  } catch (e) {
    return c.json({ error: `That file is not a WAV wavetable that can be read: ${(e as Error).message.slice(0, 160)}` }, 415);
  }
});

const FromAsset = z.object({ id: AssetId, frames: z.number().int().min(1).max(WT_MAX_FRAMES).default(32), mode: z.enum(["slice", "cycle"]).default("slice"), title: z.string().trim().min(1).max(160).optional() });

/** Make a table from library audio: mono 48 kHz, equal slices, each aligned to a rising zero crossing and resampled to 2048 (`mode: "cycle"` takes one period of each slice instead of the whole slice). */
wavetableRoutes.post("/from-asset", async (c) => {
  const body = FromAsset.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: body.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
  const { id, frames, mode, title } = body.data;
  const source = getAsset(id);
  if (source === null) return c.json({ error: `There is no asset ${id}.` }, 404);
  if (!source.mime.startsWith("audio/")) return c.json({ error: `${source.title} is not audio.` }, 415);
  if ((source.duration ?? 0) > MAX_TABLE_SOURCE_SECONDS) return c.json({ error: `That audio is ${Math.round(source.duration ?? 0)} seconds long. Cut it under ${MAX_TABLE_SOURCE_SECONDS} seconds first.` }, 413);
  try {
    const { stdout } = await run("ffmpeg", ["-v", "error", "-i", assetPath(source), "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 28 });
    const raw = new Uint8Array(stdout as Buffer);
    const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength - (raw.byteLength % 4)));
    const made = tableFromAudio(samples, frames, mode);
    const asset = await store(made, { title: title ?? `${source.title} (table)`, prompt: `Wavetable of ${frames} frames from ${source.title}`, origin: "resample", parentId: source.id, meta: { source: source.id, mode } });
    return c.json({ asset, frames: made.length, ref: { kind: "asset", id: asset.id } }, 201);
  } catch (e) {
    const range = e instanceof RangeError;
    return c.json({ error: range ? (e as Error).message : `That audio could not be turned into a table: ${(e as Error).message.slice(0, 160)}` }, range ? 400 : 415);
  }
});
