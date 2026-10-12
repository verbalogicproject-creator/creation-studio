import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { registerListenTools } from "../src/listen-tools.ts";

const al = vi.hoisted(() => ({
  listen: vi.fn(async () => ({ schema: "listen.report/v1" })), toText: vi.fn(() => "text"), spectrogram: vi.fn(),
  listenDiffOf: vi.fn(async () => ({ diff: { schema: "listen.diff/v1" } })), diffToText: vi.fn(() => "diff text"),
  listenRegion: vi.fn(async () => ({ schema: "listen.region/v1" })), regionToText: vi.fn(() => "region text"),
  TEXT_COLUMNS: ["t", "sub", "chord"],
}));
vi.mock("@creation-studio/analysis", () => al);
vi.mock("@creation-studio/core", () => ({ assetPath: vi.fn(), dataDir: "/tmp/x", getAsset: vi.fn((id: string) => (id === "take-1" ? { id } : undefined)) }));

function setup() {
  const server = new McpServer({ name: "test", version: "1" });
  const handlers = new Map<string, (a: never) => Promise<{ content: { text: string }[] }>>();
  const descriptions = new Map<string, string>();
  vi.spyOn(server, "registerTool").mockImplementation(((name: string, config: { description?: string }, handler: never) => { handlers.set(name, handler); descriptions.set(name, config.description ?? ""); return {} as never; }) as never);
  registerListenTools(server);
  return { handlers, descriptions };
}

describe("listen MCP tools (AL1)", () => {
  it("registers listen_diff and listen_region beside the AL0 tools, and says they are measured and free", () => {
    const { descriptions } = setup();
    expect([...descriptions.keys()].sort()).toEqual(["listen_diff", "listen_region", "listen_take", "spectrogram"]);
    for (const name of ["listen_diff", "listen_region"]) {
      expect(descriptions.get(name)).toMatch(/measured/);
      expect(descriptions.get(name)?.endsWith("Free.")).toBe(true);
    }
  });
  it("diffs a song against a take", async () => {
    const { handlers } = setup();
    const r = await handlers.get("listen_diff")!({ a: "song-a", b: "take-1", text: false } as never);
    expect(al.listenDiffOf).toHaveBeenCalledWith({ song: "song-a" }, { asset: "take-1" });
    expect(JSON.parse(r.content[0]!.text).schema).toBe("listen.diff/v1");
    expect((await handlers.get("listen_diff")!({ a: "song-a", b: "take-1", text: true } as never)).content[0]!.text).toBe("diff text");
  });
  it("listens to a region", async () => {
    const { handlers } = setup();
    await handlers.get("listen_region")!({ id: "song-a", fromBar: 3, toBar: 6, text: false } as never);
    expect(al.listenRegion).toHaveBeenCalledWith("song-a", 3, 6);
    expect((await handlers.get("listen_region")!({ id: "song-a", fromBar: 3, toBar: 6, text: true, columns: ["t"] } as never)).content[0]!.text).toBe("region text");
    expect(al.regionToText).toHaveBeenLastCalledWith(expect.anything(), { columns: ["t"] });
  });
});
