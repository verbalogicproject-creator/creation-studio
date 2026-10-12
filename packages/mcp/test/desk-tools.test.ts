import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { BRIDGE_ARGS } from "../../../apps/server/src/bridge-verbs.ts";
import { registerDeskTools } from "../src/desk-tools.ts";
it("discovers all five desk tools with checked argument schemas", () => {
  const server = new McpServer({ name: "test", version: "1" });
  const spy = vi.spyOn(server, "registerTool");
  registerDeskTools(server, async () => ({ ok: true, text: "{}" }));
  expect(spy.mock.calls.map(([name]) => name)).toEqual(["desk_surface", "desk_find", "desk_open", "desk_act", "desk_report"]);
  const act = spy.mock.calls.find(([name]) => name === "desk_act")![1];
  const schema = z.object(act.inputSchema!);
  expect(schema.safeParse({ id: "p:channel:bass/instrument/inst#cutoff", action: { type: "set", value: 1200 } }).success).toBe(true);
  expect(schema.safeParse({ id: "p:a#b", action: { type: "eval" } }).success).toBe(false);
  expect(schema.safeParse({ words: "bass level", action: { type: "set", value: -8 } }).success).toBe(true);
  expect(BRIDGE_ARGS["ui.act"].safeParse({ words: "bass level", id: "s:channel:bass/volDb", action: { type: "set", value: -8 } }).success).toBe(false);
  expect(BRIDGE_ARGS["ui.act"].safeParse({ action: { type: "click" } }).success).toBe(false);
  expect(schema.safeParse({ id: "arbitrary", action: { type: "click" } }).success).toBe(false);
});
it("routes reports and acts through the existing bridge and marks refusal as MCP errors", async () => {
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ isError?: boolean }>>();
  const server = { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) };
  const request = vi.fn(async () => ({ ok: false, text: "off" }));
  registerDeskTools(server as unknown as McpServer, request);
  expect((await handlers.get("desk_report")!({})).isError).toBe(true);
  expect(request).toHaveBeenCalledWith("ui.surface", { report: true });
  await handlers.get("desk_act")!({ id: "c:transport.play", action: { type: "click" } });
  expect(request).toHaveBeenLastCalledWith("ui.act", { id: "c:transport.play", action: { type: "click" } });
});

it("marks a refused act inside an HTTP success envelope as an MCP error", async () => {
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ isError?: boolean }>>();
  const server = { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) };
  registerDeskTools(server as unknown as McpServer, async () => ({ ok: true, text: JSON.stringify({ ok: true, result: { ok: false, journey: "j", error: "Control absent" } }) }));
  expect((await handlers.get("desk_act")!({ id: "c:transport.play", action: { type: "click" } })).isError).toBe(true);
});

it("returns collaborative reports as readable text", async () => {
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ content: { text: string }[] }>>();
  const server = { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) };
  registerDeskTools(server as unknown as McpServer, async () => ({ ok: true, text: JSON.stringify({ ok: true, result: "Creation Studio\nGesture passed" }) }));
  expect((await handlers.get("desk_report")!({})).content[0]!.text).toBe("Creation Studio\nGesture passed");
});

it("forwards word actions and returns tied candidates as a refusal", async () => {
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }>>();
  const server = { registerTool: (name: string, _config: unknown, handler: never) => handlers.set(name, handler) };
  const request = vi.fn(async () => ({ ok: true, text: JSON.stringify({ ok: true, result: { ok: false, ambiguous: true, candidates: [{ id: "s:channel:a/volDb" }, { id: "s:channel:b/volDb" }] } }) }));
  registerDeskTools(server as unknown as McpServer, request);
  const result = await handlers.get("desk_act")!({ words: "bass level", action: { type: "set", value: -8 } });
  expect(request).toHaveBeenCalledWith("ui.act", { words: "bass level", action: { type: "set", value: -8 } });
  expect(result.isError).toBe(true);
  expect(JSON.parse(result.content[0]!.text).result.candidates).toHaveLength(2);
});
