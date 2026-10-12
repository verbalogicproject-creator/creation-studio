import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { registerPresetTools } from "../src/preset-tools.ts";
import { readFileSync } from "node:fs";
/** The factory Sounds the index lists (never a pinned count: packs grow). */
const FACTORY_SOUNDS = (JSON.parse(readFileSync(new URL("../../../apps/web/public/sounds/index.json", import.meta.url), "utf8")) as { sounds: unknown[] }).sounds.length;
describe("preset MCP discovery", () => {
  it("registers two free tools naming their application commands", () => {
    const server = new McpServer({ name: "test", version: "1" });
    const spy = vi.spyOn(server, "registerTool"); registerPresetTools(server);
    expect(spy.mock.calls.map(([name]) => name)).toEqual(["list_module_presets", "list_sounds"]);
    expect(spy.mock.calls[0]![1].description).toMatch(/Free.*apply_preset/);
    expect(spy.mock.calls[1]![1].description).toMatch(/Free.*apply_sound/);
  });
  it("returns complete presets and filtered or all Sounds", async () => {
    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ content: { text: string }[] }>>();
    const server = { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) };
    registerPresetTools(server as unknown as McpServer);
    const call = async (name: string, args: Record<string, unknown>) => JSON.parse((await handlers.get(name)!(args)).content[0]!.text);
    expect((await call("list_module_presets", { module: "eq3" })).presets).toHaveLength(4);
    expect((await call("list_sounds", { module: "drumkit" })).sounds).toHaveLength(4);
    expect((await call("list_sounds", {})).sounds.filter((sound: { origin: string }) => sound.origin === "factory")).toHaveLength(FACTORY_SOUNDS);
  });
});
