import { expect, it } from "vitest";
import { checkVerb } from "@creation-studio/synth/bridge";
it("strictly checks the four desk verbs and every action shape", () => {
  for (const [verb, args] of [
    ["ui.surface", {}], ["ui.surface", { report: true }], ["ui.find", { words: "bass cutoff" }], ["ui.open", { id: "w:mixer" }],
    ["ui.act", { id: "p:channel:bass/instrument/inst#cutoff", action: { type: "set", value: 1200 } }],
    ["ui.act", { id: "w:instrument:bass", action: { type: "press", note: 60 } }],
    ["ui.act", { id: "c:transport.play", action: { type: "click" } }],
  ]) expect(checkVerb(verb, args).ok).toBe(true);
  for (const [verb, args] of [
    ["ui.find", { words: "" }], ["ui.open", { id: "#arbitrary-css" }], ["ui.surface", { url: "https://example.org" }],
    ["ui.act", { id: "c:transport.play", action: { type: "eval", code: "anything" } }],
    ["ui.act", { id: "w:instrument:bass", action: { type: "press", note: 128 } }],
    ["ui.act", { id: "w:instrument:bass", action: { type: "release" } }],
    ["ui.act", { id: "w:instrument:bass", action: { type: "press", key: "a", note: 60 } }],
    ["ui.act", { id: "c:transport.play", action: { type: "click", value: 1 } }],
    ["ui.act", { id: "p:foo#bar", action: { type: "set", value: NaN } }],
  ]) expect(checkVerb(verb, args).ok).toBe(false);
});

it("page routes UI verbs to the desk host and validates before touching it", async () => {
  const { createBridgeHandler } = await import("../../web/src/pages/Synth/bridge-handler.ts");
  const { vi } = await import("vitest");
  const host = { surface: vi.fn(() => ({ declared: {} })), find: vi.fn(() => []), open: vi.fn(async () => ({ ok: true })), act: vi.fn(async () => ({ ok: true, journey: "j1", value: 1200 })) };
  const handler = createBridgeHandler(host as unknown as Parameters<typeof createBridgeHandler>[0]);
  for (const [verb, args] of [["ui.surface", {}], ["ui.find", { words: "bass cutoff" }], ["ui.open", { id: "w:mixer" }], ["ui.act", { id: "p:channel:bass/instrument/inst#cutoff", action: { type: "set", value: 1200 } }]]) {
    expect(await handler({ id: "request", verb, args })).toMatchObject({ ok: true });
  }
  expect(host.act).toHaveBeenCalledTimes(1);
  expect(await handler({ id: "request", verb: "ui.act", args: { id: "c:transport.play", action: { type: "eval" } } })).toMatchObject({ ok: false });
  expect(host.act).toHaveBeenCalledTimes(1);
});
