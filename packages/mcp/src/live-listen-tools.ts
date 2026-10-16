// SPDX-License-Identifier: Apache-2.0
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DeskRequest } from "./desk-tools.ts";

const confidence = z.number().finite().min(0).max(1);
const finite = z.number().finite();
export const LiveSnapshot = z.object({
  schema: z.literal("listen.live/v1"), source: z.enum(["track", "master", "microphone"]), status: z.enum(["off", "permission", "starting", "running", "error"]),
  stale: z.boolean(), receivedAt: finite.nullable(),
  provenance: z.object({ tool: z.literal("AL3 TypeScript DSP"), licence: z.literal("Apache-2.0"), weights: z.null() }).strict(),
  readings: z.object({
    schema: z.literal("listen.live/v1"), sampleRate: finite.positive(), seconds: finite.min(0),
    pitch: z.object({ hz: finite.positive(), note: z.string(), midi: z.number().int(), cents: finite, confidence }).strict().nullable(),
    loudness: z.object({ momentaryLufs: finite.nullable(), shortTermLufs: finite.nullable(), integratedLufs: finite.nullable() }).strict(),
    onsetStrength: finite.min(0), tempo: z.object({ bpm: finite.positive().nullable(), confidence, locked: z.boolean() }).strict(),
  }).strict().nullable(),
}).strict();

export function registerLiveListenTools(server: McpServer, request: DeskRequest) {
  server.registerTool("listen_live", {
    description: "Read the current Ears DSP measurements as JSON: pitch and cents, R128 momentary, short-term and gated integrated LUFS, onset strength and following tempo with confidence and lock. Ears can listen to the selected track, the master, or a microphone. Never audio. Never starts listening or opens a microphone. The user opens Ears first. Free, local, requires Allow agent control.",
    inputSchema: {}, outputSchema: LiveSnapshot.shape,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => {
    const response = await request("listen.live", {});
    try {
      const envelope = JSON.parse(response.text);
      if (!response.ok || envelope.ok === false) throw new Error(envelope.error ?? response.text);
      const data = LiveSnapshot.parse(envelope.result);
      return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
    } catch (e) { return { content: [{ type: "text" as const, text: e instanceof Error ? e.message : response.text }], isError: true }; }
  });
}
