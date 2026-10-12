import fs from "node:fs";
import { budget } from "@creation-studio/core";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import { registerCopilotTools } from "../src/copilot-tools.ts";
const mocks = vi.hoisted(() => ({ getSong: vi.fn(() => ({ id: "song", revision: 3 })), propose: vi.fn(async () => ({ commands: [], explanation: "Preview" })), localChat: vi.fn(), cloudChat: vi.fn(async () => ({ content: "{}" })), applyToSong: vi.fn() }));
vi.mock("@creation-studio/synth/node", () => ({ getSong: mocks.getSong, propose: mocks.propose, applyToSong: mocks.applyToSong }));
vi.mock("@creation-studio/core", async (original) => ({ ...await original<typeof import("@creation-studio/core")>(), localChat: mocks.localChat, cloudChat: mocks.cloudChat }));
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
  it("refuses a cloud ask over the daily budget", async () => {
    budget.dailyUsd = 0; mocks.cloudChat.mockClear();
    mocks.propose.mockImplementation((async (_s: unknown, _r: string, chat: (i: unknown) => Promise<unknown>) => { try { await chat({ messages: [{ role: "user", content: "x" }], maxTokens: 1400, temperature: 0.15 }); } catch { /* dry */ } return { problem: "dry" }; }) as never);
    const server = new McpServer({ name: "test", version: "1" }), spy = vi.spyOn(server, "registerTool");
    registerCopilotTools(server, { json: (v) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] }) });
    const handler = spy.mock.calls[0][2] as unknown as (input: Record<string, unknown>) => Promise<unknown>;
    await expect(handler({ id: "song", request: "x", provider: "cloud", confirm: true })).rejects.toThrow("budget"); expect(mocks.cloudChat).not.toHaveBeenCalled();
  });
  it("returns the estimate without confirm and never calls the cloud; with confirm it calls the stub once", async () => {
    budget.dailyUsd = 5; mocks.propose.mockReset();
    mocks.propose.mockImplementation((async (_s: unknown, _r: string, chat: (i: unknown) => Promise<unknown>) => {
      try { await chat({ messages: [{ role: "system", content: "x".repeat(900) }, { role: "user", content: "Filter acid" }], maxTokens: 1400, temperature: 0.15 }); } catch { return { problem: "dry" }; }
      return { commands: [], explanation: "Cloud preview" };
    }) as never);
    const server = new McpServer({ name: "test", version: "1" }), spy = vi.spyOn(server, "registerTool");
    const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
    registerCopilotTools(server, { json });
    const handler = spy.mock.calls[0][2] as unknown as (input: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
    const first = JSON.parse((await handler({ id: "song", request: "Filter acid", provider: "cloud", confirm: false })).content[0].text);
    expect(first).toMatchObject({ spent: false, estimateUsd: expect.any(Number) }); expect(mocks.cloudChat).not.toHaveBeenCalled();
    const second = JSON.parse((await handler({ id: "song", request: "Filter acid", provider: "cloud", confirm: true })).content[0].text);
    expect(second).toMatchObject({ explanation: "Cloud preview", spent: true, baseRevision: 3 }); expect(mocks.cloudChat).toHaveBeenCalledTimes(1);
    expect(mocks.localChat).not.toHaveBeenCalled();
  });
});
