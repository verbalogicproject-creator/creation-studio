// listen_take and spectrogram: the measured listening report of a take, a file or a Synth song. Free and local.
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { assetPath, dataDir, getAsset } from "@creation-studio/core";
import { listen, spectrogram, toText, type ListenInput } from "@creation-studio/analysis";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

function inputOf(id?: string, file?: string, fromBar?: number, toBar?: number): ListenInput {
  if (id && /^song-/.test(id)) return { song: id, ...(fromBar ? { fromBar } : {}), ...(toBar ? { toBar } : {}) };
  if (id) { if (!getAsset(id)) throw new Error(`No take ${id}`); return { asset: id }; }
  if (file) return { file };
  throw new Error("Give an id (a take or a song-…) or a path.");
}

export function registerListenTools(server: McpServer) {
  server.registerTool(
    "listen_take",
    {
      description: "Hear a take, an audio file or a Synth song as measured numbers (schema listen.report/v1): duration, LUFS-I, LRA, true peak, crest, tempo and key with confidence, clipping/DC/tail/mono flags, and with detail 'bars' (default) a per-bar timeline (short-term and momentary LUFS, spectral centroid, flatness, rolloff, flux) with events such as 'drop at 32.0 s, +8 LU'. Every number is measured by DSP and ffmpeg, never judged by a model; units are in the field names and the units map. text:true returns a compact fixed-column form. Free.",
      inputSchema: {
        id: z.string().optional().describe("A take id, or a song id (song-…, rendered locally first)"),
        path: z.string().optional().describe("An audio file path, when there is no id"),
        detail: z.enum(["summary", "bars"]).default("bars"),
        text: z.boolean().default(false).describe("Return the compact text form instead of JSON"),
        fromBar: z.number().int().min(1).optional().describe("A song: first bar (1-based)"),
        toBar: z.number().int().min(1).optional().describe("A song: last bar, inclusive"),
      },
    },
    async ({ id, path: file, detail, text: asText, fromBar, toBar }) => {
      const report = await listen(inputOf(id, file, fromBar, toBar), { detail });
      return text(asText ? toText(report) : JSON.stringify(report, null, 2));
    },
  );

  server.registerTool(
    "spectrogram",
    {
      description: "Write a spectrogram PNG of a take or audio file and return its path (kind 'spectrum' is ffmpeg showspectrumpic over the whole file; 'cqt' is a constant-Q note-axis snapshot from the middle). The picture is a measurement, not a judgement. Free.",
      inputSchema: {
        id: z.string().optional().describe("A take id"),
        path: z.string().optional().describe("An audio file path, when there is no id"),
        kind: z.enum(["spectrum", "cqt"]).default("spectrum"),
      },
    },
    async ({ id, path: file, kind }) => {
      let src = file;
      if (id) { const a = getAsset(id); if (!a) throw new Error(`No take ${id}`); src = assetPath(a); }
      if (!src || !fs.existsSync(src)) throw new Error("Give a take id or an existing audio path.");
      const dir = path.join(dataDir, "renders", "listen");
      const out = path.join(dir, `${id ?? path.basename(src, path.extname(src))}-${kind}.png`);
      return text(await spectrogram(src, out, kind));
    },
  );
}
