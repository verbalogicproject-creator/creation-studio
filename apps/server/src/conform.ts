// DSP-measured tempo admission and an offline, seam-safe conform for playlist audio. The page alone
// swaps the returned asset into its song command, so this route never edits a song.
import fs from "node:fs";
import { Hono } from "hono";
import { z, ZodError } from "zod";
import { addAsset, getAsset } from "@creation-studio/core";
import { analyseTempo } from "@creation-studio/analysis";
import { AssetRef, encodeWav } from "@creation-studio/synth";
import { conformOracle, decodeOracleWav, oracleMono } from "@creation-studio/synth/node";
import { MAX_CHOP_SECONDS, sampleSource } from "./samples.ts";

const AssetId = z.string().min(1).max(80);
const MeasureBody = z.object({ asset: AssetId }).strict();
const ConformBody = MeasureBody.extend({
  bpm: z.number().finite().min(20).max(400),
  lengthBeats: z.number().finite().min(1 / 960).max(100_000),
  loop: z.boolean(),
}).strict();
const MIN_TEMPO_CONFIDENCE = 0.5;

type Measurement = { bpm: number | null; confidence: number; duration: number };
/** Too long to decode in one request (the chop's ceiling: the whole file is held as floats). */
class TooLong extends Error {}
const tooLong = () => new TooLong(`Tempo measuring and baking take files up to ${MAX_CHOP_SECONDS / 60} minutes. Cut the file shorter first.`);

function measure(asset: string): { source: NonNullable<ReturnType<typeof sampleSource>>; value: Measurement } {
  const source = sampleSource(asset);
  if (source === undefined) throw new Error("This sample is no longer available.");
  // Refuse before decoding: 32-bit stereo at 96 kHz is the largest common WAV, so a file over that many bytes is too long.
  if (fs.statSync(source.file).size > MAX_CHOP_SECONDS * 96_000 * 2 * 4 + 1024) throw tooLong();
  const decoded = decodeOracleWav(fs.readFileSync(source.file));
  if (!(decoded.rate > 0) || !decoded.channels[0]?.length) throw new Error("This sample has no playable audio.");
  if (decoded.channels[0].length / decoded.rate > MAX_CHOP_SECONDS) throw tooLong();
  const tempo = analyseTempo(oracleMono(decoded), decoded.rate);
  return {
    source,
    value: {
      bpm: tempo.confidence >= MIN_TEMPO_CONFIDENCE && tempo.bpm > 0 ? tempo.bpm : null,
      confidence: tempo.confidence,
      duration: decoded.channels[0]!.length / decoded.rate,
    },
  };
}

/** Give an exact loop enough continuation for Oracle's crossfade without changing its requested beat length. */
function withLoopTail(bytes: Uint8Array): Uint8Array {
  const decoded = decodeOracleWav(bytes), frames = decoded.channels[0]?.length ?? 0;
  if (!(frames > 0)) throw new Error("This sample has no playable audio.");
  const tail = Math.min(frames, Math.max(2, Math.ceil(decoded.rate * 0.03)));
  const channels = decoded.channels.map((channel) => {
    const extended = new Float32Array(channel.length + tail);
    extended.set(channel);
    extended.set(channel.subarray(0, tail), channel.length);
    return extended;
  });
  return encodeWav(channels, decoded.rate, { format: "s24" });
}

function assetRef(asset: NonNullable<ReturnType<typeof getAsset>>, parent: string) {
  return AssetRef.parse({
    id: asset.id,
    ...(typeof asset.meta.contentHash === "string" ? { hash: asset.meta.contentHash } : {}),
    provider: "tempo-conform", model: asset.model,
    ...(typeof asset.meta.licence === "string" ? { licence: asset.meta.licence } : {}),
    parentAsset: parent,
    sensitive: asset.meta.sensitive === true,
  });
}

export const conformRoutes = new Hono();

conformRoutes.get("/", (c) => c.json({ error: "Tempo conform changes the library, so it only answers POST." }, 405));
conformRoutes.get("/measure", (c) => c.json({ error: "Tempo measurement is requested with POST." }, 405));

/** The Browser's preflight: DSP only, so ambiguous one-shots stay at their natural speed. */
conformRoutes.post("/measure", async (c) => {
  const body = MeasureBody.parse(await c.req.json());
  return c.json(measure(body.asset).value);
});

/** Bake a measured audio pattern to its current song tempo. A GET must never create this derived asset. */
conformRoutes.post("/", async (c) => {
  const body = ConformBody.parse(await c.req.json());
  const parent = getAsset(body.asset);
  if (parent === null) return c.json({ error: "This audio asset is no longer in the library." }, 404);
  const measured = measure(body.asset);
  if (measured.value.bpm === null) return c.json({ error: "Bake to tempo needs a clip with a measured tempo." }, 422);
  const sourceBpm = measured.value.bpm;
  const gate = {
    bpm: sourceBpm,
    key: null,
    sourceBpm,
    semitones: 0,
    verdict: Math.abs(sourceBpm - body.bpm) < 1e-9 ? "ok" as const : "stretched" as const,
  };
  const input = fs.readFileSync(measured.source.file);
  const conformed = conformOracle(body.loop ? withLoopTail(input) : input, gate, {
    bpm: body.bpm,
    lengthBeats: body.lengthBeats,
    oneShot: !body.loop,
  });
  const baked = await addAsset({
    source: "process", model: "tempo-conform", kind: "derived",
    title: `${parent.title} · ${body.bpm.toFixed(1)} BPM`,
    prompt: `Tempo conform ${parent.id}: ${sourceBpm.toFixed(1)} BPM to ${body.bpm.toFixed(1)} BPM`,
    audio: Buffer.from(conformed.audio), ext: "wav", mime: "audio/wav", parentId: parent.id,
    meta: {
      tempoConform: { parentAsset: parent.id, sourceBpm, targetBpm: body.bpm, lengthBeats: conformed.lengthBeats, loop: body.loop },
      provenance: { engine: "Signalsmith Stretch", version: "1.3.2", licence: "MIT", processing: body.loop ? "Tempo conform with Oracle loop seam" : "Tempo conform" },
      ...(parent.meta.sensitive === true ? { sensitive: true } : {}),
    },
  });
  return c.json({ asset: assetRef(baked, parent.id), lengthBeats: conformed.lengthBeats, sourceBpm }, 201);
});

conformRoutes.onError((error, c) => c.json({ error: error.message }, error instanceof TooLong ? 413 : error instanceof ZodError || error instanceof SyntaxError ? 422 : 400));
