import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { identifyAudio } from "@creation-studio/analysis";

export function registerFingerprintTools(server: McpServer) {
  server.registerTool("identify_audio", {
    description: "Identify an audio file or asset in the local library/reference index (listen.identify/v1): exact duplicates and re-encodes via Chromaprint; excerpt:true also finds a 5–10 s excerpt by landmark hashes with source offset in seconds and confidence (aligned query-hash share, not a probability). Copy flags are fingerprint evidence, not a judgement of plagiarism. Index existing audio first with studio fingerprint --all; references use studio fingerprint <file> --reference. Free, local, no cloud call.",
    inputSchema: {
      id: z.string().optional().describe("An audio asset id (itself excluded)"),
      path: z.string().optional().describe("An audio file path"),
      excerpt: z.boolean().default(false).describe("Also query the landmark index for excerpts"),
    },
  }, async ({ id, path, excerpt }) => {
    if (Boolean(id) === Boolean(path)) throw new Error("Give exactly one audio asset id or path.");
    const report = await identifyAudio((id ?? path)!, { excerpt });
    return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }] };
  });
}
