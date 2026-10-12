// Separate process: synchronous engine rendering never holds up the HTTP event loop.
import fs from "node:fs";
import path from "node:path";
import { releaseReport } from "@creation-studio/analysis";
import { assetPath } from "@creation-studio/core";
import { sampleAssets, type Song } from "@creation-studio/synth";
import { builtinKitSample, exportSong, type ExportOptions } from "@creation-studio/synth/node";
import { ensureWav } from "./samples.ts";

process.once("message", async (message: { song: Song; options: ExportOptions; outDir: string }) => {
  try {
    const samples = new Map<string, Uint8Array>();
    for (const id of sampleAssets(message.song)) {
      if (builtinKitSample(id)) continue;
      const result = await ensureWav(id);
      if (!result.asset) throw new Error(`Sample ${id} could not be loaded. Locate it in Project, Missing media, then export again.`);
      samples.set(id, fs.readFileSync(assetPath(result.asset)));
    }
    const result = await exportSong(message.song, { ...message.options, outDir: message.outDir, resolveSample: (id) => samples.get(id), releaseReport, onProgress: (progress) => process.send?.({ progress }) });
    const files = result.files.map((f) => ({ name: path.relative(message.outDir, f.file).split(path.sep).join("/"), bytes: fs.statSync(f.file).size }));
    process.send?.({ files }, () => process.exit(0));
  } catch (e) {
    process.send?.({ error: e instanceof Error ? e.message : String(e) }, () => process.exit(1));
  }
});
