// The sample routes, mounted at /api/samples (so the access guards in app.ts cover them). They prepare
// sounds for the Drum Kit's pads: upload a file, cut a take into slices, convert a take to WAV, and run
// the "magic" recipe. Everything the server writes is a 48 kHz 24-bit WAV, the only format the engine's
// Worker decodes. No route here spends money.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { addAsset, assetPath, dataDir, getAsset, listAssets, probe, repoRoot, type Asset } from "@creation-studio/core";
import { chopHits, cutHitToWav, cutToWav, DEFAULTS, guessType, processSample, Recipe, slices, toWav } from "../../../packages/edit/src/index.ts"; // relative: in a worktree the package name resolves to the main checkout
import { Hono } from "hono";
import { z, ZodError } from "zod";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/** A pad sample is a short sound; longer files are refused with a hint to cut them first. */
export const MAX_SAMPLE_SECONDS = 180;
const PREVIEW_TTL_MS = 10 * 60 * 1000;

const tmpDir = () => {
  const d = path.join(dataDir, "tmp");
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const kitsDir = path.join(repoRoot, "apps/web/public/kits");
const KIT = /^kit:([\w.-]+)\/([\w.-]+)$/;
const AssetId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, "That is not an asset id.");

export const sampleRoutes = new Hono();

/** The reference the page stores on a pad for an asset this module made. */
const refOf = (a: Asset, provider: string, extra: Record<string, unknown> = {}) => ({ id: a.id, provider, licence: (a.meta.licence as string | undefined) ?? undefined, ...extra });

async function saveWav(file: string, n: { source: "upload" | "slice" | "process"; model: string; title: string; prompt: string; parentId?: string | null; meta?: Record<string, unknown> }) {
  return addAsset({ source: n.source, model: n.model, kind: "derived", title: n.title, prompt: n.prompt, audio: fs.readFileSync(file), ext: "wav", mime: "audio/wav", parentId: n.parentId ?? null, meta: n.meta ?? {} });
}

/** A short random name for a temporary file. */
const scratch = (ext: string) => path.join(tmpDir(), `${crypto.randomBytes(6).toString("hex")}.${ext}`);

// ---------- upload ----------

sampleRoutes.post("/upload", async (c) => {
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES) return c.json({ error: `That file is over ${MAX_UPLOAD_BYTES / 1048576} MB. Cut it shorter first.` }, 413);
  const bytes = Buffer.from(await c.req.arrayBuffer());
  if (bytes.length === 0) return c.json({ error: "The file is empty." }, 400);
  if (bytes.length > MAX_UPLOAD_BYTES) return c.json({ error: `That file is over ${MAX_UPLOAD_BYTES / 1048576} MB. Cut it shorter first.` }, 413);
  let filename = "upload";
  try {
    filename = decodeURIComponent(c.req.header("x-filename") ?? "upload");
  } catch {
    /* keep the default */
  }
  filename = path.basename(filename).slice(0, 120) || "upload";
  const guess = /\.([A-Za-z0-9]{1,5})$/.exec(filename)?.[1]?.toLowerCase() ?? "bin";
  const input = scratch(guess);
  const output = scratch("wav");
  try {
    fs.writeFileSync(input, bytes);
    const info = await probe(input).catch(() => undefined);
    if (info === undefined || !(info.duration > 0) || info.channels < 1) return c.json({ error: "That file is not audio that can be read. Try a WAV, MP3, FLAC or OGG file." }, 415);
    if (info.duration > MAX_SAMPLE_SECONDS) return c.json({ error: `That sound is ${Math.round(info.duration)} seconds long. A pad sample should be short: cut it under ${MAX_SAMPLE_SECONDS} seconds first.` }, 413);
    await toWav(input, output);
    const asset = await saveWav(output, { source: "upload", model: "upload", title: filename, prompt: `Uploaded sample ${filename}`, meta: { upload: { filename, bytes: bytes.length, source: info } } });
    return c.json({ asset, ref: refOf(asset, "upload", { licence: "yours" }) }, 201);
  } catch (e) {
    return c.json({ error: `That file could not be converted: ${(e as Error).message.slice(0, 200)}` }, 415);
  } finally {
    fs.rmSync(input, { force: true });
    fs.rmSync(output, { force: true });
  }
});

