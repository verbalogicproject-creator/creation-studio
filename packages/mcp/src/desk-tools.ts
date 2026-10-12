import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SAG_ACT_ARGS, BRIDGE_ARGS, type BridgeVerb } from "../../../apps/server/src/bridge-verbs.ts";

export type DeskRequest = (verb: BridgeVerb, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
function deskReply(result: { ok: boolean; text: string }) {
  let refused = !result.ok;
  try { const data = JSON.parse(result.text); refused ||= data.ok === false || data.result?.ok === false; } catch { /* A bridge-off message is already marked by the request. */ }
  return { content: [{ type: "text" as const, text: result.text }], ...(refused ? { isError: true } : {}) };
}
/** Same strict argument schemas as the server, through its existing three locks. */
export function registerDeskTools(server: McpServer, request: DeskRequest) {
  const definitions = [
    { name: "desk_surface", verb: "ui.surface", description: "Declared desk controls joined to live identities, values and geometry. Free, local, requires Allow agent control.", schema: BRIDGE_ARGS["ui.surface"] },
    { name: "desk_find", verb: "ui.find", description: "Rank speakable words against desk commands and the current song's named module parameters. Ties are explicit. Free, local.", schema: BRIDGE_ARGS["ui.find"] },
    { name: "desk_open", verb: "ui.open", description: "Open and focus the window hosting an identity, then scroll its control into view. Free, local.", schema: BRIDGE_ARGS["ui.open"] },
    { name: "desk_act", verb: "ui.act", description: "Act on an explicit desk identity or unambiguous words: click, set in parameter units (one undo step), press/release a key or note, or a parameter menu item. Equal best word matches return candidates without acting. Returns a director journey for resolved actions. Free, local.", schema: BRIDGE_ARGS["ui.act"] },
  ] as const;
  for (const d of definitions) server.registerTool(d.name, { description: d.description, inputSchema: "shape" in d.schema ? d.schema.shape : SAG_ACT_ARGS.shape }, async (args: Record<string, unknown>) => {
    const checked = d.schema.parse(args);
    const result = await request(d.verb, checked);
    return deskReply(result);
  });
  server.registerTool("desk_report", { description: "The desk director's collaborative report, including action journeys and where they broke. Free, local, requires Allow agent control." }, async () => {
    const result = await request("ui.surface", { report: true });
    try { const data = JSON.parse(result.text); if (result.ok && data.ok !== false && typeof data.result === "string") return { content: [{ type: "text" as const, text: data.result }] }; } catch { /* Keep bridge failures in their original form. */ }
    return deskReply(result);
  });
}
