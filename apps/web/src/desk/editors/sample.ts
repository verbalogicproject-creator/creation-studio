import type { DragPayload } from "../registry.ts";
import type { PadSample } from "../../pages/Synth/drumkit.ts";
import { padSampleOfPack, takePackFile } from "../../pages/Synth/packs.ts";
import { libraryRows, needsWav, padSampleFor, type LibraryAsset } from "../../pages/Synth/picker.ts";
import { toWavAsset } from "../../pages/Synth/samplesApi.ts";
import type { DroppedSample } from "./drops.ts";

type TempoMeasurement = { bpm: number | null; confidence: number; duration: number };

async function measureTempo(asset: string): Promise<TempoMeasurement> {
  const response = await fetch("/api/conform/measure", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ asset }),
  });
  const body = await response.json() as TempoMeasurement & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "The sample tempo could not be measured.");
  return body;
}

function withMeasurement(sample: { asset: { id: string; provider?: string; licence?: string; model?: string; parentAsset?: string; credit?: string }; name?: string }, measured: TempoMeasurement): DroppedSample {
  return {
    ...sample,
    duration: measured.duration,
    ...(measured.bpm === null ? {} : { tempo: { bpm: measured.bpm, confidence: measured.confidence } }),
  };
}

/** Same pack-use and WAV conversion paths as the phone pickers, with their attribution intact. */
export async function droppedSample(payload: Extract<DragPayload, { kind: "sample" | "pack-file" }>): Promise<DroppedSample> {
  if (payload.kind === "pack-file") {
    const used = await takePackFile(payload.pack, payload.path);
    const sample = padSampleOfPack({ name: used.asset.title }, used.ref);
    return withMeasurement(sample, await measureTempo(sample.asset.id));
  }
  if (payload.asset.startsWith("kit:")) {
    const name = payload.asset.split("/").at(-1)?.replaceAll("-", " ") ?? "Kit sample";
    const sample: PadSample = { asset: { id: payload.asset, provider: "kit", licence: "LicenseRef-Creation-Studio-Original" }, name };
    return withMeasurement(sample, await measureTempo(sample.asset.id));
  }
  const response = await fetch(`/api/assets/${encodeURIComponent(payload.asset)}`);
  if (!response.ok) throw new Error("This sample was not found in the library.");
  const asset = await response.json() as LibraryAsset;
  const row = libraryRows([asset])[0];
  if (!row) throw new Error("This library item is not an audio sample.");
  const sample = padSampleFor(row, needsWav(row) ? { id: (await toWavAsset(row.id)).asset.id } : {});
  return withMeasurement(sample, await measureTempo(sample.asset.id));
}