// ---------- slices ----------

const SliceBody = z.object({ grid: z.enum(["beat", "1/16"]).default("beat"), max: z.number().int().min(1).max(32).default(16) });

/** Cut a take on its measured beat grid into library assets. `beat` is one slice per beat, `1/16` four per beat. */
sampleRoutes.post("/:id/slices", async (c) => {
  const id = AssetId.parse(c.req.param("id"));
  const take = getAsset(id);
  if (take === null) return c.json({ error: `There is no take ${id}.` }, 404);
  const body = SliceBody.parse(await c.req.json().catch(() => ({})));
  const cut = await slices(id, { everyBeats: 1, subdivide: body.grid === "1/16" ? 4 : 1, max: body.max });
  const made: Asset[] = [];
  for (const s of cut.slices) {
    const out = scratch("wav");
    try {
      await cutToWav(assetPath(take), s.start, s.end, out);
      made.push(await saveWav(out, { source: "slice", model: "slice", title: `${take.title} · slice ${s.index + 1}`, prompt: `Slice ${s.index + 1} of ${take.title} (${s.start.toFixed(3)} to ${s.end.toFixed(3)} s, ${body.grid})`, parentId: id, meta: { slice: { index: s.index, start: s.start, end: s.end, grid: body.grid, parentAsset: id }, licence: take.meta.licence } }));
    } finally {
      fs.rmSync(out, { force: true });
    }
  }
  return c.json({ bpm: cut.bpm, assets: made, refs: made.map((a) => refOf(a, "slice", { parentAsset: id })) }, 201);
});

// ---------- chop a file of one-shots into hits ----------

/** Decoding a file for the chop holds it in memory as floats (4 bytes a sample at 48 kHz); a file over this is refused with a hint. */
export const MAX_CHOP_SECONDS = 300;
const ChopBody = z.object({ thresholdDb: z.number().min(-90).max(-10).optional(), minGapMs: z.number().min(10).max(2000).optional(), max: z.number().int().min(1).max(128).optional() });

/** The options as stored on a hit, with the defaults filled in, so "the same options" is a comparison and not a guess. */
const chopOptions = (b: z.infer<typeof ChopBody>) => ({ thresholdDb: b.thresholdDb ?? DEFAULTS.thresholdDb, minGapMs: b.minGapMs ?? DEFAULTS.minGapMs, max: b.max ?? DEFAULTS.max });
type Chopped = { index: number; start: number; end: number; guess: string; confidence: number; options: ReturnType<typeof chopOptions> };
const chopOf = (a: Asset): Chopped | undefined => (a.meta.chop as Chopped | undefined) ?? undefined;

/**
 * Chop a long file of one-shots (a free drum kit as one mp3) into hits: each is a library asset (a 48 kHz WAV with 2 ms fades; model "chop", parent the
 * file, `meta.chop` = its index, window, type guess and the options). The same asset chopped again with the same options returns the hits it already
 * has, never duplicates. The type is a guess; the page lets the user correct it (`PATCH /api/assets/:id`). Nothing spends.
 */
