import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
const dir = vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  return process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-anthropic-test-"));
});
import fs from "node:fs";
afterAll(async () => fs.rmSync(await dir, { recursive: true, force: true }));
import { budget } from "../src/config.ts";
import { database } from "../src/db.ts";
import { cloudBody, cloudChat, cloudWorstUsd, CLOUD_COPILOT_MODEL } from "../src/anthropic.ts";

const schema = { type: "object", properties: { commands: { type: "array" } }, required: ["commands"] };
const input = { messages: [{ role: "system" as const, content: "rules" }, { role: "user" as const, content: "sidechain the bass" }], schema, maxTokens: 800, temperature: 0.2 };
const last = () => database().prepare("SELECT model, usd, note FROM ledger ORDER BY id DESC LIMIT 1").get() as { model: string; usd: number; note: string };
const cap = budget.dailyUsd;
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); budget.dailyUsd = cap; });

describe("cloud Copilot provider (fake fetch only)", () => {
  it("sends the system apart and forces one tool with the schema", () => {
    const body = cloudBody(input);
    expect(body).toMatchObject({ model: CLOUD_COPILOT_MODEL, system: "rules", messages: [{ role: "user", content: "sidechain the bass" }], tool_choice: { type: "tool", name: "answer" } });
    expect(body.tools?.[0].input_schema).toBe(schema);
    // Haiku 5.5: sampling parameters are rejected, so none are sent.
    expect(body).not.toHaveProperty("temperature"); expect(body).not.toHaveProperty("top_p"); expect(body).not.toHaveProperty("top_k");
    expect(cloudWorstUsd(input)).toBeGreaterThan(0);
  });
  it("wraps a schema that is not an object, keeps $defs at the root, and unwraps the answer", async () => {
    const anyOf = { anyOf: [{ $ref: "#/$defs/c" }, { type: "object", properties: { problem: { type: "string" } } }], $defs: { c: { type: "object", properties: { commands: { type: "array" } } } } };
    const body = cloudBody({ ...input, schema: anyOf });
    expect(body.tools?.[0].input_schema).toEqual({ type: "object", properties: { answer: { anyOf: anyOf.anyOf } }, required: ["answer"], $defs: anyOf.$defs });
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "answer", input: { answer: { problem: "Which track?" } } }], usage: { input_tokens: 10, output_tokens: 5 } }))));
    expect(JSON.parse((await cloudChat({ ...input, schema: anyOf })).content)).toEqual({ problem: "Which track?" });
  });
  it("explains a refusal stop and refuses a prefill before any request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stop_reason: "refusal", content: [], usage: { input_tokens: 10, output_tokens: 0 } }))));
    await expect(cloudChat(input)).rejects.toThrow("declined");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(cloudChat({ ...input, messages: [...input.messages, { role: "assistant" as const, content: "{" }] })).rejects.toThrow("prefill");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("settles a billed but unusable reply to its usage, and keeps the reservation when usage is missing", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stop_reason: "max_tokens", content: [], usage: { input_tokens: 2000, output_tokens: 800 } }))));
    await expect(cloudChat(input)).rejects.toThrow("answer room");
    expect(last()).toMatchObject({ note: expect.stringContaining("settled to its usage") });
    expect(last().usd).toBeCloseTo((2000 * 0.1 + 800 * 0.5) / 1e6, 9);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "answer", input: { commands: [] } }] }))));
    await cloudChat(input);
    expect(last().usd).toBeCloseTo(cloudWorstUsd(input)!, 9);
  });
  it("masks key-shaped text in a provider error", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"bad key sk-ant-abcdefghijklmnop"}}', { status: 401 })));
    const error = await cloudChat(input).catch((e: Error) => e);
    expect(String(error)).not.toContain("sk-ant-abc"); expect(String(error)).toContain("[key]");
  });
  it("refuses without a key, before any request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(cloudChat(input)).rejects.toThrow("ANTHROPIC_API_KEY");
  });
  it("respects a zero daily budget, before any request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 0;
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(cloudChat(input)).rejects.toThrow("budget");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("returns the tool input as JSON and settles the ledger to the real usage", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    const fetch = vi.fn(async () => new Response(JSON.stringify({ model: CLOUD_COPILOT_MODEL, stop_reason: "tool_use", content: [{ type: "tool_use", name: "answer", input: { commands: [] } }], usage: { input_tokens: 6000, output_tokens: 1000 } })));
    vi.stubGlobal("fetch", fetch);
    const reply = await cloudChat(input);
    expect(JSON.parse(reply.content)).toEqual({ commands: [] });
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
    expect(init.redirect).toBe("error");
    const row = last();
    expect(row.model).toBe(CLOUD_COPILOT_MODEL);
    expect(row.usd).toBeCloseTo((6000 * 0.1 + 1000 * 0.5) / 1e6, 9);
    expect(row.note).toContain("6000 in, 1000 out");
  });
  it("does not bill a refusal and never echoes the key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); budget.dailyUsd = 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"bad schema"}}', { status: 400 })));
    const error = await cloudChat(input).catch((e: Error) => e);
    expect(String(error)).toContain("bad schema");
    expect(String(error)).not.toContain("test-key");
    expect(last()).toMatchObject({ usd: 0, note: expect.stringContaining("refused (400), not billed") });
  });
});
