import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { LiveSnapshot, registerLiveListenTools } from "../src/live-listen-tools.ts";
import { BRIDGE_ARGS } from "../../../apps/server/src/bridge-verbs.ts";

const snapshot = { schema: "listen.live/v1", source: "engine", status: "off", stale: true, receivedAt: null, readings: null, provenance: { tool: "AL3 TypeScript DSP", licence: "Apache-2.0", weights: null } };
it("declares a read-only tool with an empty input and a strict numbers-only JSON output", () => {
  const server = new McpServer({ name: "test", version: "1" }), spy = vi.spyOn(server, "registerTool");
  registerLiveListenTools(server, async () => ({ ok: true, text: "{}" }));
  const [name, config] = spy.mock.calls[0];
  expect(name).toBe("listen_live"); expect(config.annotations?.readOnlyHint).toBe(true);
  expect(z.object(config.inputSchema!).strict().safeParse({ microphone: true }).success).toBe(false);
  expect(BRIDGE_ARGS["listen.live"].safeParse({ source: "microphone" }).success).toBe(false);
  expect(LiveSnapshot.safeParse(snapshot).success).toBe(true);
  expect(LiveSnapshot.safeParse({ ...snapshot, pcm: [0, 1] }).success).toBe(false);
});
it("reads through the existing bridge and returns structured JSON without audio", async () => {
  let handler!: () => Promise<any>;
  const server = { registerTool: (_name: string, _config: unknown, fn: typeof handler) => { handler = fn; } } as unknown as McpServer;
  const request = vi.fn(async () => ({ ok: true, text: JSON.stringify({ ok: true, result: snapshot }) }));
  registerLiveListenTools(server, request);
  const result = await handler();
  expect(request).toHaveBeenCalledWith("listen.live", {}); expect(result.structuredContent).toEqual(snapshot);
  expect(JSON.parse(result.content[0].text)).toEqual(snapshot);
});
it("marks a bridge refusal as an error", async () => {
  let handler!: () => Promise<any>;
  const server = { registerTool: (_name: string, _config: unknown, fn: typeof handler) => { handler = fn; } } as unknown as McpServer;
  registerLiveListenTools(server, async () => ({ ok: false, text: "Agent control is off" }));
  expect((await handler()).isError).toBe(true);
});
