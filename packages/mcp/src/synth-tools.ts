import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

type Helpers = {
  text: (value: string) => { content: { type: "text"; text: string }[] };
  json: (value: unknown) => { content: { type: "text"; text: string }[] };
};

export function registerSynthTools(server: McpServer, { json }: Helpers) {
  server.registerTool("command_schema", {
    description: "Discover all Synth command ops with descriptions and JSON schemas, or narrow to one op. Free.",
    inputSchema: { op: z.string().optional() },
  }, async ({ op }) => {
    const node = await import("@creation-studio/synth/node");
    return json({ commands: node.commandCatalog().filter((c) => !op || c.op === op), schema: node.commandSchema(op) });
  });
  server.registerTool("song_versions", {
    description: "List saved song revisions, newest first, with dates and labels. Free.",
    inputSchema: { id: z.string() },
  }, async ({ id }) => json((await import("@creation-studio/synth/node")).listVersions(id)));
  server.registerTool("save_version", {
    description: "Save the current song revision with a label. Free.",
    inputSchema: { id: z.string(), label: z.string() },
  }, async ({ id, label }) => {
    const node = await import("@creation-studio/synth/node");
    return json(node.saveVersion(node.getSong(id), label));
  });
  server.registerTool("restore_version", {
    description: "Restore a saved version as a new revision of the same song; return its id and revision. Free.",
    inputSchema: { id: z.string(), revision: z.number().int().min(0) },
  }, async ({ id, revision }) => {
    const song = (await import("@creation-studio/synth/node")).restoreVersion(id, revision);
    return json({ id: song.id, revision: song.revision });
  });
  server.registerTool("branch_song", {
    description: "Copy a saved revision into a new song, optionally with a title. Free.",
    inputSchema: { id: z.string(), revision: z.number().int().min(0), title: z.string().optional() },
  }, async ({ id, revision, title }) => {
    const song = (await import("@creation-studio/synth/node")).branchSong(id, revision, title, true);
    return json({ id: song.id, revision: song.revision });
  });
  server.registerTool("list_modules", {
    description: "List local Synth modules: id, name, category, version and licence. Free.",
    inputSchema: { category: z.enum(["instrument", "effect", "modulator", "utility"]).optional() },
  }, async ({ category }) => json((await import("@creation-studio/synth/node")).listModules().filter((m) => !category || m.category === category)));
  server.registerTool("module_spec", {
    description: "Inspect a module's parameters, capabilities, ports and cablable parameters. Free.",
    inputSchema: { id: z.string() },
  }, async ({ id }) => json((await import("@creation-studio/synth/node")).moduleInfo(id)));
  server.registerTool("export_song", {
    description: "Render a song locally and synchronously to WAV (default), MP3, stems or MIDI with sidecars and a release report (loudness, true peak, range against the chosen target: streaming -14 LUFS by default, club -8 LUFS, or a custom one). Bars count from 1; toBar is inclusive. Stem modes: tracks (editable with routing.json), groups (processed master inputs with a sum check), reference (approved master). Optional format (s16, s24, f32) and sampleRate (44100, 48000) for the WAV. Free.",
    inputSchema: {
      id: z.string(), wav: z.boolean().optional(), mp3: z.boolean().optional(), stems: z.boolean().optional(), stemMode: z.enum(["tracks", "groups", "reference"]).optional(), midi: z.boolean().optional(),
      fromBar: z.number().int().min(1).optional(), toBar: z.number().int().min(1).optional(), tailSeconds: z.number().min(0).optional(),
      format: z.enum(["s16", "s24", "f32"]).optional().describe("WAV sample format: s16 (16 bit, dithered), s24 (default) or f32 (32 bit float)"),
      sampleRate: z.union([z.literal(44100), z.literal(48000)]).optional().describe("44100 or 48000 (default 48000)"),
      target: z.union([z.enum(["streaming", "club"]), z.object({ lufs: z.number().min(-24).max(-4), truePeakDb: z.number().min(-3).max(0) })]).optional()
        .describe("The loudness the release report compares against: \"streaming\" (default, -14 LUFS / -1 dBTP), \"club\" (-8 LUFS / -0.5 dBTP, a starting point to confirm by ear) or {lufs -24..-4, truePeakDb -3..0}"),
    },
  }, async ({ id, ...options }) => {
    const node = await import("@creation-studio/synth/node");
    const { releaseReport } = await import("@creation-studio/analysis");
    return json(await node.exportSong(node.getSong(id), { ...options, releaseReport }));
  });
  server.registerTool("missing_media", {
    description: "List missing library sample ids referenced by a song or its project. Free.",
    inputSchema: { id: z.string() },
  }, async ({ id }) => json((await import("@creation-studio/synth/node")).missingProjectMedia(id)));
  server.registerTool("relink_media", {
    description: "Replace a song's missing library sample id with an available library sample id. Free.",
    inputSchema: { id: z.string(), from: z.string(), to: z.string() },
  }, async ({ id, from, to }) => json((await import("@creation-studio/synth/node")).relinkSong(id, from, to)));
}
