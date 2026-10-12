import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { registerCopilotTools } from "../src/copilot-tools.ts";
const mocks = vi.hoisted(() => ({ getSong: vi.fn(() => ({ id: "song", revision: 3 })), propose: vi.fn(async () => ({ commands: [], explanation: "Preview" })), localChat: vi.fn(), applyToSong: vi.fn() }));
vi.mock("@creation-studio/synth/node", () => ({ getSong: mocks.getSong, propose: mocks.propose, applyToSong: mocks.applyToSong }));
vi.mock("@creation-studio/core", () => ({ localChat: mocks.localChat }));
describe("Copilot MCP", () => {
  it("registers a proposal-only tool and uses the injected local chat", async () => {
    const server = new McpServer({ name: "test", version: "1" }), spy = vi.spyOn(server, "registerTool");
    const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
    registerCopilotTools(server, { json });
    expect(spy.mock.calls[0][0]).toBe("copilot_propose");
    const handler = spy.mock.calls[0][2] as unknown as (input: { id: string; request: string }) => Promise<unknown>;
    expect(await handler({ id: "song", request: "Filter acid" })).toEqual(json({ commands: [], explanation: "Preview", baseRevision: 3 }));
    expect(mocks.propose).toHaveBeenCalledWith({ id: "song", revision: 3 }, "Filter acid", mocks.localChat); expect(mocks.applyToSong).not.toHaveBeenCalled();
    const entry = fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"); expect(entry.match(/registerCopilotTools\(server, \{ json \}\)/g)).toHaveLength(1);
  });
});
