import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { factoryPresets, userPresets, listSounds } from "@creation-studio/synth/node";
const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
export function registerPresetTools(server: McpServer) {
  server.registerTool("list_module_presets", {
    description: "List factory and user presets for a module, factory first. Free and local. Apply a returned preset with apply_preset.",
    inputSchema: { module: z.string() },
  }, async ({ module }) => json({ presets: [...factoryPresets(module), ...userPresets(module)] }));
  server.registerTool("list_sounds", {
    description: "List factory and user instrument Sounds, optionally by module, factory first. Free and local. Apply a returned Sound with apply_sound.",
    inputSchema: { module: z.string().optional() },
  }, async ({ module }) => json({ sounds: listSounds(module) }));
}
