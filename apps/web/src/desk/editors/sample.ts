import type { DragPayload } from "../registry.ts";
import type { PadSample } from "../../pages/Synth/drumkit.ts";
import { padSampleOfPack, takePackFile } from "../../pages/Synth/packs.ts";
import { libraryRows, needsWav, padSampleFor, type LibraryAsset } from "../../pages/Synth/picker.ts";
import { toWavAsset } from "../../pages/Synth/samplesApi.ts";

/** Same pack-use and WAV conversion paths as the phone pickers, with their attribution intact. */
export async function droppedSample(payload: Extract<DragPayload, { kind: "sample" | "pack-file" }>): Promise<PadSample> {
  if (payload.kind === "pack-file") {
    const used = await takePackFile(payload.pack, payload.path);
    return padSampleOfPack({ name: used.asset.title }, used.ref);
  }
  const response = await fetch(`/api/assets/${encodeURIComponent(payload.asset)}`);
  if (!response.ok) throw new Error("This sample was not found in the library.");
  const asset = await response.json() as LibraryAsset;
  const row = libraryRows([asset])[0];
  if (!row) throw new Error("This library item is not an audio sample.");
  return padSampleFor(row, needsWav(row) ? { id: (await toWavAsset(row.id)).asset.id } : {});
}