sampleRoutes.post("/:id/chop", async (c) => {
  const id = AssetId.parse(c.req.param("id"));
  const take = getAsset(id);
  if (take === null) return c.json({ error: `There is no sound ${id}.` }, 404);
  if (!take.mime.startsWith("audio/")) return c.json({ error: "That asset is not audio." }, 415);
  if ((take.duration ?? 0) > MAX_CHOP_SECONDS) return c.json({ error: `That file is ${Math.round(take.duration ?? 0)} seconds long. Chop works on files up to ${MAX_CHOP_SECONDS} seconds: cut it first.` }, 413);
  const options = chopOptions(ChopBody.parse(await c.req.json().catch(() => ({}))));
  const same = (a: Asset) => {
    const ch = chopOf(a);
    return a.parentId === id && ch !== undefined && ch.options?.thresholdDb === options.thresholdDb && ch.options.minGapMs === options.minGapMs && ch.options.max === options.max;
  };
  const answer = (assets: Asset[], reused: boolean) => ({ assets, refs: assets.map((a) => refOf(a, "chop", { parentAsset: id })), guesses: assets.map((a) => ({ type: chopOf(a)?.guess ?? "other", confidence: chopOf(a)?.confidence ?? 0, ...(typeof a.meta.hitType === "string" ? { chosen: a.meta.hitType } : {}) })), reused });
  const existing = listAssets({ model: "chop", limit: 2000 }).filter(same).sort((a, b) => chopOf(a)!.index - chopOf(b)!.index);
  if (existing.length > 0) return c.json(answer(existing, true));
  let hits;
  try {
    hits = await chopHits(assetPath(take), options);
  } catch (e) {
    return c.json({ error: `That file could not be chopped: ${(e as Error).message.slice(0, 200)}` }, 415);
  }
  if (hits.length === 0) return c.json({ error: "No hits found. Try a quieter threshold (for example -50 dB) or a shorter gap." }, 422);
  const made: Asset[] = [];
  const licence = (take.meta.licence as string | undefined) ?? "unknown";
  const base = take.title.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  for (const h of hits) {
    const g = guessType(h.features);
    const out = scratch("wav");
    try {
      await cutHitToWav(assetPath(take), h.start, h.end, out);
      const chop: Chopped & { peakDb: number; parentAsset: string } = { index: h.index, start: h.start, end: h.end, guess: g.type, confidence: g.confidence, options, peakDb: h.peakDb, parentAsset: id };
      made.push(await saveWav(out, { source: "slice", model: "chop", title: `${base} · hit ${h.index + 1} (${g.type}?)`, prompt: `Hit ${h.index + 1} of ${take.title} (${h.start.toFixed(3)} to ${h.end.toFixed(3)} s), guessed ${g.type}`, parentId: id, meta: { chop, licence } }));
    } finally {
      fs.rmSync(out, { force: true });
    }
  }
  return c.json(answer(made, false), 201);
});

// ---------- convert a take to WAV ----------

/** The engine decodes WAV only: give back a WAV asset for any take (the asset itself if it is one). */
export type WavAnswer = { status: 200 | 201 | 404 | 415; error?: string; asset?: Asset; ref?: ReturnType<typeof refOf> };

/** A WAV asset for any audio take (the asset itself if it is one): what POST /:id/wav answers, shared with the song export. */
export async function ensureWav(id: string): Promise<WavAnswer> {
  const a = getAsset(id);
  if (a === null) return { status: 404, error: `There is no asset ${id}.` };
  if (!a.mime.startsWith("audio/")) return { status: 415, error: "That asset is not audio." };
  if (a.mime === "audio/wav" || a.mime === "audio/x-wav") return { status: 200, asset: a, ref: refOf(a, a.model) };
  const existing = listAssets({ model: "wav", limit: 200 }).find((x) => x.parentId === id);
  if (existing !== undefined) return { status: 200, asset: existing, ref: refOf(existing, "wav", { parentAsset: id }) };
  const out = scratch("wav");
  try {
    await toWav(assetPath(a), out);
    const made = await saveWav(out, { source: "process", model: "wav", title: `${a.title} · wav`, prompt: `WAV copy of ${a.title}`, parentId: id, meta: { parentAsset: id } });
    return { status: 201, asset: made, ref: refOf(made, "wav", { parentAsset: id }) };
  } finally {
    fs.rmSync(out, { force: true });
  }
}

sampleRoutes.post("/:id/wav", async (c) => {
  const r = await ensureWav(AssetId.parse(c.req.param("id")));
  if (r.error !== undefined) return c.json({ error: r.error }, r.status as 404 | 415);
  return c.json({ asset: r.asset, ref: r.ref }, r.status as 200 | 201);
});

// ---------- magic ----------

