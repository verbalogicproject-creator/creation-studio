import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import { registerSynthTools } from "../src/synth-tools.ts";

const node = vi.hoisted(() => ({
  commandCatalog: vi.fn(() => [{ op: "set", description: "Set" }, { op: "add", description: "Add" }]),
  commandSchema: vi.fn(() => ({ type: "object" })), listVersions: vi.fn(() => []),
  getSong: vi.fn(() => ({ id: "song" })), saveVersion: vi.fn(() => ({ revision: 0 })),
  restoreVersion: vi.fn(() => ({ id: "song", revision: 2 })), branchSong: vi.fn(() => ({ id: "copy", revision: 0 })),
  listModules: vi.fn(() => [{ id: "comp", category: "effect" }, { id: "kick", category: "instrument" }]),
  moduleInfo: vi.fn(() => ({ id: "comp" })), exportSong: vi.fn(async () => ({ dir: "/tmp/render" })),
  missingProjectMedia: vi.fn(() => ["lost"]), relinkSong: vi.fn(() => ({ id: "song", revision: 3 })),
}));
vi.mock("@creation-studio/synth/node", () => node);
const names = ["command_schema", "song_versions", "save_version", "restore_version", "branch_song", "list_modules", "module_spec", "export_song", "missing_media", "relink_media"];

describe("Synth MCP registration", () => {
  it("registers all ten tools once on the real SDK and wires the entrypoint once", () => {
    const server = new McpServer({ name: "test", version: "1" });
    const spy = vi.spyOn(server, "registerTool");
    const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
    registerSynthTools(server, { text, json: (value) => text(JSON.stringify(value)) });
    expect(spy.mock.calls.map(([name]) => name).sort()).toEqual([...names].sort());
    for (const [, config] of spy.mock.calls) expect(config.description?.endsWith("Free.")).toBe(true);
    const entry = fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
    expect(entry.match(/registerSynthTools\(server, \{ text, json \}\)/g)).toHaveLength(1);
  });
  it("forwards each handler to the local functions with filtering and strict branching", async () => {
    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const configs = new Map<string, z.ZodRawShape>();
    const server = { registerTool: (name: string, config: { inputSchema: z.ZodRawShape }, handler: (args: Record<string, unknown>) => Promise<unknown>) => { handlers.set(name, handler); configs.set(name, config.inputSchema); } };
    registerSynthTools(server as unknown as McpServer, { text: vi.fn(), json: vi.fn((data) => data) as never });
    const call = (name: string, args: Record<string, unknown>) => handlers.get(name)!(z.object(configs.get(name)!).parse(args));
    expect(await call("command_schema", { op: "set" })).toEqual({ commands: [{ op: "set", description: "Set" }], schema: { type: "object" } });
    await call("song_versions", { id: "song" }); expect(node.listVersions).toHaveBeenCalledWith("song");
    await call("save_version", { id: "song", label: "Saved" }); expect(node.saveVersion).toHaveBeenCalledWith({ id: "song" }, "Saved");
    expect(await call("restore_version", { id: "song", revision: 0 })).toEqual({ id: "song", revision: 2 });
    await call("branch_song", { id: "song", revision: 0, title: "Copy" }); expect(node.branchSong).toHaveBeenCalledWith("song", 0, "Copy", true);
    expect(await call("list_modules", { category: "effect" })).toEqual([{ id: "comp", category: "effect" }]);
    await call("module_spec", { id: "comp" }); expect(node.moduleInfo).toHaveBeenCalledWith("comp");
    const options = { wav: false, midi: true, fromBar: 2, toBar: 4, tailSeconds: 0 };
    await call("export_song", { id: "song", ...options }); expect(node.exportSong).toHaveBeenCalledWith({ id: "song" }, options);
    await call("export_song", { id: "song" }); expect(node.exportSong).toHaveBeenLastCalledWith({ id: "song" }, {});
    await call("missing_media", { id: "song" }); expect(node.missingProjectMedia).toHaveBeenCalledWith("song");
    await call("relink_media", { id: "song", from: "lost", to: "found" }); expect(node.relinkSong).toHaveBeenCalledWith("song", "lost", "found");
    expect(() => call("branch_song", { id: "song", revision: -1 })).toThrow();
  });
});
