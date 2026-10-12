import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { registerFingerprintTools } from "../src/fingerprint-tools.ts";
const api = vi.hoisted(() => ({ identifyAudio: vi.fn(async () => ({ schema: "listen.identify/v1" })) }));
vi.mock("@creation-studio/analysis", () => api);
describe("identify_audio MCP", () => {
  it("is local/free, validates one input and passes excerpt mode through", async () => {
    const server = new McpServer({ name: "test", version: "1" });
    let handler: (a: never) => Promise<{ content: { text: string }[] }>;
    const register = vi.spyOn(server, "registerTool").mockImplementation(((_name, _config, callback) => { handler = callback; return {} as never; }) as never);
    registerFingerprintTools(server);
    expect(register.mock.calls[0][0]).toBe("identify_audio");
    expect(register.mock.calls[0][1].description).toContain("Free, local");
    const result = await handler!({ id: "take-a", excerpt: true } as never);
    expect(api.identifyAudio).toHaveBeenLastCalledWith("take-a", { excerpt: true });
    expect(JSON.parse(result.content[0].text).schema).toBe("listen.identify/v1");
    await handler!({ path: "/tmp/a.wav", excerpt: false } as never);
    expect(api.identifyAudio).toHaveBeenLastCalledWith("/tmp/a.wav", { excerpt: false });
    await expect(handler!({} as never)).rejects.toThrow(/exactly one/);
    await expect(handler!({ id: "a", path: "b" } as never)).rejects.toThrow(/exactly one/);
  });
});