/**
 * `title` names the asset that `save: true` makes (the Forge names a chunk "Take · 1/16 @ 2.340 s"; the default is "<source> · magic"), and `meta`
 * adds provenance to it (the Forge records the window it cut). A trim to an exact window is an ordinary `trim` step (fractions of the length the
 * steps before it leave), so no second way to say seconds is needed: the page measures the processed preview and divides.
 */
const ProcessBody = z.object({ source: z.string().min(1).max(160), recipe: Recipe, save: z.boolean().default(false), title: z.string().trim().min(1).max(160).optional(), meta: z.record(z.unknown()).optional() });

/** The file, title and licence of a processing source: a library asset, or a built-in kit sound. */
function sourceOf(source: string): { file: string; title: string; licence: string | undefined; id: string } | undefined {
  const kit = KIT.exec(source);
  if (kit !== null) {
    const file = path.join(kitsDir, kit[1]!, `${kit[2]}.wav`);
    return fs.existsSync(file) ? { file, title: kit[2]!, licence: "LicenseRef-Creation-Studio-Original", id: source } : undefined;
  }
  const a = AssetId.safeParse(source).success ? getAsset(source) : null;
  return a === null ? undefined : { file: assetPath(a), title: a.title, licence: a.meta.licence as string | undefined, id: a.id };
}

/** Remove preview files older than their time to live. */
function sweepPreviews(now = Date.now()) {
  const dir = tmpDir();
  for (const f of fs.readdirSync(dir)) {
    if (!f.startsWith("preview-")) continue;
    const p = path.join(dir, f);
    if (now - fs.statSync(p).mtimeMs > PREVIEW_TTL_MS) fs.rmSync(p, { force: true });
  }
}

/**
 * Run a recipe on a sound. `save: false` writes a preview file (served at /api/samples/preview/<name>, deleted
 * after 10 minutes); `save: true` stores a new library asset whose parent is the source, and returns the
 * reference to put on the pad.
 */
sampleRoutes.post("/process", async (c) => {
  const body = ProcessBody.parse(await c.req.json());
  const src = sourceOf(body.source);
  if (src === undefined) return c.json({ error: `There is no sound ${body.source}.` }, 404);
  sweepPreviews();
  if (!body.save) {
    const name = `preview-${crypto.createHash("sha1").update(JSON.stringify([src.id, body.recipe])).digest("hex").slice(0, 16)}.wav`;
    const file = path.join(tmpDir(), name);
    const made = await processSample(src.file, body.recipe, file);
    const now = new Date();
    fs.utimesSync(file, now, now);
    return c.json({ url: `/api/samples/preview/${name}`, seconds: made.seconds });
  }
  const out = scratch("wav");
  try {
    const made = await processSample(src.file, body.recipe, out);
    const parentId = KIT.test(src.id) ? null : src.id;
    const asset = await saveWav(out, { source: "process", model: "magic", title: body.title ?? `${src.title} · magic`, prompt: `Processed ${src.id}: ${JSON.stringify(body.recipe)}`, parentId, meta: { ...(body.meta ?? {}), recipe: body.recipe, parentAsset: src.id, licence: src.licence } });
    return c.json({ asset, ref: { id: asset.id, provider: "magic", licence: src.licence, parentAsset: src.id }, seconds: made.seconds }, 201);
  } finally {
    fs.rmSync(out, { force: true });
  }
});

sampleRoutes.get("/preview/:name", (c) => {
  const name = path.basename(c.req.param("name"));
  if (!/^preview-[0-9a-f]{16}\.wav$/.test(name)) return c.json({ error: "Not found" }, 404);
  const file = path.join(tmpDir(), name);
  if (!fs.existsSync(file)) return c.json({ error: "That preview has expired. Preview again." }, 404);
  if (Date.now() - fs.statSync(file).mtimeMs > PREVIEW_TTL_MS) {
    fs.rmSync(file, { force: true });
    return c.json({ error: "That preview has expired. Preview again." }, 404);
  }
  return new Response(fs.createReadStream(file) as never, { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
});

sampleRoutes.onError((err, c) => (err instanceof ZodError ? c.json({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 422) : c.json({ error: err.message }, 400)));
