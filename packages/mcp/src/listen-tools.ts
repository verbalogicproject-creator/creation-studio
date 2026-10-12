// listen_take and spectrogram: the measured listening report of a take, a file or a Synth song. Free and local.
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { assetPath, dataDir, getAsset } from "@creation-studio/core";
import { diffToText, listen, listenDiffOf, listenRegion, regionToText, spectrogram, toText, TEXT_COLUMNS, type ListenInput } from "@creation-studio/analysis";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

function inputOf(id?: string, file?: string, fromBar?: number, toBar?: number): ListenInput {
  if (id && /^song-/.test(id)) return { song: id, ...(fromBar ? { fromBar } : {}), ...(toBar ? { toBar } : {}) };
  if (id) { if (!getAsset(id)) throw new Error(`No take ${id}`); return { asset: id }; }
  if (file) return { file };
  throw new Error("Give an id (a take or a song-…) or a path.");
}

/** One reference for diff: a song id, a take id, or an audio path. */
function refInput(ref: string): ListenInput {
  if (/^song-/.test(ref)) return { song: ref };
  if (getAsset(ref)) return { asset: ref };
  if (fs.existsSync(ref)) return { file: ref };
  throw new Error(`No take, song or file "${ref}".`);
}

export function registerListenTools(server: McpServer) {
  server.registerTool(
    "listen_take",
    {
      description: "Hear a take, an audio file or a Synth song as measured numbers (schema listen.report/v1): duration, LUFS-I, LRA, true peak, crest, tempo and key with confidence, clipping/DC/tail/mono flags, and with detail 'bars' (default) a per-bar timeline (short-term and momentary LUFS, spectral centroid, flatness, rolloff, flux, band energies in dB, crest, onset count and density, timing against the 1/16 grid, swing, chord with confidence, key over 8 bars, which earlier bar it repeats) with events such as 'drop at 32.0 s, +8 LU', 'the drop', 'breakdown' and 'kick and bass overlap in the sub'. Every number is measured by DSP and ffmpeg, never judged by a model; units are in the field names and the units map. text:true returns a compact fixed-column form. Free.",
      inputSchema: {
        id: z.string().optional().describe("A take id, or a song id (song-…, rendered locally first)"),
        path: z.string().optional().describe("An audio file path, when there is no id"),
        detail: z.enum(["summary", "bars"]).default("bars"),
        text: z.boolean().default(false).describe("Return the compact text form instead of JSON"),
        columns: z.array(z.string()).optional().describe(`With text: the columns to show, in order (${TEXT_COLUMNS.join(", ")})`),
        fromBar: z.number().int().min(1).optional().describe("A song: first bar (1-based)"),
        toBar: z.number().int().min(1).optional().describe("A song: last bar, inclusive"),
      },
    },
    async ({ id, path: file, detail, text: asText, columns, fromBar, toBar }) => {
      const report = await listen(inputOf(id, file, fromBar, toBar), { detail });
      return text(asText ? toText(report, { columns }) : JSON.stringify(report, null, 2));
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

  server.registerTool(
    "listen_diff",
    {
      description: "Listen to two takes, files or Synth songs and diff them bar by bar (schema listen.diff/v1): the change of the summary numbers (b minus a), every bar's changed metrics (level, band energies, crest, onset density, brightness, swing, timing, chord, key) and the ten biggest changes ranked by how far each is from a change worth a look. Use it for a take against its retake, or a render before and after an edit. Every number is a difference of measured numbers, never judged by a model. A song id (song-…) is rendered locally first. Free.",
      inputSchema: {
        a: z.string().describe("A take id, a song id (song-…) or an audio file path"),
        b: z.string().describe("The same, to compare with"),
        text: z.boolean().default(false).describe("Return a few lines for a small model instead of JSON"),
      },
    },
    async ({ a, b, text: asText }) => {
      const { diff } = await listenDiffOf(refInput(a), refInput(b));
      return text(asText ? diffToText(diff) : JSON.stringify(diff, null, 2));
    },
  );

  server.registerTool(
    "listen_region",
    {
      description: "Render bars fromBar..toBar of a Synth song locally and return { measured, intended } (schema listen.region/v1): measured is the listening report of just those bars (loudness, bands, onsets, timing, swing, chords, key, repeats, events), intended is inspect_region's written view of the same bars (notes per channel, the playing patterns) plus a per-bar table of each channel's notes, pitch names and the chord they spell. Compare what was written with what sounds. The numbers are measured by DSP and the render is local; nothing is generated or judged. Free.",
      inputSchema: {
        id: z.string().describe("A song id (song-…)"),
        fromBar: z.number().int().min(1).describe("First bar (1-based)"),
        toBar: z.number().int().min(1).describe("Last bar, inclusive"),
        text: z.boolean().default(false).describe("Return the compact text form (measured columns, then one line per written bar) instead of JSON"),
        columns: z.array(z.string()).optional().describe("With text: the columns to show, in order"),
      },
    },
    async ({ id, fromBar, toBar, text: asText, columns }) => {
      const r = await listenRegion(id, fromBar, toBar);
      return text(asText ? regionToText(r, { columns }) : JSON.stringify(r, null, 2));
    },
  );
}
