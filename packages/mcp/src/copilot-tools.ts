import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerCopilotTools(server: McpServer, { json }: { json: (data: unknown) => { content: { type: "text"; text: string }[] } }) {
  server.registerTool("copilot_propose", {
    description: "Propose routing and cable edits in plain words using the local model. Validated preview only; never applies. Free.",
    inputSchema: { id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/), request: z.string().trim().min(1).max(1200) },
  }, async ({ id, request }) => {
    const { getSong, propose } = await import("@creation-studio/synth/node");
    const { localChat } = await import("@creation-studio/core");
    const song = getSong(id);
    return json({ ...await propose(song, request, localChat), baseRevision: song.revision });
  });
}
